import { isDemo, onAdminState, signInAdmin, signOutAdmin, subscribeManagedExhibitions, createExhibition, updateExhibition, closeExhibition, portfolioRequest } from "./data.js";
import { icon } from "./icons.js";
import { portfolioNames, portfolioStates } from "./functions/rubric.js";

const loginPanel = document.querySelector("#login-panel");
const workspace = document.querySelector("#admin-workspace");
const message = document.querySelector("#admin-message");
const list = document.querySelector("#admin-exhibitions");
const portfolioList = document.querySelector("#admin-portfolios");
const fields = document.querySelector("#work-fields");
const form = document.querySelector("#exhibition-form");
let exhibitions = {};
let authorized = false;
let imageLibrary = [];
let editingId = null;
let editingPortfolio = null;
let busy = false;
let portfolioRevision = 0;
let portfolioCreateId = null;

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const thumbnail = path => path.startsWith("assets/works/") ? `assets/work-thumbs/${path.slice("assets/works/".length)}.thumb.webp` : path;
const announce = text => { message.textContent = text; };
const shareUrl = id => new URL(`index.html#/e/${encodeURIComponent(id)}`, location.href).href;
const resultUrl = id => new URL(`result.html?id=${encodeURIComponent(id)}`, location.href).href;
const portfolioUrl = (id, role = "") => new URL(`portfolio.html?id=${encodeURIComponent(id)}${role ? `&role=${role}` : ""}`, location.href).href;
const portfolioMode = () => form.elements.mode.value === "portfolio";

document.addEventListener("error", event => {
  const image = event.target;
  if (image instanceof HTMLImageElement && image.dataset.original) {
    image.src = image.dataset.original;
    delete image.dataset.original;
  }
}, true);

function addWork(work = {}, workId = "") {
  const row = document.createElement("div");
  row.className = "work-field";
  row.dataset.workId = workId;
  row.innerHTML = `<div class="work-field-head"><strong>작품 ${String(fields.children.length + 1).padStart(2, "0")}</strong><button class="remove-work" type="button" aria-label="작품 삭제">삭제</button></div>
    <div class="work-field-grid">
      <label><span class="work-title-label">작품 제목</span><input name="workTitle" maxlength="80" placeholder="작품 제목"></label>
      <label><span class="work-description-label">작품 설명</span><textarea name="workDescription" maxlength="500" rows="2" placeholder="작품을 소개하는 문장"></textarea></label>
      <div class="work-image-field">
        <span>작품 이미지 (선택)</span><input name="workImage" type="hidden">
        <button class="admin-secondary choose-image" type="button" aria-expanded="false">라이브러리에서 선택</button>
        <div class="selected-image" aria-live="polite">선택한 이미지 없음</div><div class="image-library" hidden></div>
      </div>
      <label class="portfolio-field" hidden>전시자 이름 (필수)<input name="studentName" maxlength="40" aria-required="true"></label>
      <label class="portfolio-field" hidden>출석번호 (동명이인일 때)<input name="studentNumber" inputmode="numeric" pattern="[0-9]*" maxlength="10"></label>
    </div>`;
  row.querySelector("[name=workTitle]").value = work.title || "";
  row.querySelector("[name=workDescription]").value = work.description || "";
  row.querySelector("[name=workImage]").value = work.imageUrl || "";
  row.querySelector("[name=studentName]").value = work.name || "";
  row.querySelector("[name=studentNumber]").value = work.number || "";
  if (work.imageUrl) showSelectedImage(row, work.imageUrl);
  const publishedWork = workId && editingId && (editingPortfolio ?? exhibitions[editingId])?.status !== "draft";
  if (publishedWork) { row.querySelector(".remove-work").disabled = true; row.querySelector(".remove-work").title = "공개한 작품은 삭제할 수 없습니다."; }
  row.querySelector(".remove-work").addEventListener("click", () => {
    if (fields.children.length === 1) { announce("작품은 최소 1개 필요합니다."); return; }
    row.remove();
    syncWorkFields();
  });
  row.querySelector(".choose-image").addEventListener("click", event => {
    const panel = row.querySelector(".image-library");
    panel.hidden = !panel.hidden;
    if (!panel.hidden && panel.dataset.loaded !== "true") renderImageLibrary(row);
    event.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
  });
  row.querySelector(".image-library").addEventListener("click", event => {
    const option = event.target.closest("[data-image-index]");
    if (!option) return;
    const image = imageLibrary[Number(option.dataset.imageIndex)];
    if (!image) return;
    row.querySelector("[name=workImage]").value = image.path;
    showSelectedImage(row, image.path);
    row.querySelector(".image-library").hidden = true;
    row.querySelector(".choose-image").setAttribute("aria-expanded", "false");
  });
  row.querySelector(".selected-image").addEventListener("click", event => {
    if (!event.target.closest(".clear-image")) return;
    row.querySelector("[name=workImage]").value = "";
    row.querySelector(".selected-image").textContent = "선택한 이미지 없음";
  });
  fields.append(row);
  syncWorkFields();
}

