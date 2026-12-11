import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase, getDatabaseWithUrl } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { handlePortfolio } from "./service.js";
import { PortfolioError } from "./portfolio.js";

const app = initializeApp();

function storage() {
  const emulatorProject = process.env.FIREBASE_DATABASE_EMULATOR_HOST && (app.options.projectId ?? process.env.GCLOUD_PROJECT);
  const db = emulatorProject
    ? getDatabaseWithUrl(`https://${emulatorProject}-default-rtdb.firebaseio.com`, app)
    : getDatabase(app);
  const events = db.ref("portfolioExhibitions");
  return {
    async isAdmin(uid) {
      return (await db.ref("admins").child(uid).get()).val() === true;
    },
    async getAccount(email) {
      try {
        const account = await getAuth().getUserByEmail(email);
        if (!account.disabled) return account;
      } catch (error) {
        if (!["auth/user-not-found", "auth/invalid-email"].includes(error.code)) throw error;
      }
      throw new PortfolioError("not-found", "활성 상태인 Firebase 로그인 계정을 찾을 수 없습니다.");
    },
    async list() {
      return (await events.get()).val() ?? {};
    },
    async get(id) {
      return (await events.child(id).get()).val();
    },
    async create(id, event) {
      await events.child(id).transaction(current => current ?? event);
      return id;
    },
    async change(id, change) {
      const ref = events.child(id);
      let rejected;
      const result = await ref.transaction(current => {
        rejected = undefined;
        if (current === null) return current;
        try {
          return change(current);
        } catch (error) {
          rejected = error;
          return undefined;
        }
      });
      if (rejected) throw rejected;
      const event = result.snapshot.val();
      if (!event) throw new PortfolioError("not-found", "평가 행사를 찾을 수 없습니다.");
      if (!result.committed) throw new PortfolioError("aborted", "변경 사항을 저장하지 못했습니다. 다시 시도해주세요.");
      return event;
    },
  };
}

export const portfolio = onCall({ region: "asia-southeast1" }, async request => {
  try {
    return await handlePortfolio(request.data, request.auth?.uid, storage());
  } catch (error) {
    if (error instanceof PortfolioError) throw new HttpsError(error.code, error.message);
    throw error;
  }
});
