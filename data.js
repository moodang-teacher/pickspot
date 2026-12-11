import { firebaseConfig } from "./firebase-config.js";

export const isDemo = !firebaseConfig.apiKey || !firebaseConfig.databaseURL || !firebaseConfig.projectId;
const DEMO_KEY = "contest-hunters-demo-v1";
const sdkVersion = "12.19.0";
let firebaseLoading;
let authLoading;
const localEmulators = ["localhost", "127.0.0.1"].includes(location.hostname) && (() => {
  const parameter = new URLSearchParams(location.search).get("emulator");
  try {
    if (parameter === "1") sessionStorage.setItem("pickspot:emulators", "1");
    if (parameter === "0") sessionStorage.removeItem("pickspot:emulators");
    return sessionStorage.getItem("pickspot:emulators") === "1";
  } catch { return parameter === "1"; }
})();
const connection = localEmulators ? {
  apiKey: "demo-pickspot-key",
  projectId: "demo-pickspot",
  authDomain: "demo-pickspot.firebaseapp.com",
  databaseURL: "https://demo-pickspot-default-rtdb.firebaseio.com",
} : firebaseConfig;

const demoSeed = {
  drafts: {},
  exhibitions: {
    "autumn-ideas": {
      title: "2026 가을 아이디어 전시회", description: "우리의 일상에서 발견한 작은 문제들. 학생들의 시선으로 그린 새로운 가능성을 만나보세요.",
      status: "active", startsAt: Date.now() - 86400000, createdAt: Date.now() - 86400000,
      works: {
        "work-1": { title: "도시의 숨", description: "회색 도시 안에서 자연의 호흡을 되찾는 방법을 제안합니다.", order: 1, imageUrl: "" },
        "work-2": { title: "다시, 쓰다", description: "버려진 물건의 두 번째 이야기를 만드는 순환 디자인 프로젝트입니다.", order: 2, imageUrl: "" },
        "work-3": { title: "소리 없는 신호", description: "누구에게나 전달될 수 있는 새로운 안내 언어를 탐구합니다.", order: 3, imageUrl: "" },
        "work-4": { title: "내일의 식탁", description: "지속 가능한 먹거리와 함께하는 가까운 미래를 상상합니다.", order: 4, imageUrl: "" },
        "work-5": { title: "틈의 발견", description: "익숙한 공간의 작은 틈에서 새로운 쓰임을 발견합니다.", order: 5, imageUrl: "" },
        "work-6": { title: "느린 길", description: "속도보다 풍경을 선택하는 이동 경험을 디자인합니다.", order: 6, imageUrl: "" },
        "work-7": { title: "별을 잇다", description: "서로 다른 이야기들을 연결하는 참여형 전시입니다.", order: 7, imageUrl: "" },
        "work-8": { title: "작은 파동", description: "하나의 실천이 만드는 커다란 변화의 시작을 기록합니다.", order: 8, imageUrl: "" },
        "work-9": { title: "우리의 온도", description: "세대와 지역을 잇는 따뜻한 공공 공간을 제안합니다.", order: 9, imageUrl: "" }
      }
    },
    "spring-2026": {
      title: "2026 봄 포스터 전시회", description: "지난 봄, 캠퍼스를 채운 다섯 가지 생각을 다시 만납니다.",
      status: "closed", startsAt: new Date("2026-04-01T09:00:00+09:00").getTime(), endsAt: new Date("2026-04-15T18:00:00+09:00").getTime(), createdAt: new Date("2026-03-20T09:00:00+09:00").getTime(),
      works: {
        "work-1": { title: "빛의 결", description: "자연광이 공간과 사람에게 남기는 흔적을 시각화했습니다.", order: 1 },
        "work-2": { title: "초록 편지", description: "도시에서 자연에게 보내는 짧은 메시지입니다.", order: 2 },
        "work-3": { title: "다른 시선", description: "평범한 사물을 낯선 각도에서 바라봅니다.", order: 3 },
        "work-4": { title: "공유의 모양", description: "함께 쓰는 물건과 공간의 가능성을 그렸습니다.", order: 4 },
        "work-5": { title: "여백의 힘", description: "비워둔 자리가 만들어 내는 풍부한 이야기를 담았습니다.", order: 5 }
      }
    }
  },
  voteCounts: { "autumn-ideas": { "work-1": 24, "work-2": 18, "work-3": 12, "work-4": 15, "work-5": 8, "work-6": 11, "work-7": 17, "work-8": 9, "work-9": 14 }, "spring-2026": { "work-1": 41, "work-2": 28, "work-3": 36, "work-4": 19, "work-5": 24 } }
};