function syncWorkFields() {
  const portfolio = portfolioMode();
  const locked = editingPortfolio && editingPortfolio.status !== "draft";
  [...fields.children].forEach((row, index) => {
    row.querySelector(".work-field-head strong").textContent = `${portfolio ? "전시자" : "작품"} ${String(index + 1).padStart(2, "0")}`;
    row.querySelector(".work-title-label").textContent = portfolio ? "작품 제목 (필수)" : "작품 제목";
    row.querySelector(".work-description-label").textContent = portfolio ? "작품 설명 (필수)" : "작품 설명";
    row.querySelector(".work-image-field > span").textContent = portfolio ? "대표 이미지 (필수)" : "작품 이미지 (선택)";
    for (const input of row.querySelectorAll("[name=workTitle], [name=workDescription]")) {
      if (portfolio) input.setAttribute("aria-required", "true");
      else input.removeAttribute("aria-required");
    }
    row.querySelectorAll(".portfolio-field").forEach(label => { label.hidden = !portfolio; });
    row.querySelector("[name=studentName]").disabled = !portfolio || Boolean(locked);
    row.querySelector("[name=studentNumber]").disabled = !portfolio || Boolean(locked);
  });
}

function syncMode() {
  const portfolio = portfolioMode();
  const item = editingPortfolio ?? exhibitions[editingId];
  const locked = Boolean(item && item.status !== "draft");
  form.elements.mode.disabled = Boolean(editingId);
  document.querySelector("#portfolio-label").hidden = !portfolio;
  document.querySelector("#portfolio-schedule").hidden = !portfolio;
  form.elements.startsAt.disabled = !portfolio || ["closed", "finalized"].includes(item?.status);
  document.querySelector("#set-portfolio-start-now").hidden = form.elements.startsAt.disabled;
  form.elements.endsAt.disabled = !portfolio || locked;
  document.querySelector("#exhibition-title-label").textContent = portfolio ? "행사 부제 (선택)" : "전시회 제목";
  document.querySelector("#exhibition-description-label").textContent = portfolio ? "행사 소개 (선택)" : "소개";
  form.elements.title.placeholder = portfolio ? "예: 2026 시각디자인과" : "예: 2026 겨울 아이디어 전시회";
  document.querySelector("#work-form-label").textContent = portfolio ? "전시자 카드" : "작품";
  document.querySelector("#add-work span").textContent = portfolio ? "전시자 추가" : "작품 추가";
  document.querySelector("#add-work").disabled = portfolio ? locked : item?.status === "closed";
  document.querySelector("#save-exhibition .button-label").textContent = locked ? "변경사항 저장" : portfolio ? "평가 열기" : "전시회 열기";
  document.querySelector("#editor-hint").textContent = portfolio
    ? locked ? "표시 명칭과 카드 소개를 수정할 수 있습니다. 평가 시작 시각은 마감 전까지 변경할 수 있습니다."
      : "평가 시작 시각과 카드의 필수 항목을 입력하세요. 시작 시각 이후에 학생과 교사가 평가를 제출할 수 있습니다."
    : locked ? "공개한 작품은 투표 기록을 위해 삭제할 수 없습니다. 제목, 설명, 이미지는 수정할 수 있습니다."
      : "작품 이미지는 라이브러리에서 선택합니다. 중간저장한 초안은 관람객에게 보이지 않습니다.";
  syncWorkFields();
}

