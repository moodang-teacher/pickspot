import { onPortfolioStaffState, portfolioRequest, signInPortfolioStaff, signOutAdmin } from "./data.js";
import { criteria, isPortfolioImage, levels, portfolioNames, portfolioStates } from "./functions/rubric.js";
import { icon } from "./icons.js";
import { escapeHtml, managementForm, renderHomeroom, renderOperations } from "./portfolio-management.js";

const params = new URLSearchParams(location.search);
let id = params.get("id");
const staffMode = params.get("role") === "staff";
const teacherEntry = staffMode && params.get("tab") === "teacher";
const fromApp = !id && !staffMode;
const root = document.querySelector("#portfolio-content");
const message = document.querySelector("#portfolio-message");
const roleLink = document.querySelector("#portfolio-role-link");
const leaveDialog = document.querySelector("#portfolio-leave-dialog");
const evaluationNotice = document.querySelector("#portfolio-evaluation-notice");
const date = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" });
const tabs = { teacher: "작품 평가", homeroom: "성실도", admin: "운영·결과" };
let overview;
let participation;
let staffView;
let token;
let account;
let accountRevision = 0;
let view = "list";
let tab = null;
let selected = null;
let nameEntry = "";
let foundEvents = [];
let pendingIdentity;
let needsNumber = false;
let matchedName = null;
let busy = false;

const report = text => { message.textContent = text; };
const request = (action, data = {}) => portfolioRequest(action, { ...data, id });
const validId = typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/u.test(id);
const linkFor = (staff, initialTab) => {
  const url = new URL("portfolio.html", location.href);
  url.searchParams.set("id", id);
  if (staff) url.searchParams.set("role", "staff");
  if (initialTab) url.searchParams.set("tab", initialTab);
  return url.href;
};
const displayName = card => escapeHtml(`${card.name}${card.number ? ` (${card.number}번)` : ""}`);
const imageTag = card => isPortfolioImage(card.imageUrl)
  ? `<img src="${escapeHtml(card.imageUrl)}" alt="" loading="lazy" decoding="async">` : "";
const errorCode = (error, code) => error.code === `functions/${code}` || error.code === code;

function savedToken(value) {
  const tokenKey = `pickspot:portfolio:${id}`;
  try {
    if (value === undefined) return sessionStorage.getItem(tokenKey);
    if (value) sessionStorage.setItem(tokenKey, value);
    else sessionStorage.removeItem(tokenKey);
  } catch { /* Participation can continue in this page with storage disabled. */ }
  return null;
}

function renderHeading() {
  const label = portfolioNames[overview?.label ?? "portfolio"];
  document.title = `${label} | PickSpot`;
  document.querySelector("#portfolio-title").textContent = label;
  const status = document.querySelector("#portfolio-status");
  status.textContent = portfolioStates[overview?.status] ?? "";
  status.className = `status-pill ${overview?.status === "open" ? "active" : "draft"}`;
  status.hidden = !overview;
  roleLink.hidden = !id;
  if (id) {
    roleLink.href = linkFor(!staffMode);
    roleLink.textContent = staffMode ? "학생 화면" : "교사·운영 로그인";
  }
  for (const [selector, value] of [
    ["#portfolio-subtitle", overview?.title],
    ["#portfolio-description", overview?.description],
    ["#portfolio-period", [overview?.startsAt && date.format(overview.startsAt), overview?.endsAt && date.format(overview.endsAt)].filter(Boolean).join(" ~ ")],
  ]) {
    const element = document.querySelector(selector);
    element.textContent = value ?? "";
    element.hidden = !value;
  }
}

