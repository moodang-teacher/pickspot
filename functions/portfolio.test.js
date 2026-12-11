import assert from "node:assert/strict";
import { test } from "node:test";
import { handlePortfolio } from "./service.js";
import { aggregate, evaluationScore } from "./portfolio.js";

const grades = (preparation = 5, aesthetics = 5, creativity = 5, completion = 5) =>
  ({ preparation, aesthetics, creativity, completion });

function setup() {
  const createId = "p-01234567-1234-5678-9000-123456789abc";
  const events = {};
  let now = 1_800_000_000_000;
  const store = {
    async isAdmin(uid) { return uid === "admin"; },
    async list() { return events; },
    async get(id) { return structuredClone(events[id]); },
    async create(id, event) { events[id] ??= event; return id; },
    async change(id, update) {
      events[id] = update(structuredClone(events[id]));
      return structuredClone(events[id]);
    },
    async getAccount(email) { return { email, uid: email.split("@")[0] }; },
  };
  const call = (action, payload = {}, uid = null) => handlePortfolio({ action, id: createId, ...payload }, uid, store, () => now);
  const card = (name, number = "") => ({
    name, number, title: `${name}의 포트폴리오`, description: "현장 전시", imageUrl: "assets/works/cover.webp",
  });
  const data = {
    createId, label: "portfolio", open: true, startsAt: now,
    cards: { "work-1": card("김 가"), "work-2": card("한나"), "work-3": card("윤슬") },
  };
  const publish = overrides => call("save", { ...data, id: null, ...overrides }, "admin");
  return { call, publish, card, data, now: () => now, advance: ms => { now += ms; } };
}

test("event drafts are private and publishing or renaming preserves the event and cards", async () => {
  const { call, publish, data } = setup();
  await assert.rejects(call("list"), { code: "unauthenticated" });
  const draft = await publish({ open: false });
  await assert.rejects(call("overview"), { code: "not-found" });
  assert.deepEqual(await publish({ open: false }), draft);
  assert.equal((await call("list", {}, "admin")).events.length, 1);
  await call("save", data, "admin");
  const { token } = await call("join", { name: "김가" });
  await call("save", { ...data, label: "graduation" }, "admin");
  const view = await call("studentView", { token });
  assert.equal(view.event.id, draft.id);
  assert.equal(view.event.label, "graduation");
  assert.deepEqual(view.participation.cards.map(card => card.id), ["work-2", "work-3"]);
  await assert.rejects(call("save", { ...data, cards: {} }, "admin"), { code: "invalid-argument" });
});

test("names come from cards and duplicate names require distinct attendance numbers", async () => {
  const { call, publish, card } = setup();
  await assert.rejects(publish({ cards: { "work-1": card("한나"), "work-2": card("한나") } }), { code: "invalid-argument" });
  await publish({ cards: { "work-1": card("한나", "01"), "work-2": card("한나", "2") } });
  const preview = await call("overview");
  assert.equal(Object.hasOwn(preview.event, "cards"), false);
  assert.equal(Object.hasOwn(preview.event, "sessionSecret"), false);
  assert.deepEqual(await call("match", { name: "한나" }), { needsNumber: true });
  await assert.rejects(call("join", { name: "한나", number: "3" }), { code: "not-found" });
  const { participation } = await call("join", { name: "한나", number: "1" });
  assert.deepEqual(participation.cards.map(card => [card.id, card.number]), [["work-2", "2"]]);
});

test("a start time is required to publish and can be corrected before the evaluation closes", async () => {
  const { call, publish, data, now, advance } = setup();
  await assert.rejects(publish({ startsAt: null }), { code: "invalid-argument", message: "평가 시작 시각을 입력해주세요." });
  await publish({ open: false, startsAt: null });
  assert.deepEqual((await call("findEvents", { name: "김가" })).events, []);
  const date = now();
  await call("save", { ...data, startsAt: date + 1_000, endsAt: date + 2_000 }, "admin");
  const found = await call("findEvents", { name: "김가" });
  assert.equal(found.events[0].status, "scheduled");
  assert.equal(Object.hasOwn(found.events[0], "cards"), false);
  assert.deepEqual((await call("findEvents", { name: "미등록" })).events, []);
  const { token } = await call("join", { name: "김가" });
  await assert.rejects(call("evaluate", { token, target: "work-2", ratings: grades() }), { code: "failed-precondition" });
  await assert.rejects(call("save", { ...data, startsAt: date + 3_000, endsAt: date + 4_000 }, "admin"), { code: "invalid-argument" });
  await call("save", data, "admin");
  await call("evaluate", { token, target: "work-2", ratings: grades() });
  assert.deepEqual((await call("studentView", { token })).participation.done, ["work-2"]);
  advance(2_000);
  await call("save", { ...data, startsAt: date + 500 }, "admin");
  const { event } = await call("studentView", { token });
  assert.equal(event.startsAt, date);
  assert.equal(event.status, "closed");
});

test("self-rating, incomplete ratings and duplicate submissions are rejected across sessions", async () => {
  const { call, publish } = setup();
  await publish();
  const { token } = await call("join", { name: "김가" });
  const otherDevice = await call("join", { name: "김가" });
  await assert.rejects(call("studentView", { token: token.slice(0, -1) + (token.endsWith("X") ? "Y" : "X") }), { code: "unauthenticated" });
  await assert.rejects(call("evaluate", { token, target: "work-1", ratings: grades() }), { code: "failed-precondition" });
  await assert.rejects(call("evaluate", { token, target: "work-2", ratings: { preparation: 5 } }), { code: "invalid-argument" });
  await call("evaluate", { token, target: "work-2", ratings: grades() });
  await assert.rejects(call("evaluate", { token: otherDevice.token, target: "work-2", ratings: grades(4) }), { code: "already-exists" });
  const { participation } = await call("studentView", { token });
  assert.deepEqual(participation.done, ["work-2"]);
  assert.equal(Object.hasOwn(participation, "evaluations"), false);
});

