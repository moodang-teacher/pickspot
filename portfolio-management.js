export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

const number = value => value == null ? "—" : value.toFixed(2);
const bonusScores = [0, 1, 2, 3, 4, 5];
const orderedCards = cards => Object.entries(cards ?? {}).sort(([, a], [, b]) => a.order - b.order);
const studentName = card => `${card.name}${card.number ? ` (${card.number}번)` : ""}`;
const optionsFor = cards => orderedCards(cards).map(([id, card]) => `<option value="${escapeHtml(id)}">${escapeHtml(studentName(card))}</option>`).join("");
const actionButton = (action, label, css = "admin-secondary") => `<button type="button" class="${css}" data-manage="${action}">${label}</button>`;

function recommendationPanel(view) {
  return `<section class="portfolio-panel">
    <h2>성실도 추천 집계</h2>
    <div class="portfolio-table-wrap"><table class="portfolio-table">
      <thead><tr><th scope="col">전시자</th><th scope="col">추천 수</th></tr></thead>
      <tbody>${orderedCards(view.cards).map(([id, card]) =>
        `<tr><th scope="row">${escapeHtml(studentName(card))}</th><td>${view.recommendationCounts[id] ?? 0}건</td></tr>`).join("")}</tbody>
    </table></div>
  </section>`;
}

export function renderHomeroom(view) {
  const editable = ["open", "closed"].includes(view.event.status);
  const cards = orderedCards(view.cards);
  return `<section class="portfolio-panel portfolio-managed">
    <h2>교육과정 성실도</h2>
    <p class="portfolio-small">수업 참여, 과제 수행, 피드백 반영, 꾸준한 노력과 성장을 기준으로 평가합니다. 정당한 사유가 있는 결석은 불이익에서 제외합니다. 저장한 가산점은 종합 집계의 최종 점수에 반영됩니다.</p>
    ${!editable ? `<p class="portfolio-empty">가산점은 평가를 연 뒤 결과 확정 전까지 입력할 수 있습니다.</p>` : ""}
    ${cards.map(([id, card]) => {
      const bonus = view.bonuses?.[id];
      return `<details>
        <summary>${escapeHtml(studentName(card))} · ${bonus ? `${bonus.score}점` : "미입력"}</summary>
        <form data-operation="bonus" data-target="${escapeHtml(id)}">
          <label>가산점 (0~5점)<select name="score" required ${editable ? "" : "disabled"}>
            <option value="">미입력</option>
            ${bonusScores.map(score => `<option value="${score}"${score === bonus?.score ? " selected" : ""}>${score}점</option>`).join("")}
          </select></label>
          <label>평가 근거 (선택)<textarea name="evidence" rows="3" maxlength="1000" ${editable ? "" : "disabled"}>${escapeHtml(bonus?.evidence)}</textarea></label>
          ${editable ? `<button class="admin-primary" type="submit">가산점 저장</button>` : ""}
        </form>
      </details>`;
    }).join("")}
    ${!cards.length ? `<p class="portfolio-empty">등록된 전시자가 없습니다.</p>` : ""}
  </section>${recommendationPanel(view)}`;
}

function resultsPanel(view) {
  const closed = view.event.status === "closed";
  const finalized = view.event.status === "finalized";
  const missing = view.results.filter(row => row.finalScore == null).length;
  return `<section class="portfolio-panel portfolio-print">
    <div class="portfolio-split">
      <div><h2>${finalized ? "최종 평가 결과" : "종합 집계"}</h2>
      <p class="portfolio-small">${finalized ? "확정 결과" : "확정 전 집계"} · 집계 미완료 ${missing}명</p></div>
      <div class="portfolio-actions portfolio-print-hide">${actionButton("print", "인쇄")}
        ${closed ? actionButton("finalize", "결과 확정", "admin-primary") : ""}
      </div>
    </div>
    <div class="portfolio-table-wrap"><table class="portfolio-table">
      <thead><tr>
        <th scope="col">순위</th><th scope="col">전시자</th><th scope="col">교사 평균 (건수)</th><th scope="col">교사 반영</th>
        <th scope="col">학생 평균 (건수)</th><th scope="col">학생 반영</th><th scope="col">성실도</th><th scope="col">최종 점수</th><th scope="col">시상 결과</th>
      </tr></thead>
      <tbody>${view.results.map(row => `<tr>
        <td>${row.rank ?? "—"}</td><th scope="row">${escapeHtml(studentName(row))}</th>
        <td>${number(row.teacherAverage)} (${row.teacherCount})</td><td>${number(row.teacherAverage == null ? null : row.teacherAverage * 0.7)}</td>
        <td>${number(row.studentAverage)} (${row.studentCount})</td><td>${number(row.studentAverage == null ? null : row.studentAverage * 0.3)}</td>
        <td>${row.bonus ?? "미입력"}</td><td>${row.finalScore == null ? "미완료" : number(row.finalScore)}</td>
        <td><span>${escapeHtml(row.award || "—")}</span>${closed ? `<form class="portfolio-inline portfolio-print-hide" data-operation="award" data-target="${escapeHtml(row.id)}">
          <input aria-label="${escapeHtml(row.name)} 시상 결과" name="award" maxlength="100" value="${escapeHtml(row.award)}">
          <button class="admin-secondary" type="submit">저장</button>
        </form>` : ""}</td>
      </tr>`).join("")}</tbody>
    </table></div>
  </section>`;
}