function showSelectedImage(row, path) {
  const name = imageLibrary.find(image => image.path === path)?.name || decodeURIComponent(path.split("/").pop());
  row.querySelector(".selected-image").innerHTML = `<img src="${escapeHtml(thumbnail(path))}" data-original="${escapeHtml(path)}" alt="" decoding="async"><span>${escapeHtml(name)}</span><button class="clear-image" type="button" aria-label="이미지 선택 취소">${icon("x")}</button>`;
}

function renderImageLibrary(row) {
  const panel = row.querySelector(".image-library");
  panel.dataset.loaded = "true";
  panel.innerHTML = imageLibrary.length
    ? `<div class="image-library-grid">${imageLibrary.map((image, index) => `<button type="button" data-image-index="${index}" title="${escapeHtml(image.name)}"><img src="${escapeHtml(thumbnail(image.path))}" data-original="${escapeHtml(image.path)}" alt="" loading="lazy" decoding="async"><span>${escapeHtml(image.name)}</span></button>`).join("")}</div>`
    : `<p>등록된 이미지가 없습니다. <code>assets/works/</code>에 이미지를 넣고 라이브러리 목록을 생성해주세요.</p>`;
}

async function loadImageLibrary() {
  try {
    const local = ["localhost", "127.0.0.1"].includes(location.hostname);
    let listed = false;
    if (!local) {
      try {
        const response = await fetch("https://api.github.com/repos/moodang-teacher/pickspot/contents/assets/works?ref=main", { cache: "no-store" });
        if (response.ok) {
          const files = await response.json();
          if (Array.isArray(files)) {
            imageLibrary = files.filter(file => file.type === "file" && /\.(jpe?g|png|webp|avif|gif)$/i.test(file.name)).map(file => ({ name: file.name, path: `assets/works/${encodeURIComponent(file.name)}` }));
            listed = true;
          }
        }
      } catch { /* Use the generated local index below. */ }
    }
    if (local || !listed) {
      const response = await fetch("assets/works/index.json", { cache: "no-store" });
      if (!response.ok) throw new Error("이미지 목록을 읽을 수 없습니다.");
      const data = await response.json();
      imageLibrary = Array.isArray(data.images) ? data.images.filter(image => typeof image.path === "string" && image.path.startsWith("assets/works/") && typeof image.name === "string") : [];
    }
  } catch (error) { announce(`이미지 라이브러리를 불러오지 못했습니다: ${error.message}`); }
  [...fields.children].filter(row => !row.querySelector(".image-library").hidden).forEach(renderImageLibrary);
}

function renderList() {
  const entries = Object.entries(exhibitions).sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
  list.innerHTML = entries.length ? entries.map(([id, item]) => `<div class="admin-event"><div class="admin-event-main"><span class="status-pill ${item.status}">${icon(item.status === "draft" ? "circle-dashed" : item.status === "active" ? "circle-dot" : "circle-check")}${item.status === "draft" ? "중간저장" : item.status === "active" ? "투표 진행 중" : "전시 종료"}</span><strong>${escapeHtml(item.title || "제목 없는 전시회")}</strong><small>작품 ${Object.keys(item.works || {}).length}점 · ${new Intl.DateTimeFormat("ko-KR").format(item.startsAt || item.createdAt || Date.now())}</small></div><div class="admin-event-actions"><button type="button" data-edit="${escapeHtml(id)}">${icon("pencil")} 수정</button>${item.status !== "draft" ? `<a href="${shareUrl(id)}" target="_blank" rel="noopener">화면 열기 ${icon("arrow-up-right")}</a><button type="button" data-copy="${escapeHtml(id)}">${icon("copy")} 주소 복사</button><a class="result-print-link" href="${resultUrl(id)}" target="_blank" rel="noopener">${icon("chart-column-increasing")} 평가결과 출력</a>` : ""}${item.status === "active" ? `<button type="button" data-close="${escapeHtml(id)}">투표 종료</button>` : ""}</div></div>`).join("") : `<div class="admin-empty">아직 만든 전시회가 없습니다.</div>`;
}