function demoData() {
  try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || demoSeed; }
  catch { return demoSeed; }
}
function saveDemo(data) {
  localStorage.setItem(DEMO_KEY, JSON.stringify(data));
  window.dispatchEvent(new Event("demo-data-change"));
}
export function resetDemoData() {
  if (!isDemo) return;
  localStorage.removeItem(DEMO_KEY);
  Object.keys(localStorage).filter(key => key.startsWith("hasVoted:")).forEach(key => localStorage.removeItem(key));
  window.dispatchEvent(new Event("demo-data-change"));
}
function watchDemo(read, callback) {
  const listener = () => callback(read(demoData()));
  window.addEventListener("storage", listener);
  window.addEventListener("demo-data-change", listener);
  listener();
  return () => { window.removeEventListener("storage", listener); window.removeEventListener("demo-data-change", listener); };
}
async function getFirebase() {
  firebaseLoading ??= Promise.all([
    import(`https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-database.js`),
  ]).then(([appSdk, dbSdk]) => {
    const app = appSdk.initializeApp(connection);
    const db = dbSdk.getDatabase(app);
    if (localEmulators) dbSdk.connectDatabaseEmulator(db, "127.0.0.1", 9000);
    return { app, db, dbSdk };
  }).catch(error => { firebaseLoading = null; throw error; });
  return firebaseLoading;
}
async function getFirebaseAuth() {
  authLoading ??= Promise.all([getFirebase(), import(`https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-auth.js`)])
    .then(([service, authSdk]) => {
      service.authSdk = authSdk;
      service.auth = authSdk.getAuth(service.app);
      if (localEmulators) authSdk.connectAuthEmulator(service.auth, "http://127.0.0.1:9099", { disableWarnings: true });
      return service;
    }).catch(error => { authLoading = null; throw error; });
  return authLoading;
}

export async function subscribeExhibitions(callback, onError) {
  if (isDemo) return watchDemo(data => data.exhibitions, callback);
  const { db, dbSdk } = await getFirebase();
  return dbSdk.onValue(dbSdk.ref(db, "exhibitions"), snapshot => callback(snapshot.val() || {}), onError);
}
export async function subscribeManagedExhibitions(callback, onError) {
  if (isDemo) return watchDemo(data => ({ ...data.exhibitions, ...data.drafts }), callback);
  const { db, dbSdk } = await getFirebase();
  let published = {};
  let drafts = {};
  const emit = () => callback({ ...published, ...drafts });
  const unsubscribePublished = dbSdk.onValue(dbSdk.ref(db, "exhibitions"), snapshot => { published = snapshot.val() || {}; emit(); }, onError);
  const unsubscribeDrafts = dbSdk.onValue(dbSdk.ref(db, "drafts"), snapshot => { drafts = snapshot.val() || {}; emit(); }, onError);
  return () => { unsubscribePublished(); unsubscribeDrafts(); };
}
export async function subscribeVotes(exhibitionId, callback, onError) {
  if (isDemo) return watchDemo(data => data.voteCounts?.[exhibitionId] || {}, callback);
  const { db, dbSdk } = await getFirebase();
  return dbSdk.onValue(dbSdk.ref(db, `voteCounts/${exhibitionId}`), snapshot => callback(snapshot.val() || {}), onError);
}
export async function voteFor(exhibitionId, workId) {
  if (isDemo) {
    const data = demoData();
    if (data.exhibitions?.[exhibitionId]?.status !== "active" || !data.exhibitions[exhibitionId].works?.[workId]) throw new Error("투표가 종료되었거나 작품을 찾을 수 없습니다.");
    data.voteCounts[exhibitionId] ||= {};
    data.voteCounts[exhibitionId][workId] = (Number(data.voteCounts[exhibitionId][workId]) || 0) + 1;
    saveDemo(data);
    return;
  }
  const { db, dbSdk } = await getFirebase();
  const result = await dbSdk.runTransaction(dbSdk.ref(db, `voteCounts/${exhibitionId}/${workId}`), current => (Number(current) || 0) + 1, { applyLocally: false });
  if (!result.committed) throw new Error("투표가 완료되지 않았습니다.");
}

