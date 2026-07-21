// ============================================================
// Group Service
// Realtime Database reads/writes for group participation, kept in the
// Users project database (separate from the Data Center's read-mostly
// `groups`/`roles` definitions — see data-center-service.js).
//
// Schema:
//   group-participants/{groupId}/{uid}: { roleId, joinedAt }
//     - readable by any signed-in user (needed to compute how many
//       slots are left per role, and to show who's joined already)
//     - writable only by the uid it belongs to
//
//   users/{uid}/roleTraining/{groupId}/{roleId}: { completedAt, roleUpdatedAt }
//     - set once a volunteer finishes that role's tutorials + quiz
//       *for that specific group*. Training is scoped per group (not
//       globally per role) on purpose: every role — including
//       "normal", the mandatory role every volunteer starts as —
//       gets re-taught the moment you enter a *different* group, and
//       roleUpdatedAt is compared against the role's current
//       `updatedAt` so that even within the same group, an edit the
//       foundation makes to a role's content forces a redo too.
//
//   users/{uid}/joinedGroups/{groupId}:
//     { roleId, joinedAt, todoProgress, missionComplete, missionCompletedAt,
//       photoUrl, flowProgress }
//     - a per-user mirror of group-participants, so we can cheaply look
//       up "groups I've joined" (for filtering the group list) and
//       track todo-checklist + mission-photo progress for a group
//       without having to read every group's participant list.
//     - `flowProgress` remembers exactly where inside the mission flow
//       (tutorials -> quiz -> todo -> upload) the volunteer left off,
//       so leaving mid-flow (e.g. tapping "back to group") and coming
//       back later resumes at the same step instead of restarting.
// ============================================================
import { ref, get, set, update, remove, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "../firebase/firebase-init.js";

/**
 * Whether this user has completed a given role's training *for this
 * group*, on the *current* version of that role's content. If the role
 * was edited since they last trained (roleUpdatedAt mismatch), or they
 * never trained for this group before, this returns false so the
 * mission flow re-runs the tutorials + quiz.
 */
export async function hasCompletedRoleTraining(uid, groupId, roleId, roleUpdatedAt = 0) {
  const snap = await get(ref(db, `users/${uid}/roleTraining/${groupId}/${roleId}`));
  if (!snap.exists()) return false;
  const val = snap.val();
  if (val === true) return true; // legacy boolean shape, treat as "done, unknown version"
  return !!val?.completedAt && (val.roleUpdatedAt || 0) >= (roleUpdatedAt || 0);
}

/** Mark a role's tutorials + quiz training as complete for this user, in this group. */
export async function completeRoleTraining(uid, groupId, roleId, roleUpdatedAt = 0) {
  await set(ref(db, `users/${uid}/roleTraining/${groupId}/${roleId}`), {
    completedAt: Date.now(),
    roleUpdatedAt: roleUpdatedAt || 0,
  });
}

/**
 * Batch-fetch minimal public profile info (name, username, avatarUrl)
 * for a list of uids — used to show who's already joined each role.
 * @param {string[]} uids
 * @returns {Promise<Record<string, {name?:string, username?:string, avatarUrl?:string}|null>>}
 */
export async function getPublicProfiles(uids) {
  const unique = [...new Set(uids)];
  const entries = await Promise.all(
    unique.map(async (uid) => {
      const snap = await get(ref(db, `users/${uid}`));
      if (!snap.exists()) return [uid, null];
      const v = snap.val();
      return [uid, { name: v.name, username: v.username, avatarUrl: v.avatarUrl }];
    })
  );
  return Object.fromEntries(entries);
}

/**
 * Mark this user's mission (locked to-do checklist + completion photo)
 * as finished for one group. Optionally stores a score (points earned
 * from the quiz).
 */
export async function completeGroupMission(uid, groupId, { photoUrl, score } = {}) {
  await update(ref(db, `users/${uid}/joinedGroups/${groupId}`), {
    missionComplete: true,
    missionCompletedAt: Date.now(),
    ...(photoUrl ? { photoUrl } : {}),
    ...(typeof score === "number" ? { score } : {}),
  });
  await clearFlowProgress(uid, groupId);
}

/**
 * Subscribe to this user's joined groups (id -> { roleId, joinedAt, todoProgress }).
 * @param {string} uid
 * @param {(joined: Record<string, any>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenMyJoinedGroups(uid, callback) {
  const r = ref(db, `users/${uid}/joinedGroups`);
  return onValue(r, (snap) => callback(snap.exists() ? snap.val() : {}));
}

/**
 * Subscribe to every participant of one group (uid -> { roleId, joinedAt }),
 * used to compute remaining slots per role in real time.
 * @param {string} groupId
 * @param {(participants: Record<string, any>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenGroupParticipants(groupId, callback) {
  const r = ref(db, `group-participants/${groupId}`);
  return onValue(r, (snap) => callback(snap.exists() ? snap.val() : {}));
}

/** Read every participant of one group once (uid -> { roleId, joinedAt }). */
export async function getGroupParticipants(groupId) {
  const snap = await get(ref(db, `group-participants/${groupId}`));
  return snap.exists() ? snap.val() : {};
}

/**
 * Thrown by joinGroupRole when the chosen role's last slot was taken by
 * someone else between rendering the picker and confirming the join.
 */
export class RoleFullError extends Error {
  constructor(roleId) {
    super(`Role "${roleId}" is full`);
    this.name = "RoleFullError";
    this.roleId = roleId;
  }
}

/**
 * Join (or switch into) a role within a group. Writes both
 * `group-participants/{groupId}/{uid}` and the user's own
 * `joinedGroups/{groupId}` mirror in a single atomic multi-path update.
 *
 * Because capacity can't be enforced by the database rules, we re-read
 * the live participant list immediately before writing and reject with
 * a RoleFullError if the role filled up since the picker was rendered
 * (closing the race where two volunteers grab the same last slot).
 * Pass `capacity == null` for unlimited roles to skip the check.
 *
 * @param {string} uid
 * @param {string} groupId
 * @param {string} roleId
 * @param {number|null} [capacity] - max slots for this role (null = unlimited)
 */
export async function joinGroupRole(uid, groupId, roleId, capacity = null) {
  const now = Date.now();

  const [existingSnap, participants] = await Promise.all([
    get(ref(db, `users/${uid}/joinedGroups/${groupId}`)),
    capacity == null ? Promise.resolve(null) : getGroupParticipants(groupId),
  ]);

  if (capacity != null && participants) {
    // Count everyone currently in this role, excluding ourselves (so
    // re-selecting a role we already hold never trips the check).
    const takenByOthers = Object.entries(participants).filter(
      ([puid, p]) => p?.roleId === roleId && puid !== uid
    ).length;
    if (takenByOthers >= capacity) throw new RoleFullError(roleId);
  }

  const previousTodoProgress = existingSnap.exists() ? existingSnap.val().todoProgress || null : null;

  const updates = {
    [`group-participants/${groupId}/${uid}`]: { roleId, joinedAt: now },
    [`users/${uid}/joinedGroups/${groupId}`]: {
      roleId,
      joinedAt: now,
      ...(previousTodoProgress ? { todoProgress: previousTodoProgress } : {}),
    },
  };
  await update(ref(db), updates);
}

/** Leave a group entirely (frees up the role slot). */
export async function leaveGroup(uid, groupId) {
  await remove(ref(db, `group-participants/${groupId}/${uid}`));
  await remove(ref(db, `users/${uid}/joinedGroups/${groupId}`));
}

/** Toggle a single todo item's completed state for this user within a group. */
export async function setTodoProgress(uid, groupId, todoIndex, done) {
  await update(ref(db, `users/${uid}/joinedGroups/${groupId}/todoProgress`), { [todoIndex]: !!done });
}

/**
 * Persist exactly where inside the mission flow the volunteer left off,
 * so backing out (e.g. "Back to group") and re-entering resumes at the
 * same step instead of starting over. Shape is intentionally loose —
 * whatever mission-flow.js needs for the given stage.
 * @param {string} uid
 * @param {string} groupId
 * @param {{stage: "tutorial"|"quiz"|"todo"|"upload", index?: number, score?: {correct:number, total:number}} | null} progress
 */
export async function setFlowProgress(uid, groupId, progress) {
  await update(ref(db, `users/${uid}/joinedGroups/${groupId}`), { flowProgress: progress || null });
}

/** Clear any saved in-progress flow state for a group (called once the mission is finished). */
export async function clearFlowProgress(uid, groupId) {
  await remove(ref(db, `users/${uid}/joinedGroups/${groupId}/flowProgress`));
}
