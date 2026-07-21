// ============================================================
// OTP Service — 100% client-side signup verification
//
// No backend / Cloud Function involved at all. A 6-digit code is
// generated right here in the browser, held in memory only, and
// emailed straight from the client using EmailJS's free tier
// (https://www.emailjs.com — 200 emails/month free). EmailJS relays
// the send request to whatever mail provider you connect, using a
// Public Key + Service ID + Template ID that are all safe to expose
// in client code by design (see firebase/firebase-config.js).
//
// TRADE-OFFS vs. the old Cloud Functions version — be upfront with
// yourself about these before shipping:
//   - The code is visible in the browser's Network tab (it's part of
//     the EmailJS request body), and it lives in an in-memory variable
//     here. That's fine for "prove you own this inbox" signup, but
//     don't reuse this pattern for anything higher-stakes (e.g. 2FA
//     on an existing account, payments).
//   - Rate limiting / max-attempts below are enforced in the browser
//     only. There's no server to stop someone from calling the
//     EmailJS API directly and ignoring our cooldown. Acceptable for
//     a small community app; not bank-grade abuse protection.
//   - The code resets on page reload (nothing persists it) — the user
//     just clicks "ส่งรหัส OTP" again, which matches how the UI
//     already behaves (registerEmail becomes read-only after sending).
// ============================================================
import emailjs from "https://cdn.jsdelivr.net/npm/@emailjs/browser@4.4.1/+esm";
import { emailjsConfig } from "../firebase/firebase-config.js";

emailjs.init({ publicKey: emailjsConfig.publicKey });

const OTP_TTL_MS = 10 * 60_000; // 10 minutes
const OTP_COOLDOWN_MS = 60_000; // 60s between (re)send requests
const OTP_MAX_ATTEMPTS = 5;

// Single in-memory slot — this app only ever has one signup OTP "in
// flight" at a time (the registerEmail field is locked once sent).
let state = null; // { email, code, requestedAt, expiresAt, attempts }

function generateOtp() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1_000_000).padStart(6, "0");
}

let sending = false;
/**
 * Generate a fresh OTP for `email` and send it via EmailJS.
 * Throws { code: "auth/otp-rate-limited" | "auth/otp-send-failed" }.
 */
export async function sendSignupOtp(email) {
  if (sending) {
    throw new Error("Already sending");
  }

  sending = true;

  try {

    const normalized = email.trim().toLowerCase();

    if (state && state.email === normalized && Date.now() - state.requestedAt < OTP_COOLDOWN_MS) {
      const err = new Error("Please wait before requesting another code");
      err.code = "auth/otp-rate-limited";
      throw err;
    }

    const code = generateOtp();
    const requestedAt = Date.now();

    try {
      await emailjs.send(
        emailjsConfig.serviceId,
        emailjsConfig.templateId,
        {
          email: normalized,
          passcode: code,
          time: "10 minutes",
        }
      );
    } catch (err) {
      const e = new Error("Failed to send OTP email");
      e.code = "auth/otp-send-failed";
      throw e;
    }

    state = { email: normalized, code, requestedAt, expiresAt: requestedAt + OTP_TTL_MS, attempts: 0 };
    return { sent: true, expiresInSeconds: OTP_TTL_MS / 1000 };
  } finally {
    sending = false;
  }
}

/**
 * Check `code` against the OTP most recently sent to `email`.
 * On success, the code is consumed (can't be reused). Throws one of
 * { code: "auth/otp-expired" | "auth/otp-too-many-attempts" | "auth/otp-invalid" }.
 */
export function verifySignupOtp(email, code) {
  const normalized = email.trim().toLowerCase();

  if (!state || state.email !== normalized) {
    const err = new Error("No OTP was requested for this email");
    err.code = "auth/otp-expired";
    throw err;
  }
  if (Date.now() > state.expiresAt) {
    state = null;
    const err = new Error("OTP expired");
    err.code = "auth/otp-expired";
    throw err;
  }
  if (state.attempts >= OTP_MAX_ATTEMPTS) {
    state = null;
    const err = new Error("Too many incorrect attempts");
    err.code = "auth/otp-too-many-attempts";
    throw err;
  }
  if (code !== state.code) {
    state.attempts += 1;
    const err = new Error("Incorrect OTP");
    err.code = "auth/otp-invalid";
    throw err;
  }

  state = null; // consumed — can't be replayed
  return true;
}
