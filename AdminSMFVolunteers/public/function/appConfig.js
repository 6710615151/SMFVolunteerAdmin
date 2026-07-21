/**
 * appConfig.js — ตัวกลางจัดการ Firebase + การตั้งค่า admin
 *
 * อนุญาตเฉพาะผู้ใช้ที่มีอีเมลอยู่ใน org domain ที่กำหนด
 * (ดูค่า domain ได้จาก ALLOWED_EMAIL_DOMAINS ด้านล่าง
 *  หรือตั้งค่าใน Database: adminConfig/allowedEmailDomains)
 */

import { initializeApp, getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithCredential, signOut, initializeAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, get, set, push, remove, update, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const dbSdk = { ref, get, set, push, remove, update, onValue };

import * as env from "../env.js";

// ── ค่าเริ่มต้น org domain ที่ได้รับสิทธิ์ admin ───────────────────────
export const ALLOWED_EMAIL_DOMAINS = [
  "sustainablemaikhaofoundation.com",
  "sustainablemaikhaofoundation.org",
];

// ── Cloudinary / EmailJS / Groq (อ่านจาก env.js) ───────────────────────
export const CLOUDINARY_CLOUD_NAME = env.CLOUDINARY_CLOUD_NAME;
export const CLOUDINARY_UPLOAD_PRESET = env.CLOUDINARY_UPLOAD_PRESET;
export const CLOUDINARY_USER_CLOUD_NAME = env.CLOUDINARY_USER_CLOUD_NAME;
export const CLOUDINARY_USER_UPLOAD_PRESET = env.CLOUDINARY_USER_UPLOAD_PRESET;
export const EMAILJS_SERVICE_ID = env.EMAILJS_SERVICE_ID;
export const EMAILJS_TEMPLATE_ID = env.EMAILJS_TEMPLATE_ID;
export const EMAILJS_PUBLIC_KEY = env.EMAILJS_PUBLIC_KEY;
export const NOTIFICATION_EMAIL = env.NOTIFICATION_EMAIL;
export const GROQ_API_KEYS = env.GROQ_API_KEYS || [];
export const GROQ_MODEL = "llama-3.3-70b-versatile";

// ── Admin / Data-center app (ของ admin เอง) ───────────────────────────────
const adminConfig = {
  apiKey: env.FIREBASE_API_KEY,
  authDomain: env.FIREBASE_AUTH_DOMAIN,
  databaseURL: env.FIREBASE_DATABASE_URL,
  projectId: env.FIREBASE_PROJECT_ID,
  storageBucket: env.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID,
  appId: env.FIREBASE_APP_ID,
  measurementId: env.FIREBASE_MEASUREMENT_ID,
};

// ── Client / Volunteer app (อ่านข้อมูล user จากฝั่งอาสาสมัคร) ───────────────
const clientConfig = {
  apiKey: env.CLIENT_FIREBASE_API_KEY,
  authDomain: env.CLIENT_FIREBASE_AUTH_DOMAIN,
  databaseURL: env.CLIENT_FIREBASE_DATABASE_URL,
  projectId: env.CLIENT_FIREBASE_PROJECT_ID,
  storageBucket: env.CLIENT_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.CLIENT_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.CLIENT_FIREBASE_APP_ID,
  measurementId: env.CLIENT_FIREBASE_MEASUREMENT_ID,
};

// ── ไม่ใช้โปรเจกต์ tutorial แยกอีกต่อไป รวมเข้า admin project เดียว ──

let _adminApp = null;
let _clientApp = null;
let _auth = null;
let _db = null;
let _clientDb = null;
let _clientAuth = null;

export function isClientFirebaseConfigured() {
  return !!(clientConfig.apiKey && clientConfig.apiKey !== "YOUR_CLIENT_FIREBASE_API_KEY");
}

function waitForClientAuth() {
  return new Promise((resolve) => {
    const auth = _clientAuth;
    if (!auth) { resolve(); return; }
    const cached = auth.currentUser;
    if (cached) {
      cached.getIdToken().then(() => resolve());
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        unsubscribe();
        user.getIdToken().then(() => resolve());
      }
    });
    setTimeout(() => {
      unsubscribe();
      if (!auth.currentUser) {
        signInAnonymously(auth)
          .then(() => resolve())
          .catch((e) => {
            console.error(
              "[appConfig] Client project anonymous sign-in failed — " +
              "this is almost always because Anonymous sign-in is not enabled " +
              "in the Firebase console for the smfvolunteers-th project " +
              "(Authentication → Sign-in method → Anonymous):",
              e
            );
            resolve();
          });
      } else {
        resolve();
      }
    }, 3000);
  });
}

let _clientDbReady = null;

function initClientDb() {
  if (!_clientDbReady) {
    _clientDbReady = (async () => {
      if (!_clientApp) await getClientFirebase(false);
      await waitForClientAuth();
      if (!_clientDb) _clientDb = getDatabase(_clientApp);
    })();
  }
  return _clientDbReady;
}