async function refreshPortfolios() {
  const revision = ++portfolioRevision;
  portfolioList.textContent = "평가 행사 목록을 불러오는 중입니다.";
  try {
    const { events } = await portfolioRequest("list");
    if (revision !== portfolioRevision || !authorized) return;
    events.sort((a, b) => b.createdAt - a.createdAt);
    portfolioList.innerHTML = events.length ? events.map(item => `
      <div class="admin-event">
        <div class="admin-event-main">
          <span class="status-pill ${item.status === "open" ? "active" : "draft"}">${portfolioStates[item.status]}</span>
          <strong>${portfolioNames[item.label]}${item.title ? ` · ${escapeHtml(item.title)}` : ""}</strong>
          <small>전시자 ${item.cardCount}명</small>
        </div>
        <div class="admin-event-actions">
          <button type="button" data-portfolio-edit="${escapeHtml(item.id)}">수정</button>
          <a href="${portfolioUrl(item.id, "staff")}">운영·결과</a>
          ${item.status !== "draft" ? `<a href="${portfolioUrl(item.id)}" target="_blank" rel="noopener">학생 화면</a>` : ""}
        </div>
      </div>`).join("") : `<div class="admin-empty">등록된 평가 행사가 없습니다.</div>`;
  } catch (error) {
    if (revision === portfolioRevision && authorized) portfolioList.textContent = `평가 행사를 불러오지 못했습니다. ${error.message}`;
  }
}

function resetEditor() {
  editingId = null;
  editingPortfolio = null;
  portfolioCreateId = null;
  form.reset();
  fields.innerHTML = "";
  addWork(); addWork();
  document.querySelector("#editor-kicker").textContent = "NEW EXHIBITION";
  document.querySelector("#editor-heading").textContent = "새 전시회 만들기";
  document.querySelector("#editor-hint").textContent = "작품 이미지는 라이브러리에서 선택합니다. 중간저장한 초안은 관람객에게 보이지 않습니다.";
  document.querySelector("#save-draft").hidden = false;
  document.querySelector("#save-exhibition .button-label").textContent = "전시회 열기";
  document.querySelector("#save-exhibition use").setAttribute("href", "assets/lucide-icons.svg#arrow-up-right");
  document.querySelector("#add-work").disabled = false;
  document.querySelector("#cancel-edit").hidden = true;
  syncMode();
  document.dispatchEvent(new Event("pickspot:editor-clean"));
}

