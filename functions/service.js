import {
  PortfolioError, accountKey, findStudent, findStudentEvents, manageEvent, overview, participation,
  recordEvaluation, recordNomination, saveEvent, staffView, studentForToken, studentToken, teacherActor,
} from "./portfolio.js";

const adminActions = new Set(["list", "save", "close", "finalize", "award", "staff", "removeStaff", "correct"]);
const manageActions = new Set(["close", "finalize", "award", "staff", "removeStaff", "correct", "bonus"]);
const staffActions = new Set([...adminActions, "staffView", "bonus"]);

function present(event) {
  if (!event) throw new PortfolioError("not-found", "평가 행사를 찾을 수 없습니다.");
  return event;
}

function publicEvent(event) {
  if (present(event).status === "draft") throw new PortfolioError("not-found", "평가 행사가 아직 공개되지 않았습니다.");
  return event;
}

export async function handlePortfolio(data, uid, store, currentTime = Date.now) {
  const { action, id, token } = data ?? {};
  const requiresAccount = staffActions.has(action) || (action === "evaluate" && !token);
  if (requiresAccount && !uid) throw new PortfolioError("unauthenticated", "운영 계정으로 로그인해주세요.");
  const actor = requiresAccount ? { key: accountKey(uid), admin: await store.isAdmin(uid) } : null;
  if (adminActions.has(action) && !actor.admin) throw new PortfolioError("permission-denied", "관리자 권한이 필요합니다.");

  if (action === "list") {
    const now = currentTime();
    return { events: Object.entries(await store.list()).map(([key, event]) => overview(key, event, now)) };
  }
  if (action === "findEvents") {
    return { events: findStudentEvents(await store.list(), data, currentTime()) };
  }
  if (action === "save" && !id) {
    if (typeof data.createId !== "string" || !/^p-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(data.createId)) {
      throw new PortfolioError("invalid-argument", "새 평가 행사 정보를 확인해주세요.");
    }
    const event = saveEvent(null, data, actor, currentTime());
    return { id: await store.create(data.createId, event) };
  }
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/u.test(id)) {
    throw new PortfolioError("invalid-argument", "행사 주소를 확인해주세요.");
  }
  if (action === "save") {
    await store.change(id, event => saveEvent(event, data, actor, currentTime()));
    return { id };
  }
  if (action === "overview" || action === "match" || action === "join" || action === "studentView" || action === "staffView") {
    const event = present(await store.get(id));
    const now = currentTime();
    if (action === "staffView") return staffView(id, event, actor, now);
    publicEvent(event);
    const info = overview(id, event, now);
    if (action === "overview") return { event: info };
    if (action === "studentView") {
      return { event: info, participation: participation(event, studentForToken(event, token, now)) };
    }
    if (!["open", "scheduled"].includes(info.status)) {
      throw new PortfolioError("failed-precondition", "현재 평가 참여 기간이 아닙니다.");
    }
    const match = findStudent(event, data);
    if (match.needsNumber) return match;
    if (action === "match") return { name: match.name, number: match.number };
    return {
      token: studentToken(event, match.cardId, now), event: info,
      participation: participation(event, { key: match.cardId, cardId: match.cardId }),
    };
  }
  if (action === "evaluate" || action === "nominate") {
    const event = await store.change(id, current => {
      const now = currentTime();
      const evaluator = token ? studentForToken(current, token, now) : teacherActor(current, actor);
      return action === "evaluate" ? recordEvaluation(current, evaluator, data, now) : recordNomination(current, evaluator, data, now);
    });
    const now = currentTime();
    if (!token) return staffView(id, event, actor, now);
    return { event: overview(id, event, now), participation: participation(event, studentForToken(event, token, now)) };
  }
  if (manageActions.has(action)) {
    let payload = data;
    if (action === "staff") {
      const email = typeof data.email === "string" ? data.email.trim() : "";
      const teacher = data.teacher === true;
      const homeroom = data.homeroom === true;
      if (!email || email.length > 254 || (!teacher && !homeroom)) {
        throw new PortfolioError("invalid-argument", "교사 이메일과 역할을 선택해주세요.");
      }
      const account = await store.getAccount(email);
      payload = { member: { key: accountKey(account.uid), email: account.email, teacher, homeroom } };
    }
    const event = await store.change(id, current => manageEvent(current, actor, action, payload, currentTime()));
    return staffView(id, event, actor, currentTime());
  }
  throw new PortfolioError("invalid-argument", "알 수 없는 평가 요청입니다.");
}