export async function getClientFirebase(includeDb = true) {
  if (!_clientApp) {
    _clientApp = initializeApp(clientConfig, "client");
    _clientAuth = getAuth(_clientApp);
  }
  const result = { app: _clientApp, auth: _clientAuth, dbSdk };
  if (includeDb) {
    await initClientDb();
    return { ...result, db: _clientDb };
  }
  return result;
}

/**
 * Sign in to the Client Firebase project using a Google credential
 * obtained from the Admin project sign-in. This lets the admin read
 * `email-allow/` (which requires admin-level auth in the client project).
 * Call this right after the admin signs in to the Admin project.
 * @param {import("firebase/auth").UserCredential} credential
 */
export async function signInClientWithGoogle(googleCredential) {
  const { auth: clientAuth } = await getClientFirebase(false);
  try {
    await signInWithCredential(clientAuth, googleCredential);
  } catch (e) {
    console.warn("[Client] Google sign-in failed, anonymous auth will be used:", e);
  }
}

// groups / roles / events ทั้งหมดอยู่ใน admin project เดียว
export async function getGroupFirebase() {
  const { app, db, dbSdk } = await getFirebase();
  return { app, db, dbSdk };
}

let _firebasePromise = null;
let _dbReady = null;

function initDb() {
  if (!_dbReady) {
    _dbReady = getFirebase(false).then(() => {
      if (!_db) {
        _db = getDatabase(_adminApp);
      }
    });
  }
  return _dbReady;
}

async function ensureDb() {
  await initDb();
  return _db;
}

export async function getFirebase(includeDb = true) {
  if (!_firebasePromise) {
    _firebasePromise = (async () => {
      if (!_adminApp) {
        try {
          _adminApp = initializeApp(adminConfig, "admin");
        } catch (e) {
          try { _adminApp = getApp("admin"); } catch (_) { throw e; }
        }
      }
      if (!_auth) {
        try {
          _auth = getAuth(_adminApp);
        } catch (e) {
          _auth = initializeAuth(_adminApp);
        }
      }
      return { app: _adminApp, auth: _auth };
    })().catch((err) => {
      _firebasePromise = null;
      console.error("[getFirebase] Firebase init ล้มเหลว:", err);
      throw err;
    });
  }
  const result = await _firebasePromise;
  if (includeDb) {
    const db = await ensureDb();
    return { ...result, db, dbSdk };
  }
  return result;
}

export function getDb() {
  return getFirebase().then((r) => r.db);
}

export function getClientDb() {
  return getClientFirebase().then((r) => r.db);
}

export function getAuthInstance() {
  return getFirebase().then((r) => r.auth);
}

// ── ดึงรายการ org domain ที่อนุญาตจาก Database (ถ้ามี) ─────────────────
export async function getAllowedEmailDomains() {
  try {
    const db = (await getFirebase()).db;
    const snap = await get(ref(db, "adminConfig/allowedEmailDomains"));
    if (snap.exists()) {
      const val = snap.val();
      if (Array.isArray(val) && val.length) return val;
    }
  } catch (e) {
    console.warn("getAllowedEmailDomains failed, using defaults:", e);
  }
  return ALLOWED_EMAIL_DOMAINS;
}

// ── เช็คว่า email อยู่ใน org domain ที่กำหนดหรือไม่ ────────────────────────
export async function isAllowedEmail(email) {
  if (!email) return false;
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return false;
  const domains = await getAllowedEmailDomains();
  return domains.some((d) => domain === d.toLowerCase());
}

// ── ตั้งสิทธิ์ super admin ลง admin project ────────────────────────────
export async function setSuperAdmin(uid) {
  if (!uid) return [];
  try {
    const { db } = await getFirebase();
    await set(ref(db, `adminConfig/superAdmins/${uid}`), true);
    return ["admin"];
  } catch (e) {
    console.warn("[setSuperAdmin] admin project failed:", e);
    return [];
  }
}

// ── ตั้งสิทธิ์ super admin ลง client project (เพื่อให้อ่าน users / email-allow ได้) ──
export async function setClientSuperAdmin(uid) {
  if (!uid) return [];
  try {
    const { db: clientDb } = await getClientFirebase();
    await set(ref(clientDb, `adminConfig/superAdmins/${uid}`), true);
    return ["admin"];
  } catch (e) {
    console.warn("[setClientSuperAdmin] client project failed:", e);
    return [];
  }
}

// ── Auth helpers ───────────────────────────────────────────────────────────
export function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  return signInWithPopup(_auth, provider);
}

export function logout() {
  return signOut(_auth);
}

export function onAuthChanged(cb) {
  return onAuthStateChanged(_auth, cb);
}

// ── Groq config ────────────────────────────────────────────────────────────
export function isGroqConfigured() {
  return Array.isArray(GROQ_API_KEYS) && GROQ_API_KEYS.length > 0 &&
    !GROQ_API_KEYS.some((k) => !k || k.startsWith("YOUR_"));
}

