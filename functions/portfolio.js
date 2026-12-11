import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { criteria, isPortfolioImage, portfolioNames } from "./rubric.js";

export class PortfolioError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function requireCondition(condition, code, message) {
  if (!condition) throw new PortfolioError(code, message);
}

function requireAdmin(actor) {
  requireCondition(actor?.admin, "permission-denied", "관리자 권한이 필요합니다.");
}

function field(value, limit, label, required = false) {
  requireCondition(typeof value === "string" || value == null, "invalid-argument", `${label}을 확인해주세요.`);
  const text = (value ?? "").trim();
  requireCondition(text.length <= limit && (!required || text), "invalid-argument", `${label}을 확인해주세요.`);
  return text;
}

export function accountKey(uid) {
  return `account-${Buffer.from(uid).toString("base64url")}`;
}

function nameKey(name) {
  return name.normalize("NFKC").replace(/\s+/gu, "").toLocaleLowerCase("ko-KR");
}

export function getState(event, now) {
  if (event.status !== "open") return event.status;
  if (event.endsAt && event.endsAt <= now) return "closed";
  if (event.startsAt && now < event.startsAt) return "scheduled";
  return "open";
}

export function overview(id, event, now) {
  return {
    id, label: event.label, title: event.title, description: event.description,
    status: getState(event, now), startsAt: event.startsAt || null, endsAt: event.endsAt || null,
    createdAt: event.createdAt, cardCount: Object.keys(event.cards ?? {}).length,
  };
}

function dateValue(value) {
  if (value == null || value === "") return null;
  requireCondition(Number.isSafeInteger(value) && value > 0 && value <= 8.64e15,
    "invalid-argument", "평가 일정을 확인해주세요.");
  return value;
}

function cleanCards(input, opening) {
  const entries = Object.entries(input ?? {});
  const cards = Object.fromEntries(entries.map(([id, card], index) => {
    requireCondition(/^work-[1-9]\d{0,5}$/.test(id) && card && typeof card === "object",
      "invalid-argument", "전시자 카드 정보를 확인해주세요.");
    const name = field(card.name, 40, `${index + 1}번 카드의 전시자 이름`, opening);
    const title = field(card.title, 80, `${index + 1}번 카드의 제목`, opening);
    const description = field(card.description, 500, `${index + 1}번 카드의 설명`, opening);
    const imageUrl = field(card.imageUrl, 1000, "대표 이미지", opening);
    const number = field(card.number, 10, "출석번호");
    requireCondition(!imageUrl || isPortfolioImage(imageUrl),
      "invalid-argument", "라이브러리에서 대표 이미지를 선택해주세요.");
    requireCondition(!number || /^[0-9]{1,10}$/.test(number), "invalid-argument", "출석번호는 숫자로 입력해주세요.");
    return [id, { name, title, description, imageUrl, number: number.replace(/^0+(?=\d)/u, ""), order: index + 1 }];
  }));

  if (opening) {
    requireCondition(entries.length > 0, "invalid-argument", "평가를 열려면 전시자 카드를 등록해주세요.");
    const groups = Map.groupBy(Object.values(cards), card => nameKey(card.name));
    for (const group of groups.values()) {
      requireCondition(group.length === 1 || (group.every(card => card.number) && new Set(group.map(card => card.number)).size === group.length),
        "invalid-argument", `동명이인인 ${group[0].name} 학생의 출석번호를 서로 다르게 입력해주세요.`);
    }
  }
  return cards;
}

export function saveEvent(event, data, actor, now) {
  requireAdmin(actor);
  requireCondition(Object.hasOwn(portfolioNames, data.label), "invalid-argument", "표시 명칭을 선택해주세요.");
  const previousStatus = event?.status ?? "draft";
  const opening = previousStatus === "draft" && data.open === true;
  const published = opening || previousStatus !== "draft";
  const title = field(data.title, 80, "부제");
  const description = field(data.description, 500, "행사 소개");
  const editableStart = previousStatus === "draft" || ["scheduled", "open"].includes(getState(event, now));
  const startsAt = editableStart && Object.hasOwn(data, "startsAt") ? dateValue(data.startsAt) : event?.startsAt ?? null;
  const endsAt = previousStatus === "draft" ? dateValue(data.endsAt) : event.endsAt ?? null;
  requireCondition(!editableStart || !published || startsAt, "invalid-argument", "평가 시작 시각을 입력해주세요.");
  requireCondition(!editableStart || !startsAt || !endsAt || startsAt < endsAt,
    "invalid-argument", "평가 마감은 시작보다 늦어야 합니다.");
  requireCondition(!opening || !endsAt || endsAt > now, "invalid-argument", "이미 지난 시각에는 평가를 열 수 없습니다.");
  const cards = cleanCards(data.cards, published);
  if (previousStatus !== "draft") {
    const previousCards = event.cards ?? {};
    requireCondition(Object.keys(previousCards).length === Object.keys(cards).length &&
      Object.entries(previousCards).every(([id, card]) => cards[id]?.name === card.name && cards[id]?.number === card.number),
    "failed-precondition", "평가를 연 뒤에는 전시자 이름, 출석번호, 명단을 변경할 수 없습니다.");
  }
  return {
    ...event, label: data.label, title, description, cards, startsAt, endsAt,
    status: opening ? "open" : previousStatus,
    createdAt: event?.createdAt ?? now, updatedAt: now,
    sessionSecret: event?.sessionSecret ?? randomBytes(32).toString("base64url"),
  };
}

