// ============================================================
// Firebase App Initialization
// Single source of truth for `auth`, `db`, `dataCenterDb`, and
// `googleProvider`. Every other module should import these instead of
// re-initializing.
//
// This project talks to TWO separate Firebase projects:
//   1. Users project (firebaseConfigUsers) — Auth + `users` /
//      `email-allow` Realtime Database. This is where people sign in
//      and their profiles live.
//   2. Data Center project (firebaseConfigDataCenter) — a read-mostly
//      Realtime Database maintained by the foundation with the shared
//      content every volunteer sees: beachLocations, beachSchedule,
//      events, groups, roles (tutorials/quizzes/todos), etc.
//
// Firebase apps are namespaced with a second argument to
// initializeApp() so both can be initialized side-by-side in the same
// page without clobbering each other.
// ============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInAnonymously,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfigUsers, firebaseConfigDataCenter } from "./firebase-config.js";

// --- Users project: Auth + users/email-allow database ---
export const app = initializeApp(firebaseConfigUsers, "users");
export const auth = getAuth(app);
export const db = getDatabase(app);
export const googleProvider = new GoogleAuthProvider();

// --- Data Center project: beachLocations/beachSchedule/events/groups/roles ---
export const dataCenterApp = initializeApp(firebaseConfigDataCenter, "dataCenter");
export const dataCenterDb = getDatabase(dataCenterApp);
export const dataCenterAuth = getAuth(dataCenterApp);

/**
 * Ensure the Data Center Firebase app has a valid auth session (anonymous).
 * The Data Center DB rules require `auth != null` for reads; anonymous auth
 * satisfies this without forcing users to sign in to a second project.
 * Call this once before subscribing to any data-center paths.
 * @returns {Promise<import("firebase/auth").User | null>}
 */
export function initDataCenterAuth() {
  return new Promise((resolve) => {
    if (dataCenterAuth.currentUser) {
      resolve(dataCenterAuth.currentUser);
      return;
    }
    const unsub = onAuthStateChanged(dataCenterAuth, (user) => {
      if (user) {
        unsub();
        resolve(user);
      }
    });
    signInAnonymously(dataCenterAuth).catch((err) => {
      console.warn("[Firebase] Data Center anonymous auth failed:", err);
      unsub();
      resolve(null);
    });
  });
}
