// ============================================================
// Profile Service
// Realtime Database reads/writes for user profiles + the newsletter
// opt-in list, kept separate from auth-service (SOLID: single
// responsibility — auth vs. app data).
//
// Schema — users/{uid}:
//   { username, name, email, facebook, instagram,
//     newsletterOptIn, profileComplete, createdAt, updatedAt, language }
//
// Schema — email-allow/{uid}  (only written when newsletterOptIn === true):
//   { email, optInAt }
// This is the list the foundation exports when it actually sends a
// newsletter/announcement — see database.rules.json for access rules.
// ============================================================
import { ref, get, set, remove, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "../firebase/firebase-init.js";

/**
 * Check whether a username is already reserved by another user.
 * @param {string} username
 * @param {string} [exceptUid] - the current user's uid, so re-saving
 *   their own existing username doesn't count as "taken".
 * @returns {Promise<boolean>}
 */
export async function isUsernameTaken(username, exceptUid) {
  const snap = await get(ref(db, `usernames/${username.toLowerCase()}`));
  if (!snap.exists()) return false;
  return snap.val() !== exceptUid;
}

/** Reserve a username -> uid mapping. Fails (throws) if taken by someone else. */
export async function reserveUsername(username, uid) {
  const key = username.toLowerCase();
  const snap = await get(ref(db, `usernames/${key}`));
  if (snap.exists() && snap.val() !== uid) {
    throw new Error("username-taken");
  }
  await set(ref(db, `usernames/${key}`), uid);
}

/** Fetch the current user's profile, or null if they haven't completed it yet. */
export async function getProfile(uid) {
  const snap = await get(ref(db, `users/${uid}`));
  return snap.exists() ? snap.val() : null;
}

/**
 * Create or update the current user's profile (the "Complete Profile" /
 * create-account step). Also mirrors the email into `email-allow/{uid}`
 * when the user opts in to newsletter emails, and removes it if they
 * later opt out.
 */
export async function saveProfile(uid, { username, name, email, facebook, instagram, phone, avatarUrl, newsletterOptIn }) {
  const now = Date.now();
  const existing = await getProfile(uid);

  // Falls back to the phone number captured during OTP signup. There's no
  // backend to write it into the database on the account's behalf anymore
  // (see auth-service.js confirmSignupOtp), so it's handed off via
  // sessionStorage instead and picked up here the first time the profile
  // is actually saved.
  let signupPhone = null;
  try {
    signupPhone = sessionStorage.getItem("signupPhone");
  } catch {
    // sessionStorage unavailable — fine, just means no fallback phone.
  }

  const normalizedUsername = username.trim().toLowerCase();
  const profile = {
    // Spread the existing record first so app data that lives under
    // users/{uid} but ISN'T part of the profile form — isAdmin,
    // roleTraining, joinedGroups, language, etc. — survives an edit.
    // Previously only a few fields were hand-carried, so editing a
    // profile after joining a group silently wiped mission progress.
    ...(existing || {}),
    username: username.trim(),
    name: name.trim(),
    email,
    facebook: facebook?.trim() || null,
    instagram: instagram?.trim() || null,
    // Avatar is just a link to an image hosted elsewhere (Google/Facebook/etc).
    // We never upload or store the image ourselves — only the URL string.
    avatarUrl: avatarUrl?.trim() || null,
    phone: phone?.trim() || existing?.phone || signupPhone || null,
    language: existing?.language || null,
    newsletterOptIn: !!newsletterOptIn,
    profileComplete: true,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await set(ref(db, `users/${uid}`), profile);
  try {
    sessionStorage.removeItem("signupPhone");
  } catch {
    // no-op
  }

  // Keep the usernames/{username} index in sync when the username changes.
  const prevUsername = existing?.username ? existing.username.toLowerCase() : null;
  if (prevUsername && prevUsername !== normalizedUsername) {
    await remove(ref(db, `usernames/${prevUsername}`));
  }

  if (newsletterOptIn) {
    await set(ref(db, `email-allow/${uid}`), { email, optInAt: now });
  } else {
    // Safe no-op if it never existed (e.g. user unchecked before ever opting in).
    await remove(ref(db, `email-allow/${uid}`));
  }

  return profile;
}

/** Partial update (e.g. editing profile later from the Profile tab). */
export async function updateProfile(uid, patch) {
  await update(ref(db, `users/${uid}`), { ...patch, updatedAt: Date.now() });
}