export function findStudent(event, data) {
  const name = nameKey(field(data.name, 40, "이름", true));
  const number = field(data.number, 10, "출석번호").replace(/^0+(?=\d)/u, "");
  const matches = Object.entries(event.cards ?? {}).filter(([, card]) => nameKey(card.name) === name);
  if (matches.length > 1 && !number) return { needsNumber: true };
  const match = matches.length === 1 ? matches[0] : matches.find(([, card]) => card.number === number);
  requireCondition(match, "not-found", "등록된 이름 또는 출석번호를 확인해주세요.");
  return { cardId: match[0], name: match[1].name, number: matches.length > 1 ? match[1].number : "" };
}

export function findStudentEvents(events, data, now) {
  const name = nameKey(field(data.name, 40, "이름", true));
  return Object.entries(events)
    .filter(([, event]) => ["open", "scheduled"].includes(getState(event, now)) &&
      Object.values(event.cards ?? {}).some(card => nameKey(card.name) === name))
    .map(([id, event]) => overview(id, event, now))
    .sort((a, b) => Number(b.status === "open") - Number(a.status === "open") || b.startsAt - a.startsAt);
}

function signStudent(event, value) {
  return createHmac("sha256", event.sessionSecret).update(value).digest("base64url");
}

export function studentToken(event, cardId, now) {
  const revision = event.studentRevisions?.[cardId] ?? 0;
  const content = `${cardId}.${revision}.${now + 12 * 60 * 60 * 1000}`;
  return `${content}.${signStudent(event, content)}`;
}

export function studentForToken(event, token, now) {
  const match = typeof token === "string" && /^(work-[1-9]\d{0,5})\.(\d{1,9})\.(\d{13})\.([\w-]{43})$/u.exec(token);
  if (match) {
    const [, cardId, revision, expires, signature] = match;
    const expected = signStudent(event, `${cardId}.${revision}.${expires}`);
    if (Number(expires) > now && event.cards?.[cardId] && Number(revision) === (event.studentRevisions?.[cardId] ?? 0) &&
      timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
      return { role: "student", key: cardId, cardId };
    }
  }
  throw new PortfolioError("unauthenticated", "본인 이름을 다시 확인해주세요.");
}

export function getStaff(event, actor) {
  const assigned = actor?.key && event.staff?.[actor.key];
  return { admin: Boolean(actor?.admin), teacher: Boolean(assigned?.teacher), homeroom: Boolean(assigned?.homeroom) };
}

export function teacherActor(event, actor) {
  requireCondition(getStaff(event, actor).teacher, "permission-denied", "이 행사의 평가 교사 권한이 필요합니다.");
  return { role: "teacher", key: actor.key };
}

export function participation(event, evaluator) {
  const sources = Object.entries(event.cards ?? {}).sort(([, a], [, b]) => a.order - b.order);
  const groups = Map.groupBy(sources, ([, card]) => nameKey(card.name));
  const cards = sources.map(([id, { name, title, description, imageUrl, number }]) => ({
    id, name, title, description, imageUrl, number: groups.get(nameKey(name)).length > 1 ? number : "",
  }));
  const done = Object.keys(event.evaluations?.[evaluator.key] ?? {});
  const nomineeId = evaluator.cardId ? event.nominations?.[evaluator.key]?.target ?? null : null;
  return {
    cards: cards.filter(card => card.id !== evaluator.cardId),
    done, nominated: Boolean(nomineeId), nomineeId,
    selfName: evaluator.cardId ? event.cards[evaluator.cardId].name : null,
  };
}

function requireOpen(event, now) {
  requireCondition(getState(event, now) === "open", "failed-precondition", "현재 평가 제출 기간이 아닙니다.");
}

