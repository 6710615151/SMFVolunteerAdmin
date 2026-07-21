// ============================================================
// Firebase Configuration
// TODO: Replace all values below with your real Firebase project config
// (Firebase Console → Project Settings → General → Your apps → SDK config)
// ============================================================
export const firebaseConfigUsers = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "YOUR_PROJECT",
  storageBucket: "YOUR_PROJECT.firebasestorage.app",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
  measurementId: "G-XXXXXXXXXX"
};

export const firebaseConfigDataCenter  = {
  apiKey: "YOUR_DATACENTER_FIREBASE_API_KEY",
  authDomain: "YOUR_DATACENTER_PROJECT.firebaseapp.com",
  databaseURL: "https://YOUR_DATACENTER_PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "YOUR_DATACENTER_PROJECT",
  storageBucket: "YOUR_DATACENTER_PROJECT.firebasestorage.app",
  messagingSenderId: "YOUR_DATACENTER_SENDER_ID",
  appId: "YOUR_DATACENTER_APP_ID",
  measurementId: "G-YYYYYYYYYY"
};



// TODO: Supabase config (kept as a secondary fallback in services/storage-service.js)
export const supabaseConfig = {
  url: "YOUR_SUPABASE_URL",
  anonKey: "YOUR_SUPABASE_ANON_KEY",
};

// ============================================================
// Cloudinary Configuration
// Used by services/storage-service.js to upload the mission-completion
// (verification) photo. This is the PRIMARY upload target.
//
// How to get these values (free tier is plenty for this use case):
//   1. Sign up at https://cloudinary.com and open the Dashboard —
//      copy your "Cloud name" into `cloudName` below.
//   2. Settings → Upload → Upload presets → Add upload preset.
//      Set "Signing Mode" to "Unsigned" (required, since this runs
//      straight from the browser with no backend). Copy its name into
//      `uploadPreset` below.
//   3. (Optional) Set a "Folder" on the preset, e.g. `mission-photos`,
//      to keep uploads organized in your Cloudinary media library.
// Until both values are filled in, uploads automatically fall back to
// Supabase Storage (if configured) and finally to a compressed inline
// data: URL, so the mission flow always has something to finish with.
// ============================================================
export const cloudinaryConfig = {
  cloudName: "YOUR_CLOUD_NAME",
  uploadPreset: "YOUR_UNSIGNED_UPLOAD_PRESET",
};

// ============================================================
// EmailJS Configuration
// Used by services/otp-service.js to send the signup OTP code
// straight from the browser — NO backend/Cloud Function involved.
//
// How to get these values (free tier: 200 emails/month):
//   1. Sign up at https://www.emailjs.com
//   2. Email Services → Add New Service (e.g. connect a Gmail account
//      you own) → copy the "Service ID" it gives you.
//   3. Email Templates → Create New Template. Use these variable names
//      in the template body so otp-service.js can fill them in:
//        {{to_email}}   → recipient address (set this as the "To Email"
//                         field on the template too, not just the body)
//        {{otp_code}}   → the 6-digit code
//      Copy the "Template ID".
//   4. Account → General → copy your "Public Key".
// All three values below are safe to ship in client-side code — that's
// how EmailJS is designed to work (the Public Key scopes what a browser
// is allowed to trigger, it's not a secret API key).
// ============================================================
export const emailjsConfig = {
  publicKey: "YOUR_EMAILJS_PUBLIC_KEY",
  serviceId: "YOUR_EMAILJS_SERVICE_ID",
  templateId: "YOUR_EMAILJS_TEMPLATE_ID",
};