async function hasAdminRole(uid) {
  const { db, dbSdk } = await getFirebase();
  const snapshot = await dbSdk.get(dbSdk.ref(db, `admins/${uid}`));
  return snapshot.val() === true;
}
export async function onAdminState(callback) {
  if (isDemo) { callback(null); return () => {}; }
  const { auth, authSdk } = await getFirebaseAuth();
  let revision = 0;
  const unsubscribe = authSdk.onAuthStateChanged(auth, async user => {
    const currentRevision = ++revision;
    callback(null);
    if (!user) return;
    try {
      const authorized = await hasAdminRole(user.uid);
      if (currentRevision === revision && auth.currentUser?.uid === user.uid) callback(authorized ? user : null);
    } catch (error) {
      if (currentRevision === revision) callback(null);
      console.error("관리자 권한을 확인하지 못했습니다.", error);
    }
  });
  return () => { revision++; unsubscribe(); };
}
export async function signInAdmin(email, password) {
  if (isDemo) throw new Error("Firebase 프로젝트를 연결한 뒤 로그인할 수 있습니다.");
  const { auth, authSdk } = await getFirebaseAuth();
  const credential = await authSdk.signInWithEmailAndPassword(auth, email, password);
  let authorized;
  try { authorized = await hasAdminRole(credential.user.uid); }
  catch (error) { await authSdk.signOut(auth); throw error; }
  if (!authorized) {
    await authSdk.signOut(auth);
    throw new Error("관리자 권한이 없는 계정입니다.");
  }
}
export async function signOutAdmin() {
  if (isDemo) return;
  const { auth, authSdk } = await getFirebaseAuth();
  await authSdk.signOut(auth);
}

export async function onPortfolioStaffState(callback) {
  const { auth, authSdk } = await getFirebaseAuth();
  return authSdk.onAuthStateChanged(auth, callback);
}

export async function signInPortfolioStaff(email, password) {
  const { auth, authSdk } = await getFirebaseAuth();
  await authSdk.signInWithEmailAndPassword(auth, email, password);
}