function targetFor(event, evaluator, value) {
  requireCondition(typeof value === "string" && /^work-[1-9]\d{0,5}$/.test(value) && event.cards?.[value],
    "invalid-argument", "등록된 전시자를 선택해주세요.");
  requireCondition(evaluator.cardId !== value, "failed-precondition", "본인에게 제출할 수 없습니다.");
  return value;
}

function ratingsFor(input) {
  requireCondition(input && Object.keys(input).length === criteria.length, "invalid-argument", "네 항목의 등급을 선택해주세요.");
  return Object.fromEntries(criteria.map(({ id }) => {
    const rating = input[id];
    requireCondition(Number.isInteger(rating) && rating >= 1 && rating <= 5, "invalid-argument", "모든 등급은 1~5단계로 선택해주세요.");
    return [id, rating];
  }));
}

export function recordEvaluation(event, evaluator, data, now) {
  requireOpen(event, now);
  const target = targetFor(event, evaluator, data.target);
  const ratings = ratingsFor(data.ratings);
  const previous = event.evaluations?.[evaluator.key] ?? {};
  requireCondition(!previous[target], "already-exists", "이미 이 전시자에게 평가를 제출했습니다.");
  event.evaluations ??= {};
  event.evaluations[evaluator.key] = { ...previous, [target]: { role: evaluator.role, ratings, submittedAt: now } };
  return event;
}

export function recordNomination(event, evaluator, data, now) {
  requireOpen(event, now);
  requireCondition(evaluator.role === "student", "permission-denied", "학생만 성실도 추천에 참여할 수 있습니다.");
  const target = targetFor(event, evaluator, data.target);
  const previous = event.nominations?.[evaluator.key];
  requireCondition(!previous || data.previousTarget, "already-exists", "이미 성실도 추천을 제출했습니다.");
  requireCondition((previous?.target ?? null) === (data.previousTarget ?? null),
    "aborted", "추천이 변경되었습니다. 현재 추천을 확인하고 다시 수정해주세요.");
  if (previous?.target === target) return event;
  event.nominations ??= {};
  event.nominations[evaluator.key] = previous
    ? { ...previous, target, updatedAt: now }
    : { target, submittedAt: now };
  return event;
}

export function evaluationScore(ratings) {
  return criteria.reduce((total, { id, weight }) => total + ratings[id] * weight / 5, 0);
}

export function aggregate(event) {
  const rows = Object.entries(event.cards ?? {}).map(([id, card]) => ({
    id, name: card.name, number: card.number, title: card.title, order: card.order,
    teacherCount: 0, teacherTotal: 0, studentCount: 0, studentTotal: 0,
    bonus: event.bonuses?.[id]?.score ?? null, award: event.awards?.[id] ?? "",
  }));
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const evaluations of Object.values(event.evaluations ?? {})) {
    for (const [id, evaluation] of Object.entries(evaluations)) {
      const row = byId.get(id);
      if (!row) continue;
      if (evaluation.role === "teacher") {
        row.teacherCount += 1;
        row.teacherTotal += evaluationScore(evaluation.ratings);
      } else {
        row.studentCount += 1;
        row.studentTotal += evaluationScore(evaluation.ratings);
      }
    }
  }
  for (const row of rows) {
    const { teacherCount, studentCount, teacherTotal, studentTotal, bonus } = row;
    row.teacherAverage = teacherCount ? teacherTotal / teacherCount : null;
    row.studentAverage = studentCount ? studentTotal / studentCount : null;
    row.denominator = teacherCount * studentCount * 10;
    row.numerator = teacherTotal * studentCount * 7 + studentTotal * teacherCount * 3 + (bonus ?? 0) * row.denominator;
    row.finalScore = row.denominator && bonus !== null ? row.numerator / row.denominator : null;
  }
  function compareScores(a, b) {
    return b.numerator * a.denominator - a.numerator * b.denominator ||
      b.teacherTotal * a.teacherCount - a.teacherTotal * b.teacherCount ||
      b.bonus - a.bonus;
  }
  rows.sort((a, b) => Number(a.finalScore === null) - Number(b.finalScore === null) ||
    (a.finalScore !== null && b.finalScore !== null ? compareScores(a, b) : a.order - b.order) || a.order - b.order);
  let rank = 0;
  return rows.map((row, index) => {
    if (row.finalScore !== null && (!index || compareScores(rows[index - 1], row) !== 0)) rank = index + 1;
    const { order, teacherTotal, studentTotal, denominator, numerator, ...result } = row;
    return { ...result, rank: row.finalScore !== null ? rank : null };
  });
}