function studentFinder() {
  return `<section class="portfolio-panel portfolio-narrow">
    <h2 tabindex="-1">본인 이름으로 전시회 찾기</h2>
    <form data-form="findEvents">
      <label>이름<input name="name" maxlength="40" autocomplete="off" value="${escapeHtml(nameEntry)}" required></label>
      <button class="admin-primary" type="submit">전시회 찾기</button>
    </form>
    ${foundEvents.length > 1 ? `<div class="portfolio-managed">
      <h3>참여할 전시회를 선택하세요</h3>
      ${foundEvents.map(event => `<button class="admin-secondary" type="button" data-event="${escapeHtml(event.id)}">${portfolioNames[event.label]}
        ${event.title ? ` · ${escapeHtml(event.title)}` : ""} · ${portfolioStates[event.status]} ${date.format(event.startsAt)}</button>`).join("")}
    </div>` : ""}
  </section>`;
}

function studentLogin() {
  if (!overview) return `<p class="portfolio-empty">평가 행사 주소를 확인해주세요.</p>`;
  if (!["open", "scheduled"].includes(overview.status)) return `<section class="portfolio-panel portfolio-narrow"><h2>${portfolioStates[overview.status]}</h2>
    <p class="portfolio-empty">작품 평가와 성실도 추천이 마감되었습니다.</p>
    <button class="admin-secondary" type="button" data-view="refresh">새로고침</button></section>`;
  return `<section class="portfolio-panel portfolio-narrow">
    <h2 tabindex="-1">본인 이름 확인</h2>
    <p class="portfolio-small">${overview.status === "scheduled" ? "이름을 확인하면 전시자 카드를 볼 수 있습니다. 평가는 시작 시각 이후에 제출할 수 있습니다." : "현장에서 포트폴리오를 감상한 뒤 본인 이름으로 평가해 주세요."}</p>
    ${matchedName ? `<form data-form="join">
      <p><strong>${escapeHtml(matchedName)}</strong> 학생으로 참여합니다.</p>
      <div class="portfolio-actions"><button class="admin-primary" type="submit">${overview.status === "scheduled" ? "전시 보기" : "평가 시작"}</button><button class="admin-secondary" data-view="changeName" type="button">다시 입력</button></div>
    </form>` : `<form data-form="match">
      <label>이름<input name="name" maxlength="40" autocomplete="off" value="${escapeHtml(nameEntry)}" required></label>
      ${needsNumber ? `<label>동명이인 구분용 출석번호<input name="number" inputmode="numeric" pattern="[0-9]+" maxlength="10" required></label>` : ""}
      <button class="admin-primary" type="submit">이름 확인</button>
    </form>`}
  </section>`;
}

function staffLogin() {
  return `<section class="portfolio-panel portfolio-narrow"><h2>교사·운영 로그인</h2>
    <form data-form="login">
      <label>이메일<input type="email" name="email" autocomplete="username" required></label>
      <label>비밀번호<input type="password" name="password" autocomplete="current-password" required></label>
      <button class="admin-primary" type="submit">로그인</button>
    </form></section>`;
}