export async function portfolioRequest(action, data = {}) {
  if (isDemo) throw new Error("포트폴리오전시회 평가에는 Firebase 연결이 필요합니다.");
  const service = await getFirebaseAuth();
  if (!service.portfolioCallable) {
    const functionsSdk = await import(`https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-functions.js`);
    if (!service.portfolioCallable) {
      const functions = functionsSdk.getFunctions(service.app, "asia-southeast1");
      if (localEmulators) functionsSdk.connectFunctionsEmulator(functions, "127.0.0.1", 5001);
      service.portfolioCallable = functionsSdk.httpsCallable(functions, "portfolio");
    }
  }
  const result = await service.portfolioCallable({ ...data, action });
  return result.data;
}
export async function createExhibition(exhibition) {
  if (isDemo) {
    const data = demoData();
    const id = `expo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    if (exhibition.status === "draft") { data.drafts ||= {}; data.drafts[id] = exhibition; }
    else data.exhibitions[id] = exhibition;
    if (exhibition.status === "active") data.voteCounts[id] = Object.fromEntries(Object.keys(exhibition.works).map(key => [key, 0]));
    saveDemo(data);
    return id;
  }
  const { db, dbSdk } = await getFirebase();
  const id = dbSdk.push(dbSdk.ref(db, "exhibitions")).key;
  const updates = { [`${exhibition.status === "draft" ? "drafts" : "exhibitions"}/${id}`]: exhibition };
  if (exhibition.status === "active") Object.keys(exhibition.works).forEach(key => { updates[`voteCounts/${id}/${key}`] = 0; });
  await dbSdk.update(dbSdk.ref(db), updates);
  return id;
}
export async function updateExhibition(id, exhibition) {
  if (isDemo) {
    const data = demoData();
    const previous = data.drafts?.[id] || data.exhibitions[id];
    if (!previous) throw new Error("전시회를 찾을 수 없습니다.");
    if (previous.status !== "draft" && exhibition.status !== previous.status) throw new Error("공개 상태를 변경할 수 없습니다.");
    if (previous.status !== "draft" && Object.keys(previous.works || {}).some(key => !exhibition.works?.[key])) throw new Error("공개한 작품은 삭제할 수 없습니다.");
    if (previous.status === "closed" && Object.keys(exhibition.works || {}).some(key => !previous.works?.[key])) throw new Error("종료된 전시회에는 작품을 추가할 수 없습니다.");
    if (exhibition.status === "active") {
      data.voteCounts[id] ||= {};
      Object.keys(exhibition.works).forEach(key => { data.voteCounts[id][key] ??= 0; });
    }
    if (previous.status === "draft" && exhibition.status === "active") {
      delete data.drafts[id];
      data.exhibitions[id] = exhibition;
    } else if (exhibition.status === "draft") data.drafts[id] = exhibition;
    else data.exhibitions[id] = exhibition;
    saveDemo(data);
    return;
  }
  const { db, dbSdk } = await getFirebase();
  const publishedSnapshot = await dbSdk.get(dbSdk.ref(db, `exhibitions/${id}`));
  const previous = publishedSnapshot.val() || (await dbSdk.get(dbSdk.ref(db, `drafts/${id}`))).val();
  if (!previous) throw new Error("전시회를 찾을 수 없습니다.");
  if (previous.status !== "draft" && exhibition.status !== previous.status) throw new Error("공개 상태를 변경할 수 없습니다.");
  if (previous.status !== "draft" && Object.keys(previous.works || {}).some(key => !exhibition.works?.[key])) throw new Error("공개한 작품은 삭제할 수 없습니다.");
  if (previous.status === "closed" && Object.keys(exhibition.works || {}).some(key => !previous.works?.[key])) throw new Error("종료된 전시회에는 작품을 추가할 수 없습니다.");
  const updates = previous.status === "draft" && exhibition.status === "active"
    ? { [`drafts/${id}`]: null, [`exhibitions/${id}`]: exhibition }
    : { [`${exhibition.status === "draft" ? "drafts" : "exhibitions"}/${id}`]: exhibition };
  if (exhibition.status === "active") Object.keys(exhibition.works).filter(key => previous.status === "draft" || !previous.works?.[key]).forEach(key => { updates[`voteCounts/${id}/${key}`] = 0; });
  await dbSdk.update(dbSdk.ref(db), updates);
}
export async function closeExhibition(id) {
  if (isDemo) {
    const data = demoData();
    if (!data.exhibitions[id]) throw new Error("전시회를 찾을 수 없습니다.");
    data.exhibitions[id].status = "closed";
    data.exhibitions[id].endsAt = Date.now();
    saveDemo(data);
    return;
  }
  const { db, dbSdk } = await getFirebase();
  await dbSdk.update(dbSdk.ref(db, `exhibitions/${id}`), { status: "closed", endsAt: Date.now() });
}