export function renderOperations(view, studentUrl, staffUrl) {
  const published = view.event.status !== "draft";
  const finalized = view.event.status === "finalized";
  const staff = view.staff ?? [];
  return `<section class="portfolio-panel">
    <div class="portfolio-split">
      <div><h2>평가 운영</h2><p class="portfolio-small">학생은 PickSpot의 포트폴리오전시회에서 본인 이름으로 참여합니다.</p></div>
      <div class="portfolio-actions">
        <a class="admin-secondary" href="admin.html">행사 설정</a>
        ${actionButton("refresh", "새로고침")}
        ${["scheduled", "open"].includes(view.event.status) ? actionButton("close", "평가 마감") : ""}
      </div>
    </div>
    <div class="portfolio-actions">
      ${published ? `<a class="admin-secondary" href="${studentUrl}">학생 화면</a>` : ""}
      <a class="admin-secondary" href="${staffUrl}">작품 평가 열기</a>
      ${actionButton("copyStaff", "교사 주소 복사")}
    </div>
  </section>
  ${resultsPanel(view)}
  <section class="portfolio-panel portfolio-managed" id="portfolio-staff-access">
    <h2>교사·담임 권한</h2>
    <p class="portfolio-small">평가 교사는 작품을 평가하고, 담임은 성실도 가산점을 저장합니다. 한 계정에 두 역할을 지정할 수 있습니다.</p>
    <ul>${staff.map(member => `<li class="portfolio-split">
      <span>${escapeHtml(member.email)} · ${[member.teacher && "평가 교사", member.homeroom && "담임"].filter(Boolean).join(" · ")}</span>
      ${finalized ? "" : `<div class="portfolio-actions">
        <button class="admin-secondary" type="button" data-manage="editStaff" data-key="${escapeHtml(member.key)}">권한 수정</button>
        <button class="admin-secondary" type="button" data-manage="removeStaff" data-key="${escapeHtml(member.key)}">권한 해제</button>
      </div>`}
    </li>`).join("")}</ul>
    ${finalized ? "" : `<form data-operation="staff">
      <label>교사 로그인 이메일<input type="email" name="email" maxlength="254" required autocomplete="off" aria-describedby="portfolio-staff-email-hint"></label>
      <p class="portfolio-small" id="portfolio-staff-email-hint">교사가 PickSpot에 로그인할 때 사용하는 등록된 이메일을 입력하세요.</p>
      <div class="portfolio-checks"><label><input type="checkbox" name="teacher">평가 교사</label><label><input type="checkbox" name="homeroom">담임</label></div>
      <button class="admin-primary" type="submit">권한 저장</button>
    </form>`}
  </section>
  <section class="portfolio-panel portfolio-managed">
    <details>
      <summary>학생 평가 진행 현황</summary>
      <ul>${orderedCards(view.cards).map(([id, card]) =>
        `<li>${escapeHtml(studentName(card))} · ${view.studentProgress?.[id] ?? 0} / ${Object.keys(view.cards).length - 1}명 완료</li>`).join("")}</ul>
    </details>
    ${["open", "closed"].includes(view.event.status) ? `<details>
      <summary>이름 오선택 정정</summary>
      <p class="portfolio-small">잘못 들어간 제출 한 건을 취소합니다. 평가 기간 중에는 실제 평가자가 본인 이름으로 다시 제출할 수 있습니다.</p>
      <form data-operation="correct">
        <label>잘못 선택한 학생 이름<select name="student" required><option value="">선택</option>${optionsFor(view.cards)}</select></label>
        <label>취소할 제출<select name="target" required><option value="">선택</option><option value="nomination">성실도 추천</option>${optionsFor(view.cards)}</select></label>
        <button class="admin-secondary" type="submit">해당 제출 취소</button>
      </form>
    </details>` : ""}
  </section>${recommendationPanel(view)}`;
}

export function managementForm(form) {
  const values = new FormData(form);
  const target = form.dataset.target;
  const action = form.dataset.operation;
  if (action === "bonus") {
    const score = values.get("score");
    return { action, target, score: score ? Number(score) : null, evidence: values.get("evidence") };
  }
  if (action === "award") return { action, target, award: values.get("award") };
  if (action === "staff") return { action, email: values.get("email"), teacher: values.has("teacher"), homeroom: values.has("homeroom") };
  const choice = values.get("target");
  return { action, student: values.get("student"), kind: choice === "nomination" ? "nomination" : "evaluation", target: choice };
}