function cardList() {
  const { cards, done, nominated, nomineeId, selfName } = participation;
  const completed = new Set(done);
  const open = overview.status === "open";
  const hasSubmitted = done.length || nominated;
  const nominee = cards.find(card => card.id === nomineeId);
  const showCards = view !== "complete";
  return `<section class="portfolio-panel">
    <div class="portfolio-split">
      <div><h2 tabindex="-1">${selfName ? `${escapeHtml(selfName)} 학생이 평가할 작업` : "평가할 작업"}</h2>
        <p class="portfolio-progress">평가 완료 ${done.length}명 / 대상 ${cards.length}명</p>
      </div>
      ${selfName && !hasSubmitted ? `<button class="admin-secondary" type="button" data-view="changeName">이름 다시 확인</button>` : ""}
      ${!showCards ? `<a class="portfolio-link" href="${escapeHtml(linkFor(false))}" data-view="list">작품 목록</a>` : ""}
    </div>
    ${!open ? `<p class="portfolio-empty">${portfolioStates[overview.status]} · 현재 평가를 제출할 수 없습니다.</p>` : ""}
    ${overview.status === "scheduled" ? `<button class="admin-secondary" type="button" data-view="refresh">상태 새로고침</button>` : ""}
    ${!cards.length ? `<p class="portfolio-empty">평가할 작업이 없습니다.</p>` : ""}
    ${showCards ? `<div class="portfolio-grid">${cards.map(card => `<article class="portfolio-card">
      ${imageTag(card)}
      <h3>${displayName(card)}</h3>
      <strong class="portfolio-card-title">${escapeHtml(card.title)}</strong>
      <p>${escapeHtml(card.description)}</p>
      ${completed.has(card.id) ? `<span class="portfolio-card-completed">${icon("circle-check")}평가 완료</span>`
        : `<button class="admin-secondary" type="button" data-view="evaluate" data-card="${escapeHtml(card.id)}"
          ${!open ? "disabled" : ""}>${open ? "평가하기" : overview.status === "scheduled" ? "시작 전" : "제출 종료"}</button>`}
    </article>`).join("")}</div>` : ""}
  </section>
  ${selfName ? `<section class="portfolio-panel portfolio-split"><div><h2>성실도 추천</h2>
    <p class="portfolio-small">${nominee ? `추천한 학생 ${open
      ? `<button class="portfolio-link portfolio-nominee" type="button" data-view="nominate" aria-label="${displayName(nominee)} 추천 수정">${displayName(nominee)}</button>`
      : `<strong>${displayName(nominee)}</strong>`}`
      : nominated ? "추천을 제출했습니다." : "교육과정 동안 꾸준히 노력한 학생을 한 명 추천할 수 있습니다."}</p></div>
    ${open && !nominated && cards.length ? `<button class="admin-secondary" type="button" data-view="nominate">추천하기</button>` : ""}
  </section>` : ""}
  ${selfName && hasSubmitted ? `<div class="portfolio-exit">
    <p class="portfolio-small">모든 평가와 추천을 완료한 후 참여 종료를 눌러주세요.</p>
    <button class="admin-primary" type="button" data-view="leave">참여 종료</button>
  </div>` : ""}`;
}

function evaluationForm() {
  const card = participation.cards.find(item => item.id === selected);
  if (!card) return cardList();
  const submitted = participation.done.includes(card.id);
  return `<section class="portfolio-panel" ${submitted ? "" : "data-update-lock"}>
    <a class="portfolio-link" href="${escapeHtml(linkFor(staffMode))}" data-view="list">작품 목록</a>
    <div class="portfolio-target">${imageTag(card)}<div><h2 tabindex="-1">${displayName(card)} 평가</h2><p>${escapeHtml(card.title)}</p></div></div>
    ${submitted ? `<p class="portfolio-small">평가 완료</p>` : `<form class="portfolio-rubric" data-form="evaluate">
      ${criteria.map(({ id: key, label, description }) => `<fieldset>
        <legend>${label}</legend><p>${description}</p>
        <div class="portfolio-options">${levels.map(level => `<label><input type="radio" name="${key}" value="${level.value}" required><span>${level.label}</span></label>`).join("")}</div>
      </fieldset>`).join("")}
      <button class="admin-primary" type="submit" disabled>평가 제출</button>
    </form>`}
  </section>`;
}

function nominationForm() {
  const { cards, nomineeId } = participation;
  return `<section class="portfolio-panel portfolio-narrow" data-update-lock>
    <header class="portfolio-split portfolio-nomination-heading">
      <h2 tabindex="-1">성실도 추천</h2>
      <a class="portfolio-link" href="${escapeHtml(linkFor(false))}" data-view="list">작품 목록</a>
    </header>
    <p>우리 반에서 교육과정 동안 가장 꾸준하고 성실하게 노력한 학생은 누구인가요?</p>
    <form data-form="nominate">
      <label>추천할 학생<select name="target" required><option value="">한 명 선택</option>
        ${cards.map(card => `<option value="${escapeHtml(card.id)}"${card.id === nomineeId ? " selected" : ""}>${displayName(card)}</option>`).join("")}</select></label>
      <button class="admin-primary" type="submit" ${nomineeId ? "disabled" : ""}>${nomineeId ? "추천 변경 저장" : "추천 제출"}</button>
    </form>
  </section>`;
}

function participationContent() {
  if (view === "evaluate") return evaluationForm();
  if (view === "nominate") return nominationForm();
  return cardList();
}