function dateTimeValue(timestamp) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  return new Date(timestamp - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function editExhibition(id, portfolio = null) {
  const item = portfolio ?? exhibitions[id];
  if (!item) return;
  editingId = id;
  editingPortfolio = portfolio;
  form.elements.mode.value = portfolio ? "portfolio" : "vote";
  form.elements.portfolioLabel.value = portfolio?.label || "portfolio";
  form.elements.startsAt.value = dateTimeValue(portfolio?.startsAt);
  form.elements.endsAt.value = dateTimeValue(portfolio?.endsAt);
  form.elements.title.value = item.title || "";
  form.elements.description.value = item.description || "";
  fields.innerHTML = "";
  Object.entries(item.works || {}).sort((a, b) => (a[1].order || 0) - (b[1].order || 0)).forEach(([workId, work]) => addWork(work, workId));
  if (!fields.children.length) addWork();
  document.querySelector("#editor-kicker").textContent = item.status === "draft" ? "DRAFT EXHIBITION" : "EDIT EXHIBITION";
  document.querySelector("#editor-heading").textContent = item.status === "draft" ? "중간저장한 전시회 이어서 만들기" : "전시회 수정";
  document.querySelector("#editor-hint").textContent = item.status === "draft" ? "중간저장한 내용은 관람객에게 보이지 않습니다. 준비되면 전시회를 열어주세요." : "공개한 작품은 투표 기록을 위해 삭제할 수 없습니다. 제목, 설명, 이미지는 수정할 수 있습니다.";
  document.querySelector("#save-draft").hidden = item.status !== "draft";
  document.querySelector("#save-exhibition .button-label").textContent = item.status === "draft" ? "전시회 열기" : "변경사항 저장";
  document.querySelector("#save-exhibition use").setAttribute("href", `assets/lucide-icons.svg#${item.status === "draft" ? "arrow-up-right" : "circle-check"}`);
  document.querySelector("#add-work").disabled = item.status === "closed";
  document.querySelector("#cancel-edit").hidden = false;
  syncMode();
  document.querySelector("#editor-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function collectExhibition(publish, portfolio) {
  const previous = editingId ? (editingPortfolio ?? exhibitions[editingId]) : null;
  if (editingId && !previous) throw new Error("전시회를 찾을 수 없습니다. 목록을 새로고침해주세요.");
  const title = form.elements.title.value.trim();
  const description = form.elements.description.value.trim();
  const startInput = form.elements.startsAt;
  if (portfolio && publish && !startInput.disabled && !startInput.value) {
    startInput.focus();
    throw new Error("평가 시작 시각을 입력해주세요.");
  }
  if (!portfolio && publish && (!title || !description)) throw new Error("전시회 제목과 소개를 입력해주세요.");
  const works = {};
  const usedIds = new Set(Object.keys(previous?.works || {}));
  let nextNumber = Math.max(0, ...[...usedIds].map(id => Number(/^work-(\d+)$/.exec(id)?.[1]) || 0)) + 1;
  [...fields.children].forEach((row, index) => {
    const name = row.querySelector("[name=workTitle]").value.trim();
    const detail = row.querySelector("[name=workDescription]").value.trim();
    const imageUrl = row.querySelector("[name=workImage]").value.trim();
    const student = portfolio ? row.querySelector("[name=studentName]").value.trim() : "";
    const number = portfolio ? row.querySelector("[name=studentNumber]").value.trim() : "";
    if ((!publish || portfolio) && !row.dataset.workId && !name && !detail && !imageUrl && !student && !number) return;
    if (publish && portfolio) {
      const missing = [
        [student, "[name=studentName]", "전시자 이름을 입력해주세요."],
        [name, "[name=workTitle]", "작품 제목을 입력해주세요."],
        [imageUrl, ".choose-image", "대표 이미지를 선택해주세요."],
        [detail, "[name=workDescription]", "작품 설명을 입력해주세요."],
      ].find(([value]) => !value);
      if (missing) {
        const [, selector, message] = missing;
        row.querySelector(selector).focus();
        throw new Error(`${index + 1}번 카드의 ${message}`);
      }
    } else if (publish && (!name || !detail)) {
      throw new Error(`${index + 1}번 작품의 제목과 설명을 입력해주세요.`);
    }
    let id = row.dataset.workId;
    if (!id) { do { id = `work-${nextNumber++}`; } while (usedIds.has(id)); usedIds.add(id); }
    works[id] = { title: name, description: detail, imageUrl, order: index + 1, ...(portfolio ? { name: student, number } : {}) };
  });
  if (portfolio) {
    if (publish && !Object.keys(works).length) {
      fields.querySelector("[name=studentName]")?.focus();
      throw new Error("전시자 카드를 최소 1명 등록해주세요.");
    }
    if (!editingId) portfolioCreateId ??= `p-${crypto.randomUUID()}`;
    return {
      id: editingId, createId: portfolioCreateId, label: form.elements.portfolioLabel.value, title, description, cards: works, open: publish,
      ...(startInput.value !== dateTimeValue(editingPortfolio?.startsAt)
        ? { startsAt: startInput.value ? Date.parse(startInput.value) : null } : {}),
      endsAt: form.elements.endsAt.value ? Date.parse(form.elements.endsAt.value) : null,
    };
  }
  if (publish && !Object.keys(works).length) throw new Error("작품을 최소 1개 추가해주세요.");
  const now = Date.now();
  const status = previous && previous.status !== "draft" ? previous.status : publish ? "active" : "draft";
  return { ...previous, title, description, status, createdAt: previous?.createdAt || now, ...(status === "active" && !previous?.startsAt ? { startsAt: now } : {}), updatedAt: now, works };
}

async function saveEditor(publish) {
  if (!authorized || busy) return;
  busy = true;
  document.querySelectorAll("#save-draft, #save-exhibition").forEach(button => { button.disabled = true; });
  try {
    const portfolio = portfolioMode();
    const item = collectExhibition(publish, portfolio);
    const id = editingId;
    const wasPublished = Boolean(id && (editingPortfolio ?? exhibitions[id])?.status !== "draft");
    if (portfolio) {
      await portfolioRequest("save", item);
      resetEditor();
      announce(wasPublished ? "평가 행사 변경사항을 저장했습니다." : publish ? "평가 행사를 열었습니다. 학생은 PickSpot의 포트폴리오전시회에서 본인 이름으로 들어올 수 있습니다." : "평가 행사 초안을 저장했습니다.");
      await refreshPortfolios();
      return;
    }
    if (id) await updateExhibition(id, item);
    else await createExhibition(item);
    resetEditor();
    announce(item.status === "draft" ? "중간저장했습니다. 목록의 수정 버튼에서 이어서 작성할 수 있습니다." : wasPublished ? "전시회 변경사항을 저장했습니다." : "전시회를 열었습니다.");
  } catch (error) { announce(`저장하지 못했습니다: ${error.message}`); }
  finally { busy = false; document.querySelectorAll("#save-draft, #save-exhibition").forEach(button => { button.disabled = false; }); }
}

document.querySelector("#add-work").addEventListener("click", () => addWork());
document.querySelector("#save-draft").addEventListener("click", () => saveEditor(false));
document.querySelector("#cancel-edit").addEventListener("click", resetEditor);
document.querySelector("#set-portfolio-start-now").addEventListener("click", () => {
  const input = form.elements.startsAt;
  input.value = dateTimeValue(Date.now());
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
form.elements.mode.addEventListener("change", syncMode);
resetEditor();
loadImageLibrary();
document.querySelector("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button"); button.disabled = true;
  try { const values = new FormData(event.currentTarget); await signInAdmin(values.get("email"), values.get("password")); announce("로그인했습니다."); }
  catch (error) { announce(`로그인 실패: ${error.message}`); }
  finally { button.disabled = false; }
});
document.querySelector("#sign-out").addEventListener("click", async () => { await signOutAdmin(); announce("로그아웃했습니다."); });

form.addEventListener("submit", async event => {
  event.preventDefault();
  await saveEditor(true);
});

list.addEventListener("click", async event => {
  const edit = event.target.closest("[data-edit]");
  if (edit) { editExhibition(edit.dataset.edit); return; }
  const copy = event.target.closest("[data-copy]");
  if (copy) { try { await navigator.clipboard.writeText(shareUrl(copy.dataset.copy)); announce("전시회 주소를 복사했습니다."); } catch { announce(`주소를 복사할 수 없습니다. ${shareUrl(copy.dataset.copy)}`); } return; }
  const close = event.target.closest("[data-close]");
  if (close) {
    const item = exhibitions[close.dataset.close];
    if (!item) return;
    if (close.dataset.armed !== "true") {
      close.dataset.armed = "true";
      close.textContent = "정말 종료하기";
      announce(`「${item.title}」의 투표를 종료하면 다시 열 수 없습니다. 버튼을 한 번 더 누르면 종료됩니다.`);
      return;
    }
    close.disabled = true;
    try { await closeExhibition(close.dataset.close); announce("투표를 종료했습니다. 결과는 계속 조회할 수 있습니다."); }
    catch (error) { announce(`종료하지 못했습니다: ${error.message}`); close.disabled = false; }
  }
});

portfolioList.addEventListener("click", async event => {
  const edit = event.target.closest("[data-portfolio-edit]");
  if (edit && !busy) {
    edit.disabled = true;
    try {
      const { event: item, cards } = await portfolioRequest("staffView", { id: edit.dataset.portfolioEdit });
      if (authorized) editExhibition(item.id, { ...item, works: cards });
    } catch (error) { announce(`평가 행사를 불러오지 못했습니다. ${error.message}`); }
    finally { edit.disabled = false; }
  }
});

if (isDemo) {
  document.querySelector("#admin-demo").hidden = false;
  document.querySelectorAll("#login-form input, #login-form button").forEach(field => { field.disabled = true; });
}
try {
  let unsubscribeList;
  let revision = 0;
  await onAdminState(async user => {
    const currentRevision = ++revision;
    unsubscribeList?.(); unsubscribeList = null;
    authorized = Boolean(user);
    loginPanel.hidden = authorized;
    workspace.hidden = !authorized;
    if (!authorized) { exhibitions = {}; portfolioRevision += 1; portfolioList.textContent = ""; renderList(); resetEditor(); return; }
    void refreshPortfolios();
    try {
      const unsubscribe = await subscribeManagedExhibitions(data => { if (currentRevision === revision) { exhibitions = data; renderList(); } }, error => announce(`전시회 목록을 불러오지 못했습니다: ${error.message}`));
      if (currentRevision === revision) unsubscribeList = unsubscribe;
      else unsubscribe();
    } catch (error) { if (currentRevision === revision) announce(`전시회 목록을 불러오지 못했습니다: ${error.message}`); }
  });
} catch (error) { announce(`운영자 화면을 시작하지 못했습니다: ${error.message}`); }