export function getGroqApiKeys() {
  return GROQ_API_KEYS.filter((k) => k && !k.startsWith("YOUR_"));
}

// ── EmailJS: แจ้งเตือนอีเมลเมื่อมี event ใหม่ ─────────────────────────────
export async function sendNewEventEmail({ title, imageUrl, toEmails = [] }) {
  if (!isEmailJsConfigured()) {
    console.warn("EmailJS ไม่ได้ตั้งค่า EMAILJS_SERVICE_ID / TEMPLATE_ID / PUBLIC_KEY ใน appConfig.js");
    return [];
  }
  const recipients = Array.isArray(toEmails) ? toEmails : [toEmails];
  const results = [];
  for (const email of recipients) {
    if (!email || !email.trim()) continue;
    const requestBody = {
      service_id: EMAILJS_SERVICE_ID,
      template_id: EMAILJS_TEMPLATE_ID,
      user_id: EMAILJS_PUBLIC_KEY,
      template_params: {
        to_email: email,
        event_title: title,
        event_image_url: imageUrl,
      },
    };
    console.log(`[EmailJS] Sending email to ${email}`, requestBody);
    try {
      const response = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      const text = await response.text().catch(() => "");
      if (!response.ok) results.push({ email, success: false, error: text || response.status });
      else results.push({ email, success: true });
    } catch (error) {
      console.error(`[EmailJS] Error ${email}:`, error);
      results.push({ email, success: false, error: error.message });
    }
  }
  return results;
}

export function isEmailJsConfigured() {
  return !!(EMAILJS_SERVICE_ID && EMAILJS_TEMPLATE_ID && EMAILJS_PUBLIC_KEY &&
    !EMAILJS_SERVICE_ID.startsWith("YOUR_"));
}

// ── Utilities ──────────────────────────────────────────────────────────────
export function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let _toastTimer = null;
export function showToast(message, type = "info") {
  const toast = document.getElementById("toast");
  if (!toast) {
    console.log(`[toast:${type}]`, message);
    return;
  }
  toast.textContent = message;
  toast.className = "toast toast--" + type + " show";
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

// ── Cloudinary upload / delete ────────────────────────────────────────────
export async function uploadImageToCloudinary(file, pathPrefix = "uploads") {
  if (!CLOUDINARY_CLOUD_NAME || CLOUDINARY_CLOUD_NAME.startsWith("YOUR_")) {
    throw new Error("Cloudinary ยังไม่ได้ตั้งค่า CLOUDINARY_CLOUD_NAME / CLOUDINARY_UPLOAD_PRESET ใน appConfig.js");
  }
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  formData.append("folder", pathPrefix);
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    { method: "POST", body: formData }
  );
  if (!res.ok) throw new Error("Cloudinary upload failed: " + res.status);
  const data = await res.json();
  return { url: data.secure_url, path: data.public_id };
}

export async function removeImageFromCloudinary(imagePath) {
  // unsigned preset ไม่สามารถลบไฟล์จริงบน Cloudinary จากฝั่ง client ได้
  // (ต้องใช้ backend ที่ถือ API secret) — ฟังก์ชันนี้จึงเป็น no-op บน client
  console.warn("removeImageFromCloudinary: unsigned upload ไม่รองรับการลบไฟล์จริงจาก client", imagePath);
  return false;
}

export async function uploadImageForUser(file, pathPrefix = "users") {
  if (!CLOUDINARY_USER_CLOUD_NAME || CLOUDINARY_USER_CLOUD_NAME.startsWith("YOUR_")) {
    throw new Error("Cloudinary ยังไม่ได้ตั้งค่า CLOUDINARY_USER_CLOUD_NAME / CLOUDINARY_USER_UPLOAD_PRESET ใน env.js");
  }
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CLOUDINARY_USER_UPLOAD_PRESET);
  formData.append("folder", pathPrefix);
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_USER_CLOUD_NAME}/image/upload`,
    { method: "POST", body: formData }
  );
  if (!res.ok) throw new Error("Cloudinary user upload failed: " + res.status);
  const data = await res.json();
  return { url: data.secure_url, path: data.public_id };
}

// ── Dropzone helper (drag & drop upload) ──────────────────────────────────
export function enableDropzone({ zone, input, preview, onFile }) {
  if (!zone || !input) return;
  const open = () => input.click();
  zone.addEventListener("click", open);
  input.addEventListener("change", () => {
    if (input.files && input.files[0]) {
      if (preview) {
        preview.src = URL.createObjectURL(input.files[0]);
        preview.hidden = false;
      }
      if (onFile) onFile(input.files[0]);
    }
  });
  ["dragover", "dragenter"].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      zone.classList.add("drag-over");
    })
  );
  ["dragleave", "drop"].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      zone.classList.remove("drag-over");
    })
  );
  zone.addEventListener("drop", (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      if (preview) {
        preview.src = URL.createObjectURL(file);
        preview.hidden = false;
      }
      if (onFile) onFile(file);
    }
  });
}