test("students see only their own recommendation and editing it replaces the single counted record", async () => {
  const { call, publish } = setup();
  await publish();
  const { token } = await call("join", { name: "김가" });
  await assert.rejects(call("nominate", { token, target: "work-1" }), { code: "failed-precondition" });
  const initial = await call("nominate", { token, target: "work-2" });
  assert.equal(initial.participation.nomineeId, "work-2");
  assert.equal((await call("join", { name: "한나" })).participation.nomineeId, null);
  await assert.rejects(call("nominate", { token, target: "work-3" }), { code: "already-exists" });
  await assert.rejects(call("nominate", { token, target: "work-1", previousTarget: "work-2" }), { code: "failed-precondition" });
  const edited = await call("nominate", { token, target: "work-3", previousTarget: "work-2" });
  assert.equal(edited.participation.nomineeId, "work-3");
  await assert.rejects(call("nominate", { token, target: "work-2", previousTarget: "work-2" }), { code: "aborted" });
  assert.equal((await call("studentView", { token })).participation.nomineeId, "work-3");
  const { recommendationCounts, results } = await call("staffView", {}, "admin");
  assert.deepEqual(recommendationCounts, { "work-1": 0, "work-2": 0, "work-3": 1 });
  assert.equal(results[1].bonus, null);
  await assert.rejects(call("staffView", {}, "random-user"), { code: "permission-denied" });
  await call("correct", { student: "work-1", kind: "nomination" }, "admin");
  await assert.rejects(call("studentView", { token }), { code: "unauthenticated" });
  assert.equal((await call("join", { name: "김가" })).participation.nominated, false);
});

test("teacher access, bonus access and deadline are checked before saving grades", async () => {
  const { call, publish, now, advance } = setup();
  await publish({ startsAt: now() + 1000, endsAt: now() + 2000 });
  await call("staff", { email: "teacher@example.test", teacher: true }, "admin");
  await call("staff", { email: "homeroom@example.test", homeroom: true }, "admin");
  const preview = await call("join", { name: "김가" });
  assert.equal(preview.event.status, "scheduled");
  await assert.rejects(call("evaluate", { token: preview.token, target: "work-2", ratings: grades() }), { code: "failed-precondition" });
  advance(1000);
  const { token } = await call("join", { name: "한나" });
  await assert.rejects(call("evaluate", { target: "work-1", ratings: grades() }, "homeroom"), { code: "permission-denied" });
  await assert.rejects(call("bonus", { target: "work-1", score: 0 }, "teacher"), { code: "permission-denied" });
  await assert.rejects(call("bonus", { target: "work-1", score: 6 }, "homeroom"), { code: "invalid-argument" });
  await call("evaluate", { target: "work-1", ratings: grades() }, "teacher");
  await call("evaluate", { token, target: "work-1", ratings: grades() });
  await call("nominate", { token, target: "work-1" });
  advance(1000);
  await assert.rejects(call("evaluate", { target: "work-2", ratings: grades() }, "teacher"), { code: "failed-precondition" });
  await assert.rejects(call("nominate", { token, target: "work-3", previousTarget: "work-1" }), { code: "failed-precondition" });
  await call("bonus", { target: "work-1", score: 0 }, "homeroom");
  await call("award", { target: "work-1", award: "우수상" }, "admin");
  const view = await call("finalize", {}, "admin");
  assert.equal(view.event.status, "finalized");
  assert.equal(view.results[0].finalScore, 100);
  assert.equal(view.results[0].award, "우수상");
  assert.equal(view.results[1].finalScore, null);
  await assert.rejects(call("bonus", { target: "work-1", score: 5 }, "homeroom"), { code: "failed-precondition" });
});

test("the rubric produces 95.80 and 105, and exact ties preserve rank", () => {
  assert.equal(evaluationScore(grades(4, 5, 4, 5)), 92);
  assert.equal(evaluationScore(grades(5, 4, 5, 4)), 88);
  assert.equal(evaluationScore(grades(1, 1, 1, 1)), 20);
  const cards = Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((id, index) => [id, { name: id, order: index + 1 }]));
  const rows = aggregate({
    cards, bonuses: { a: { score: 5 }, b: { score: 5 }, c: { score: 5 }, d: { score: 0 }, e: { score: 0 }, f: { score: 5 } },
    evaluations: {
      teacher: {
        a: { role: "teacher", ratings: grades() }, b: { role: "teacher", ratings: grades(4, 5, 4, 5) },
        c: { role: "teacher", ratings: grades(4, 5, 4, 5) },
        d: { role: "teacher", ratings: grades() }, e: { role: "teacher", ratings: grades() },
        f: { role: "teacher", ratings: grades() },
      },
      student: {
        a: { role: "student", ratings: grades() }, b: { role: "student", ratings: grades(5, 4, 5, 4) },
        c: { role: "student", ratings: grades(5, 4, 5, 4) },
        d: { role: "student", ratings: grades() }, e: { role: "student", ratings: grades() },
      },
    },
  });
  assert.deepEqual(rows.map(row => [row.id, row.rank, row.finalScore]), [
    ["a", 1, 105], ["d", 2, 100], ["e", 2, 100], ["b", 4, 95.8], ["c", 4, 95.8], ["f", null, null],
  ]);
});