function render() {
  renderHeading();
  if (!staffMode) {
    root.innerHTML = participation ? participationContent() : id ? studentLogin() : studentFinder();
    return;
  }
  if (!account) {
    root.innerHTML = staffLogin();
    return;
  }
  if (!staffView) {
    root.innerHTML = `<section class="portfolio-panel portfolio-actions">
      <button class="admin-secondary" data-view="refresh" type="button">다시 불러오기</button>
      <button class="admin-secondary" data-view="signOut" type="button">로그아웃</button>
    </section>`;
    return;
  }
  const allowed = Object.keys(tabs).filter(key => staffView.permissions[key]);
  if (!allowed.includes(tab)) tab = allowed.includes("admin") ? "admin" : allowed[0];
  const canSetPermissions = tab === "admin" && staffView.event.status !== "finalized";
  const teacherAccessNotice = !staffView.permissions.teacher && (teacherEntry || canSetPermissions)
    ? `<p class="portfolio-small">현재 계정에 평가 교사 권한이 없습니다.${canSetPermissions
      ? ` <a class="portfolio-link" href="#portfolio-staff-access">교사·담임 권한</a>에서 평가 교사를 추가하세요.`
      : !staffView.permissions.admin && staffView.event.status !== "finalized" ? " 행사 관리자에게 평가 교사 권한을 요청하세요." : ""}</p>`
    : "";
  root.innerHTML = `<nav class="portfolio-tabs portfolio-print-hide" aria-label="평가 업무">
    ${allowed.map(key => `<button class="admin-secondary" type="button" data-tab="${key}" aria-pressed="${tab === key}">${tabs[key]}</button>`).join("")}
    <button class="admin-secondary" data-view="signOut" type="button">로그아웃</button>
  </nav>${teacherAccessNotice}${tab === "admin" ? renderOperations(staffView, linkFor(false), linkFor(true, "teacher"))
    : tab === "homeroom" ? renderHomeroom(staffView) : participationContent()}`;
}

function apply(data, nextView = "list") {
  if (staffMode && !account) return;
  overview = data.event;
  participation = data.participation;
  if (staffMode) staffView = data;
  const allReviewed = participation?.selfName && participation.cards.length > 0 && participation.done.length === participation.cards.length;
  view = allReviewed ? "complete" : nextView;
  if (view !== "evaluate") selected = null;
  if (data.token) {
    token = data.token;
    savedToken(token);
  }
  render();
}

async function loadStudent(nextView) {
  if (token) {
    try {
      apply(await request("studentView", { token }), nextView);
      return;
    } catch (error) {
      if (!errorCode(error, "unauthenticated")) throw error;
      token = null;
      savedToken(null);
      participation = null;
    }
  }
  apply(await request("overview"));
}

async function run(task, button) {
  if (busy) return;
  busy = true;
  root.setAttribute("data-update-lock", "");
  if (button) button.disabled = true;
  report("");
  try { await task(); }
  catch (error) {
    report(error.message || "변경 사항을 처리하지 못했습니다. 다시 시도해주세요.");
  } finally {
    if (button) button.disabled = false;
    busy = false;
    root.removeAttribute("data-update-lock");
  }
}

function openView(next) {
  view = next;
  render();
  root.querySelector("h2[tabindex]")?.focus();
}

function showPortfolioDialog(dialog) {
  dialog.showModal();
  dialog.setAttribute("data-update-lock", "");
}

function showEvaluationNotice(title, message) {
  evaluationNotice.querySelector("h2").textContent = title;
  evaluationNotice.querySelector("p").textContent = message;
  showPortfolioDialog(evaluationNotice);
}

evaluationNotice.addEventListener("close", () => {
  evaluationNotice.removeAttribute("data-update-lock");
  root.querySelector("h2[tabindex]")?.focus();
});

function replaceEventInUrl() {
  const url = new URL(location.href);
  if (id) url.searchParams.set("id", id);
  else url.searchParams.delete("id");
  history.replaceState(null, "", url);
}

