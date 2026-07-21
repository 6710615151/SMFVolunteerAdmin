// ============================================================
// Auth Service
// All Firebase Authentication logic lives here so pages never
// touch the Firebase SDK directly (SOLID: single responsibility).
//
// Two ways in:
//   1. Email + Password — sign up is gated by a 6-digit OTP that we
//      generate and email OURSELVES, entirely client-side, via
//      EmailJS (see services/otp-service.js). No backend involved.
//   2. Google popup — Google already verifies the email address,
//      so no extra verification step is needed there.
//
// IMPORTANT — this app no longer uses Firebase's built-in
// sendEmailVerification()/oobCode email-link flow for signup at all.
// The OTP *is* the verification: an account is only ever created
// (via confirmSignupOtp below) after the right code has been typed
// back in, which already proves the person owns that inbox. Because
// the Firebase Auth client SDK has no way to flip a user's
// `emailVerified` flag to true itself (that always requires either
// clicking a real verification link, or an Admin SDK on a backend —
// which is exactly what we're avoiding here), we simply don't check
// that flag on sign-in either. It would just be redundant with the
// OTP check that already happened at signup.
// ============================================================
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth, googleProvider } from "../firebase/firebase-init.js";
import { sendSignupOtp, verifySignupOtp } from "./otp-service.js";
import { languageService } from "../i18n/languageService.js";

const t = languageService.t.bind(languageService);

/** Sign in with Google popup. Returns the Firebase User. */
export async function loginWithGoogle() {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

/** Sign in with email + password. Returns the Firebase User. */
export async function loginWithEmail(email, password) {
  const result = await signInWithEmailAndPassword(auth, email, password);
  return result.user;
}

/**
 * Send a password reset email using Firebase Auth's built-in,
 * backend-free sender. Note: this comes from Firebase's shared
 * @<project>.firebaseapp.com address (not your own domain), which is
 * the one thing you lose by going 100% backend-free — if that starts
 * landing in spam, the fix requires a server again (Admin SDK + your
 * own verified sending domain).
 * Deliberately swallows "user not found" so the response never
 * reveals whether an account exists for this email.
 */
export async function resetPassword(email) {
  try {
    await sendPasswordResetEmail(auth, email, {
      url: `${window.location.origin}/login.html`,
      handleCodeInApp: false,
    });
  } catch (err) {
    if (err?.code === "auth/user-not-found") return;
    const e = new Error("Failed to send password reset email");
    e.code = "auth/reset-email-failed";
    throw e;
  }
}

/**
 * Request a signup OTP for a brand-new account (email + phone, no
 * account exists yet). The 6-digit code is generated and emailed
 * entirely client-side via EmailJS (services/otp-service.js) —
 * nothing is created in Firebase Auth until it's confirmed with
 * {@link confirmSignupOtp}.
 */
export async function requestSignupOtp(email) {
  try {
    return await sendSignupOtp(email);
  } catch (err) {
    throw err; // already carries a usable .code from otp-service.js
  }
}

/**
 * Confirm the signup OTP. On success this creates the Firebase Auth
 * account directly with the client SDK (createUserWithEmailAndPassword
 * signs the user in immediately, so the password never needs to be
 * sent twice). The phone number is stashed in sessionStorage so
 * complete-profile.html can pick it up when it saves the profile —
 * there's no backend here to write it into the database on the
 * account's behalf.
 * Returns the signed-in Firebase User.
 */
export async function confirmSignupOtp({ email, code, password, phone }) {
  const normalized = email.trim().toLowerCase();

  // Throws { code: "auth/otp-expired" | "auth/otp-too-many-attempts" | "auth/otp-invalid" }
  verifySignupOtp(normalized, code);

  let result;
  try {
    result = await createUserWithEmailAndPassword(auth, normalized, password);
  } catch (err) {
    throw callableError(err, "auth/otp-confirm-failed");
  }

  if (phone) {
    try {
      sessionStorage.setItem("signupPhone", phone);
    } catch {
      // sessionStorage unavailable (private mode etc.) — non-fatal,
      // the user can just fill in their phone later from Profile.
    }
  }

  return result.user;
}

/** Normalizes a thrown Firebase error into an { code } error our UI's message map understands. */
function callableError(err, fallbackCode) {
  const e = new Error(err?.message || "Request failed");
  e.code = err?.code || fallbackCode;
  return e;
}

/** Sign the current user out. */
export async function logout() {
  await signOut(auth);
}

/**
 * Subscribe to auth state changes.
 * @param {(user: import("firebase/auth").User | null) => void} callback
 * @returns {() => void} unsubscribe function — ALWAYS call this on page teardown
 */
export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

/** Human-readable error messages for common Firebase Auth error codes. */
export function getAuthErrorMessage(error) {
  const map = {
    "auth/invalid-email":           t("authErrors.invalidEmail"),
    "auth/user-not-found":          t("authErrors.userNotFound"),
    "auth/wrong-password":          t("authErrors.wrongPassword"),
    "auth/invalid-credential":      t("authErrors.invalidCredential"),
    "auth/email-already-in-use":    t("authErrors.emailAlreadyInUse"),
    "auth/weak-password":           t("authErrors.weakPassword"),
    "auth/popup-closed-by-user":    t("authErrors.popupClosedByUser"),
    "auth/cancelled-popup-request": t("authErrors.cancelledPopupRequest"),
    "auth/popup-blocked":           t("authErrors.popupBlocked"),
    "auth/too-many-requests":       t("authErrors.tooManyRequests"),
    "auth/reset-email-failed":      t("authErrors.resetEmailFailed"),
    "auth/email-in-use":            t("authErrors.emailAlreadyInUse"),
    "auth/otp-rate-limited":        t("authErrors.otpRateLimited"),
    "auth/otp-send-failed":         t("authErrors.otpSendFailed"),
    "auth/otp-expired":             t("authErrors.otpExpired"),
    "auth/otp-invalid":             t("authErrors.otpInvalid"),
    "auth/otp-too-many-attempts":   t("authErrors.otpTooManyAttempts"),
    "auth/otp-required":            t("authErrors.otpRequired"),
    "auth/invalid-phone":           t("authErrors.invalidPhone"),
    "auth/passwords-not-match":     t("authErrors.passwordsNotMatch"),
    "auth/otp-request-failed":      t("authErrors.otpRequestFailed"),
    "auth/otp-confirm-failed":      t("authErrors.otpConfirmFailed"),
  };

  return map[error?.code] || t("authErrors.generic");
}
