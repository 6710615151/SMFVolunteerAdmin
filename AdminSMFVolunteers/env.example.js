/**
 * env.example.js  —  TEMPLATE สำหรับ local development
 *
 * วิธีใช้:
 *   1. คัดลอกไฟล์นี้เป็น env.js  (cp env.example.js env.js)
 *   2. แทนที่ YOUR_... ด้วยค่าจริง
 *   3. ไม่ต้อง commit env.js (อยู่ใน .gitignore แล้ว)
 *
 * สำหรับ GitHub Actions: เพิ่ม secret ชื่อตามด้านล่างใน
 *   Repository → Settings → Secrets and variables → Actions
 */

// ── Firebase (Admin / Datacenter project) ────────────────────────────────────
export const FIREBASE_API_KEY             = "YOUR_FIREBASE_API_KEY";
export const FIREBASE_AUTH_DOMAIN         = "YOUR_PROJECT.firebaseapp.com";
export const FIREBASE_DATABASE_URL        = "https://YOUR_PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app";
export const FIREBASE_PROJECT_ID          = "YOUR_PROJECT";
export const FIREBASE_STORAGE_BUCKET      = "YOUR_PROJECT.firebasestorage.app";
export const FIREBASE_MESSAGING_SENDER_ID = "YOUR_SENDER_ID";
export const FIREBASE_APP_ID              = "YOUR_APP_ID";
export const FIREBASE_MEASUREMENT_ID      = "G-XXXXXXXXXX";

// ── Firebase (Client / Volunteer app project) ─────────────────────────────────
export const CLIENT_FIREBASE_API_KEY             = "YOUR_CLIENT_FIREBASE_API_KEY";
export const CLIENT_FIREBASE_AUTH_DOMAIN         = "YOUR_CLIENT_PROJECT.firebaseapp.com";
export const CLIENT_FIREBASE_PROJECT_ID          = "YOUR_CLIENT_PROJECT";
export const CLIENT_FIREBASE_STORAGE_BUCKET      = "YOUR_CLIENT_PROJECT.firebasestorage.app";
export const CLIENT_FIREBASE_MESSAGING_SENDER_ID = "YOUR_CLIENT_SENDER_ID";
export const CLIENT_FIREBASE_APP_ID              = "YOUR_CLIENT_APP_ID";
export const CLIENT_FIREBASE_MEASUREMENT_ID      = "G-XXXXXXXXXX";
export const CLIENT_FIREBASE_DATABASE_URL        = "https://YOUR_CLIENT_PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app";

// ── Cloudinary (Admin) ────────────────────────────────────────────────────────
export const CLOUDINARY_CLOUD_NAME    = "YOUR_CLOUD_NAME";
export const CLOUDINARY_UPLOAD_PRESET = "YOUR_UNSIGNED_UPLOAD_PRESET";

// ── Cloudinary (Users) ────────────────────────────────────────────────────────
export const CLOUDINARY_USER_CLOUD_NAME    = "YOUR_USER_CLOUD_NAME";
export const CLOUDINARY_USER_UPLOAD_PRESET = "YOUR_USER_UPLOAD_PRESET";

// ── EmailJS ───────────────────────────────────────────────────────────────────
export const EMAILJS_SERVICE_ID  = "YOUR_EMAILJS_SERVICE_ID";
export const EMAILJS_TEMPLATE_ID = "YOUR_EMAILJS_TEMPLATE_ID";
export const EMAILJS_PUBLIC_KEY  = "YOUR_EMAILJS_PUBLIC_KEY";
export const NOTIFICATION_EMAIL  = "YOUR_ADMIN_EMAIL@gmail.com";

// ── Groq AI ───────────────────────────────────────────────────────────────────
// เพิ่ม key สำรองได้ ระบบจะหมุนเวียนอัตโนมัติเมื่อ key ใดถึง rate limit
export const GROQ_API_KEYS = [
  "YOUR_GROQ_API_KEY_1",
  "YOUR_GROQ_API_KEY_2",
  "YOUR_GROQ_API_KEY_3",
];