function leaveStudent() {
  token = null;
  savedToken(null);
  participation = null;
  nameEntry = "";
  matchedName = null;
  needsNumber = false;
  pendingIdentity = null;
  if (fromApp) {
    id = null;
    overview = null;
    foundEvents = [];
    replaceEventInUrl();
  }
  report("");
  openView("list");
}

leaveDialog.addEventListener("close", () => {
  leaveDialog.removeAttribute("data-update-lock");
  if (leaveDialog.returnValue === "confirm") leaveStudent();
});

async function confirmName() {
  const data = await request("match", pendingIdentity);
  needsNumber = Boolean(data.needsNumber);
  matchedName = needsNumber ? null : `${data.name}${data.number ? ` (${data.number}번)` : ""}`;
  render();
  if (needsNumber) {
    root.querySelector("[name=number]")?.focus();
    report("같은 이름의 전시자가 있습니다. 본인의 출석번호를 입력해주세요.");
  } else {
    root.querySelector("[data-form=join] button")?.focus();
  }
}

async function chooseEvent(event) {
  id = event.id;
  overview = event;
  replaceEventInUrl();
  pendingIdentity = { name: nameEntry, number: "" };
  render();
  await confirmName();
}

root.addEventListener("submit", event => {
  const form = event.target;
  event.preventDefault();
  const values = new FormData(form);
  void run(async () => {
    if (form.dataset.operation) {
      const { action, ...payload } = managementForm(form);
      if (action === "correct" && !window.confirm("선택한 학생 이름의 해당 제출을 취소할까요?")) return;
      const data = await request(action, payload);
      if (action === "staff" && teacherEntry && !staffView.permissions.teacher && data.permissions.teacher) {
        tab = "teacher";
      }
      apply(data);
      report(action === "correct" ? "해당 제출을 취소했습니다." : "저장했습니다.");
      return;
    }
    const action = form.dataset.form;
    if (action === "login") {
      await signInPortfolioStaff(values.get("email"), values.get("password"));
      return;
    }
    if (action === "findEvents") {
      nameEntry = String(values.get("name")).trim();
      const { events } = await request(action, { name: nameEntry });
      foundEvents = events;
      if (events.length === 1) await chooseEvent(events[0]);
      else render();
      if (!events.length) report("이 이름으로 참여할 수 있는 전시회가 없습니다. 등록된 이름을 확인해주세요.");
      return;
    }
    if (action === "match") {
      nameEntry = String(values.get("name")).trim();
      pendingIdentity = { name: nameEntry, number: values.get("number") || "" };
      await confirmName();
      return;
    }
    if (action === "join") {
      apply(await request("join", pendingIdentity));
      root.querySelector("h2[tabindex]")?.focus();
      return;
    }
    if (action === "evaluate" || action === "nominate") {
      const previousTarget = action === "nominate" ? participation.nomineeId : null;
      const payload = action === "evaluate"
        ? { target: selected, ratings: Object.fromEntries(criteria.map(criterion => [criterion.id, Number(values.get(criterion.id))])) }
        : { target: values.get("target"), ...(previousTarget ? { previousTarget } : {}) };
      if (!staffMode) payload.token = token;
      try {
        apply(await request(action, payload));
        if (action === "evaluate" && view === "complete") {
          showEvaluationNotice("작품 평가를 모두 완료했습니다", "평가가 저장됐습니다. 성실도 추천과 참여 종료는 아래에서 확인할 수 있습니다.");
          return;
        }
        report(action === "evaluate" ? "평가를 제출했습니다." : previousTarget ? "성실도 추천을 수정했습니다." : "성실도 추천을 제출했습니다.");
        root.querySelector("h2[tabindex]")?.focus();
      } catch (error) {
        if (action === "evaluate" && errorCode(error, "already-exists")) {
          if (staffMode) apply(await request("staffView"), "evaluate");
          else await loadStudent("evaluate");
          showEvaluationNotice("이미 평가한 작업입니다", "저장된 평가는 수정할 수 없습니다.");
          return;
        }
        if (["already-exists", "failed-precondition", "unauthenticated", "aborted"].some(code => errorCode(error, code))) {
          if (staffMode) apply(await request("staffView"));
          else await loadStudent();
        }
        throw error;
      }
    }
  }, event.submitter);
});