function nominationCounts(event) {
  const counts = Object.fromEntries(Object.keys(event.cards ?? {}).map(id => [id, 0]));
  for (const { target } of Object.values(event.nominations ?? {})) if (Object.hasOwn(counts, target)) counts[target] += 1;
  return counts;
}

export function staffView(id, event, actor, now) {
  const permissions = getStaff(event, actor);
  requireCondition(Object.values(permissions).some(Boolean), "permission-denied", "이 행사의 교사 또는 운영 권한이 필요합니다.");
  const { admin, teacher, homeroom } = permissions;
  return {
    event: overview(id, event, now), permissions,
    ...(teacher ? { participation: participation(event, { key: actor.key }) } : {}),
    ...(admin || homeroom ? {
      cards: event.cards ?? {}, recommendationCounts: nominationCounts(event),
      ...(homeroom ? { bonuses: Object.fromEntries(Object.entries(event.bonuses ?? {}).map(([key, { score, evidence }]) => [key, { score, evidence }])) } : {}),
    } : {}),
    ...(admin ? {
      results: event.finalResults ?? aggregate(event),
      staff: Object.entries(event.staff ?? {}).map(([key, member]) => ({ key, ...member })),
      studentProgress: Object.fromEntries(Object.keys(event.cards ?? {}).map(id => [id, Object.keys(event.evaluations?.[id] ?? {}).length])),
      finalizedAt: event.finalizedAt ?? null,
    } : {}),
  };
}

export function manageEvent(event, actor, action, data, now) {
  if (action === "bonus") {
    requireCondition(getStaff(event, actor).homeroom, "permission-denied", "담임 권한이 필요합니다.");
    requireCondition(["open", "closed"].includes(getState(event, now)), "failed-precondition", "평가를 연 뒤 결과 확정 전까지 입력할 수 있습니다.");
    const target = targetFor(event, {}, data.target);
    requireCondition(Number.isInteger(data.score) && data.score >= 0 && data.score <= 5, "invalid-argument", "가산점은 0~5점의 정수로 입력해주세요.");
    event.bonuses ??= {};
    event.bonuses[target] = { score: data.score, evidence: field(data.evidence, 1000, "평가 근거"), teacherId: actor.key };
    return event;
  }
  requireAdmin(actor);
  if (action === "close") {
    requireCondition(event.status === "open", "failed-precondition", "평가를 열어야 마감할 수 있습니다.");
    event.status = "closed";
    event.endsAt = Math.min(event.endsAt || now, now);
  } else if (action === "finalize") {
    requireCondition(getState(event, now) === "closed", "failed-precondition", "평가 마감 후 확정할 수 있습니다.");
    event.finalResults = aggregate(event);
    event.finalizedAt = now;
    event.status = "finalized";
  } else if (action === "award") {
    requireCondition(getState(event, now) === "closed", "failed-precondition", "평가 마감 후 결과 확정 전에 입력해주세요.");
    const target = targetFor(event, {}, data.target);
    event.awards ??= {};
    event.awards[target] = field(data.award, 100, "시상 결과");
  } else if (action === "staff") {
    requireCondition(event.status !== "finalized", "failed-precondition", "결과 확정 후에는 교사 권한을 수정할 수 없습니다.");
    const { key, email, teacher, homeroom } = data.member;
    event.staff ??= {};
    event.staff[key] = { email, teacher, homeroom };
  } else if (action === "removeStaff") {
    requireCondition(typeof data.key === "string" && /^account-[\w-]+$/u.test(data.key), "invalid-argument", "교사 계정을 선택해주세요.");
    requireCondition(event.status !== "finalized", "failed-precondition", "결과 확정 후에는 교사 권한을 수정할 수 없습니다.");
    if (event.staff) delete event.staff[data.key];
  } else if (action === "correct") {
    requireCondition(["open", "closed"].includes(getState(event, now)), "failed-precondition", "평가를 연 뒤 결과 확정 전까지 정정할 수 있습니다.");
    const student = targetFor(event, {}, data.student);
    if (data.kind === "nomination") {
      requireCondition(event.nominations?.[student], "not-found", "해당 학생의 추천 제출을 찾을 수 없습니다.");
      delete event.nominations[student];
    } else {
      const target = targetFor(event, { cardId: student }, data.target);
      requireCondition(event.evaluations?.[student]?.[target], "not-found", "해당 학생과 전시자의 평가 제출을 찾을 수 없습니다.");
      delete event.evaluations[student][target];
    }
    event.studentRevisions ??= {};
    event.studentRevisions[student] = (event.studentRevisions[student] ?? 0) + 1;
  } else {
    throw new PortfolioError("invalid-argument", "알 수 없는 관리 요청입니다.");
  }
  return event;
}