root.addEventListener("input", event => {
  const form = event.target.closest("[data-form=evaluate]");
  if (!form) return;
  form.querySelector("button[type=submit]").disabled = form.querySelectorAll("input:checked").length !== criteria.length;
});

root.addEventListener("change", event => {
  const form = event.target.closest("[data-form=nominate]");
  if (!form || !participation.nomineeId) return;
  form.querySelector("button[type=submit]").disabled = !form.elements.target.value ||
    form.elements.target.value === participation.nomineeId;
});

root.addEventListener("click", event => {
  const control = event.target.closest("button, a[data-view]");
  if (!control) return;
  if (control.matches("a")) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
  }
  if (busy) return;
  const { view: next, card, tab: nextTab, manage, key, event: eventId } = control.dataset;
  if (eventId) {
    const event = foundEvents.find(item => item.id === eventId);
    if (event) void run(() => chooseEvent(event), control);
  } else if (nextTab) {
    tab = nextTab;
    openView("list");
  } else if (next === "evaluate" || next === "nominate" || next === "list") {
    selected = card || null;
    report("");
    openView(next);
  } else if (next === "leave") {
    leaveDialog.returnValue = "";
    showPortfolioDialog(leaveDialog);
  } else if (next === "changeName") {
    leaveStudent();
  } else if (next === "refresh" || manage === "refresh") {
    void run(async () => {
      if (staffMode) apply(await request("staffView"));
      else await loadStudent();
    }, control);
  } else if (next === "signOut") {
    void run(signOutAdmin, control);
  } else if (manage === "print") {
    window.print();
  } else if (manage === "copyStaff") {
    const url = linkFor(true, "teacher");
    void run(async () => {
      try { await navigator.clipboard.writeText(url); report("교사 작품 평가 주소를 복사했습니다."); }
      catch { report(url); }
    }, control);
  } else if (manage === "editStaff") {
    const member = staffView.staff.find(item => item.key === key);
    const form = root.querySelector('[data-operation="staff"]');
    if (member && form) {
      form.elements.email.value = member.email;
      form.elements.teacher.checked = member.teacher;
      form.elements.homeroom.checked = member.homeroom;
      form.elements.teacher.focus();
    }
  } else if (manage) {
    const confirmation = {
      close: "지금 평가를 마감할까요? 이후 작품 평가와 추천 제출이 종료됩니다.",
      finalize: "현재 점수와 시상 결과를 최종 확정할까요?",
      removeStaff: "선택한 교사 계정의 행사 권한을 해제할까요?",
    };
    if (!confirmation[manage] || !window.confirm(confirmation[manage])) return;
    void run(async () => {
      apply(await request(manage, { key: key || null }));
      report(manage === "finalize" ? "평가 결과를 확정했습니다." : "저장했습니다.");
    }, control);
  }
});

if (fromApp) {
  render();
} else if (!validId) {
  root.innerHTML = `<p class="portfolio-empty">유효한 평가 행사 주소로 접속해주세요.</p>`;
} else {
  if (staffMode) {
    try {
      await onPortfolioStaffState(async user => {
        const revision = ++accountRevision;
        account = user;
        staffView = null;
        participation = null;
        overview = null;
        tab = teacherEntry ? "teacher" : null;
        view = "list";
        render();
        if (!user) return;
        try {
          const data = await request("staffView");
          if (revision === accountRevision) apply(data);
        } catch (error) {
          if (revision === accountRevision) {
            render();
            report(error.message);
          }
        }
      });
    } catch (error) { report(error.message); }
  } else {
    token = savedToken();
    try { await loadStudent(); }
    catch (error) {
      root.innerHTML = `<button class="admin-secondary" type="button" data-view="refresh">다시 불러오기</button>`;
      report(error.message);
    }
  }
}
