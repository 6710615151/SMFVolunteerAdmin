// ============================================================
// Groups Page (bottom-nav tab: "GROUPS")
// Flow:
//   1. Group list — ongoing groups always first, then upcoming, then
//      completed groups the volunteer already joined. Sorted
//      newest-first within each of those buckets.
//   2. Opening ANY group routes through the mandatory "normal" role
//      tutorials + quiz. This check is version-aware and scoped per
//      group: a volunteer who already trained for THIS group on the
//      current content skips straight through; anyone entering a
//      *different* group, or whose role content has since been
//      updated by the foundation, redoes it.
//   3. Group detail: pick a role. Each role shows its description and
//      who's already joined (name + avatar), live for every volunteer.
//      The mandatory "normal" role is never shown as a pickable card
//      here (it's handled automatically in step 2) and doesn't count
//      toward any other role's capacity.
//   4. Role hub: if the group is "ongoing", a locked to-do checklist +
//      completion-photo mission is available; otherwise only the
//      tutorials/quiz can be reviewed and the volunteer waits for the
//      group to start. If the group ends without the mission being
//      finished, the hub shows it as unsuccessful. A status panel in
//      the mission flow always shows which role you're in and how far
//      along you are, and leaving mid-flow (e.g. "Back to group")
//      preserves progress so returning resumes at the same step.
// Data sources:
//   - Data Center Firebase (`groups`, `roles`) — read-only definitions.
//   - Users Firebase (`group-participants`, `users/{uid}`) — who's
//     doing what, each volunteer's role training + mission progress.
// ============================================================
import { onAuthChange } from "../services/auth-service.js";
import { listenGroups, listenRoles, getRole } from "../services/data-center-service.js";
import {
  hasCompletedRoleTraining,
  listenMyJoinedGroups,
  listenGroupParticipants,
  joinGroupRole,
  getPublicProfiles,
  RoleFullError,
} from "../services/group-service.js";
import { runMissionFlow, forceUnlockNavigation } from "./mission-flow.js";
import { languageService } from "../i18n/languageService.js";
import { registerPageCleanup } from "../js/app.js";

const t = languageService.t.bind(languageService);

function statusLabel(status) {
  const key = `groups.status.${status || "upcoming"}`;
  const translated = t(key);
  return translated === key ? status || "Upcoming" : translated;
}

export function render(container) {
  const state = {
    uid: null,
    groups: [],
    joined: {},
    rolesMap: {},
    gotGroups: false,
    gotJoined: false,
    gotRoles: false,
    listeners: [],
    missionActive: false,
  };

  container.innerHTML = loadingMarkup(t("groups.loadingGroups"));

  // Register teardown with the app shell — called before the next tab renders.
  const teardown = () => {
    state.listeners.forEach((sub) => sub.unsub?.());
    state.listeners.length = 0;
    // The role picker's live participant listener lives outside
    // state.listeners (it's transient, per-screen) — clear it too so
    // switching tabs while on the picker doesn't leak a subscription.
    if (state._participantsUnsub) {
      state._participantsUnsub();
      state._participantsUnsub = null;
    }
    // If we're leaving mid-mission (tab switch), the mission flow never
    // got to finish()/exit() — release its navigation lock so the
    // navbar comes back and its popstate/beforeunload handlers detach.
    if (state.missionActive) forceUnlockNavigation();
    languageService.removeListener(onLangChange);
    unsubAuth();
  };
  registerPageCleanup(teardown);

  // Re-subscribe entity data with new language on lang change.
  // Guard: if missionActive, the mission flow owns the container.
  const onLangChange = (newLang) => {
    if (state.missionActive) return;
    state.listeners.forEach((sub) => sub.setLang?.(newLang));
  };
  languageService.addListener(onLangChange);

  const unsubAuth = onAuthChange((user) => {
    if (!user) return;
    unsubAuth();
    state.uid = user.uid;

    const lang = languageService.getCurrentLanguage();

    const subGroups = listenGroups(lang, (groups) => {
      state.groups = groups;
      state.gotGroups = true;
      if (state.missionActive) return;
      if (listShown) showListScreen(container, state);
      else maybeShowList();
    });
    const unsubJoined = listenMyJoinedGroups(state.uid, (joined) => {
      state.joined = joined || {};
      state.gotJoined = true;
      if (state.missionActive) return;
      if (listShown) showListScreen(container, state);
      else maybeShowList();
    });
    const subRoles = listenRoles(lang, (roles) => {
      state.rolesMap = roles || {};
      state.gotRoles = true;
      if (state.missionActive) return;
      if (listShown) showListScreen(container, state);
      else maybeShowList();
    });

    state.listeners.push(
      subGroups,
      { unsub: unsubJoined, setLang: () => {} },
      subRoles
    );
  });

  let listShown = false;
  function maybeShowList() {
    if (!state.gotGroups || !state.gotJoined || !state.gotRoles || listShown) return;
    listShown = true;
    showListScreen(container, state);
  }
}

// ------------------------------------------------------------
// Screen 1: Group list
// ------------------------------------------------------------
function showListScreen(container, state) {
  const visible = state.groups.filter((g) => {
    const status = g.status || "upcoming";
    if (status === "completed") return !!state.joined[g.id];
    return status === "upcoming" || status === "ongoing";
  });

  container.innerHTML = `
    <div class="screen groups-screen">
      <h2>${t("groups.title")}</h2>
      <p class="groups-subtitle">${t("groups.subtitle")}</p>
      <div id="groupsList" class="groups-list"></div>
    </div>
  `;

  const listEl = container.querySelector("#groupsList");

  if (visible.length === 0) {
    listEl.innerHTML = `
      <div class="glass-card placeholder-block">
        <h3>${t("groups.emptyTitle")}</h3>
        <p>${t("groups.emptySubtitle")}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = visible
    .map((g) => {
      const status = g.status || "upcoming";
      const mine = state.joined[g.id];
      const visibility = g.visibility || "public";
      return `
      <article class="group-card glass-card" data-group-id="${g.id}">
        ${g.imageUrl ? `<div class="group-card__media"><img src="${g.imageUrl}" alt="" loading="lazy" /></div>` : ""}
        <div class="group-card__body">
          <div class="group-card__top">
            <span class="group-card__status group-card__status--${status}">${statusLabel(status)}</span>
            <span class="group-card__visibility">
              <i class="fi ${visibility === "private" ? "fi-sr-lock" : "fi-sr-unlock"}"></i>
              ${visibility === "private" ? t("groups.private") : t("groups.public")}
            </span>
            ${mine ? `<span class="group-card__joined"><i class="fi fi-sr-check"></i> ${t("groups.joined")}</span>` : ""}
          </div>
          <h3 class="group-card__title">${escapeHtml(g.name || t("groups.untitledGroup"))}</h3>
          <div class="group-card__meta">
            ${g.meetingDate ? `<span><i class="fi fi-sr-calendar"></i> ${escapeHtml(g.meetingDate)}${g.meetingTime ? " · " + escapeHtml(g.meetingTime) : ""}</span>` : ""}
            ${g.meetingPlace ? `<span><i class="fi fi-sr-marker"></i> ${escapeHtml(g.meetingPlace)}</span>` : ""}
          </div>
        </div>
      </article>
    `;
    })
    .join("");

  listEl.querySelectorAll(".group-card").forEach((card) => {
    const id = card.dataset.groupId;
    card.addEventListener("click", () => {
      const group = state.groups.find((g) => g.id === id);
      if (group) openGroup(container, state, group);
    });
  });
}

// ------------------------------------------------------------
// Routing into a group: mandatory "normal" role training first
// (version-aware, scoped to this group — see hasCompletedRoleTraining),
// then either the role hub (already joined) or the role-picker.
// ------------------------------------------------------------
function showPasswordPrompt(container, state, group) {
  container.innerHTML = `
    <div class="screen groups-screen">
      <button class="group-back" id="backBtn" type="button">‹ ${t("groups.backToList")}</button>
      <h2>${t("groups.enterPassword")}</h2>
      <p class="groups-subtitle">${t("groups.enterPasswordSubtitle")}</p>
      <div class="glass-card" style="padding: 24px; margin-top: 20px;">
        <input type="text" id="passwordInput" maxlength="4" pattern="[0-9]*" inputmode="numeric" placeholder="${t("groups.passwordPlaceholder")}" style="width:100%; padding:12px; font-size:18px; text-align:center; border-radius: 12px; border: 1px solid #ddd;" />
        <p class="password-error" id="passwordError" style="color: var(--color-danger); margin-top: 12px; display: none;">${t("groups.incorrectPassword")}</p>
        <button class="btn-primary" id="submitPasswordBtn" type="button" style="margin-top: 16px;">${t("common.submit")}</button>
      </div>
    </div>
  `;

  container.querySelector("#backBtn").addEventListener("click", () => showListScreen(container, state));
  const passwordInput = container.querySelector("#passwordInput");
  const submitBtn = container.querySelector("#submitPasswordBtn");
  const errorEl = container.querySelector("#passwordError");

  const checkPassword = () => {
    const enteredPassword = passwordInput.value;
    if (enteredPassword === group.password) {
      openGroupAfterPassword(container, state, group);
    } else {
      errorEl.style.display = "block";
    }
  };

  submitBtn.addEventListener("click", checkPassword);
  passwordInput.addEventListener("keyup", (e) => {
    if (e.key === "Enter") checkPassword();
  });
}

async function openGroupAfterPassword(container, state, group) {
  const normalRoleId = findRoleIdByName(state.rolesMap, "general volunteer");

  // Fast path: the role is already in memory (loaded by listenRoles), so
  // we can show the tutorial immediately instead of waiting on a fetch.
  // We still need to know whether training was already completed — but we
  // do that *inside* the mission flow (it checks skipTraining itself) so
  // the UI never blocks on hasCompletedRoleTraining before painting.
  if (normalRoleId && state.rolesMap[normalRoleId]) {
    startNormalTraining(container, state, group, state.rolesMap[normalRoleId]);
    return;
  }

  container.innerHTML = loadingMarkup(t("groups.loadingGroup"));

  if (normalRoleId) {
    // Prefer the role already loaded by listenRoles (no extra fetch).
    // Only hit the (now cached) getRole if it isn't in the map yet.
    const normalRole =
      state.rolesMap[normalRoleId] ||
      (await getRole(languageService.getCurrentLanguage(), normalRoleId));
    if (normalRole) {
      const done = await hasCompletedRoleTraining(state.uid, group.id, normalRoleId, normalRole.updatedAt || 0);
      if (!done) {
        startNormalTraining(container, state, group, normalRole);
        return;
      }
    }
  }

  afterNormalTraining(container, state, group);
}

/**
 * Launch the mandatory "general volunteer" training without blocking on
 * the training-completed check first — the mission flow evaluates
 * skipTraining internally, so the onboarding/tutorial paints instantly.
 */
function startNormalTraining(container, state, group, normalRole) {
  state.missionActive = true;
  runMissionFlow(
    container,
    {
      uid: state.uid,
      role: normalRole,
      group,
      withMission: false,
      onExit: () => {
        state.missionActive = false;
        showListScreen(container, state);
      },
    },
    () => {
      state.missionActive = false;
      afterNormalTraining(container, state, group);
    }
  );
}

async function openGroup(container, state, group) {
  if (group.visibility === "private" && !state.joined[group.id]) {
    showPasswordPrompt(container, state, group);
    return;
  }
  
  openGroupAfterPassword(container, state, group);
}

function afterNormalTraining(container, state, group) {
  const joinedInfo = state.joined[group.id];
  if (joinedInfo) {
    showRoleHub(container, state, group, joinedInfo);
  } else {
    showRoleScreen(container, state, group);
  }
}

// ------------------------------------------------------------
// Screen 2: Role picker — live who's-joined per role. "normal" shows
// up here like any other role (name, description, pick button) — the
// only difference is it's always unlimited capacity and doesn't list
// individual joiners, since virtually everyone ends up in it.
// ------------------------------------------------------------
function showRoleScreen(container, state, group) {
  state._selectingRole = false; // fresh picker — allow selecting again
  // Tear down any participant listener from a previous picker visit
  // before opening a new one, so they never stack up.
  if (state._participantsUnsub) {
    state._participantsUnsub();
    state._participantsUnsub = null;
  }
  container.innerHTML = `
    <div class="screen groups-screen">
      <button class="group-back" id="backBtn" type="button">‹ ${t("groups.backToGroup")}</button>
      <h2>${escapeHtml(group.name || t("groups.defaultGroupName"))}</h2>
      <div class="group-detail-meta">
        <span class="group-card__status group-card__status--${group.status || "upcoming"}">${statusLabel(group.status)}</span>
        ${group.meetingDate ? `<span>${escapeHtml(group.meetingDate)}${group.meetingTime ? " · " + escapeHtml(group.meetingTime) : ""}</span>` : ""}
        ${group.meetingPlace ? `<span><i class="fi fi-sr-marker"></i> ${escapeHtml(group.meetingPlace)}</span>` : ""}
      </div>
      <h3 class="group-roles-heading">${t("groups.chooseRole")}</h3>
      <div id="rolesList" class="group-roles-list">${loadingMarkup(t("groups.loadingRoles"))}</div>
    </div>
  `;

  const normalRoleId = findRoleIdByName(state.rolesMap, "general volunteer");
  const rolesList = container.querySelector("#rolesList");
  const requiredRoles = group.requiredRoles || {};
  const roleIds = Object.keys(requiredRoles);

  if (roleIds.length === 0) {
    rolesList.innerHTML = `<div class="glass-card placeholder-block"><p>${t("groups.noRoles")}</p></div>`;
  }

  const unsub = listenGroupParticipants(group.id, async (participants) => {
    const byRole = {};
    Object.entries(participants || {}).forEach(([uid, p]) => {
      if (!p || !p.roleId) return; // skip malformed participant records
      (byRole[p.roleId] ||= []).push(uid);
    });

    const allUids = Object.values(byRole).flat();
    const profiles = allUids.length ? await getPublicProfiles(allUids) : {};

    rolesList.innerHTML = roleIds
      .map((roleId) => {
        const requiredRole = requiredRoles[roleId];
        const roleName = state.rolesMap[roleId]?.name || requiredRole.name || roleId;
        const roleDescription = state.rolesMap[roleId]?.description || requiredRole.description || "";
        const takenUids = byRole[roleId] || [];
        const isNormal = roleId === normalRoleId;
        const capacity = resolveCapacity(requiredRole);
        const unlimited = isNormal || capacity == null;
        const full = !unlimited && takenUids.length >= capacity;
        if (!isNormal && capacity == null) {
          console.warn(`Role "${roleName}" (${roleId}) has no capacity set for group "${group.name}" — showing as unlimited. Set a capacity on this role in the group's Data Center config to limit it.`);
        }

        const rolePoints = state.rolesMap[roleId]?.points || 0;
        return `
        <div class="group-role-card glass-card">
          <div class="group-role-card__info">
            <span class="group-role-card__name">${escapeHtml(roleName)}</span>
            ${roleDescription ? `<span class="group-role-card__desc">${escapeHtml(roleDescription)}</span>` : ""}
            ${rolePoints ? `<span class="group-role-card__points"><i class="fi fi-sr-star"></i> ${rolePoints} ${t("groups.points")}</span>` : ""}
            <span class="group-role-card__slots">${
              unlimited
                ? t("groups.unlimitedSpots")
                : full
                ? t("groups.full")
                : t("groups.spotsLeft", { remaining: capacity - takenUids.length, total: capacity })
            }</span>
            ${isNormal ? "" : renderAvatarChips(takenUids, profiles)}
          </div>
          <button class="btn-primary group-role-card__btn" type="button" data-role-id="${roleId}" ${full ? "disabled" : ""}>${full ? t("groups.full") : t("groups.select")}</button>
        </div>
      `;
      })
      .join("");

    rolesList.querySelectorAll(".group-role-card__btn:not(:disabled)").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state._selectingRole) return; // ignore rapid double-taps
        state._selectingRole = true;
        // Disable every pick button immediately for clear feedback.
        rolesList.querySelectorAll(".group-role-card__btn").forEach((b) => (b.disabled = true));
        stopParticipants();
        selectRole(container, state, group, btn.dataset.roleId);
      });
    });
  });

  // Track the live listener on state so teardown (tab switch) can clear
  // it, and expose a single stop() that's safe to call more than once.
  state._participantsUnsub = unsub;
  const stopParticipants = () => {
    if (state._participantsUnsub) {
      state._participantsUnsub();
      state._participantsUnsub = null;
    }
  };

  container.querySelector("#backBtn").addEventListener(
    "click",
    () => {
      stopParticipants();
      showListScreen(container, state);
    },
    { once: true }
  );
}

function renderAvatarChips(uids, profiles) {
  if (uids.length === 0) return "";
  const shown = uids.slice(0, 4);
  const extra = uids.length - shown.length;
  return `
    <div class="group-role-card__joiners">
      ${shown
        .map((uid) => {
          const p = profiles[uid];
          const name = p?.name || p?.username || t("groups.defaultVolunteerName");
          return `
          <span class="joiner-chip" title="${escapeHtml(name)}">
            ${p?.avatarUrl ? `<img src="${p.avatarUrl}" alt="" />` : `<span class="joiner-chip__initial">${escapeHtml(name.charAt(0).toUpperCase())}</span>`}
            <span class="joiner-chip__name">${escapeHtml(name)}</span>
          </span>`;
        })
        .join("")}
      ${extra > 0 ? `<span class="joiner-chip joiner-chip--extra">+${extra}</span>` : ""}
    </div>
  `;
}

// ------------------------------------------------------------
// Selecting a role: reserve the spot, then run that role's own
// tutorials + quiz (skipped only if already done for THIS group on
// the current version of the role — see hasCompletedRoleTraining),
// then — only if the group is currently "ongoing" — straight into
// the locked to-do + photo mission. Resumes any in-progress flow the
// volunteer previously backed out of.
// ------------------------------------------------------------
async function selectRole(container, state, group, roleId) {
  container.innerHTML = loadingMarkup(t("groups.loadingRole"));

  const role =
    state.rolesMap[roleId] ||
    (await getRole(languageService.getCurrentLanguage(), roleId));
  if (!role) {
    showRoleScreen(container, state, group);
    return;
  }
  const trained = await hasCompletedRoleTraining(state.uid, group.id, roleId, role.updatedAt || 0);

  // Re-verify the slot is still free before committing — the picker may
  // have been open while someone else grabbed the last spot. "normal"/
  // general-volunteer is always unlimited (capacity == null).
  const normalRoleId = findRoleIdByName(state.rolesMap, "general volunteer");
  const requiredRole = (group.requiredRoles || {})[roleId];
  const capacity =
    roleId === normalRoleId || !requiredRole ? null : resolveCapacity(requiredRole);

  try {
    await joinGroupRole(state.uid, group.id, roleId, capacity);
  } catch (err) {
    if (err instanceof RoleFullError) {
      alert(t("groups.roleJustFilled"));
      showRoleScreen(container, state, group);
      return;
    }
    console.error("joinGroupRole failed:", err);
    alert(t("groups.joinFailed"));
    showRoleScreen(container, state, group);
    return;
  }

  const previous = state.joined[group.id];
  const joinedInfo = { roleId, joinedAt: Date.now(), todoProgress: previous?.todoProgress || {} };
  state.joined[group.id] = joinedInfo;

  const groupOngoing = (group.status || "upcoming") === "ongoing";

  state.missionActive = true;
  runMissionFlow(
    container,
    {
      uid: state.uid,
      role,
      group,
      skipTraining: trained,
      withMission: groupOngoing,
      todoProgress: joinedInfo.todoProgress || {},
      resume: previous?.flowProgress || null,
      onExit: () => {
        state.missionActive = false;
        showRoleHub(container, state, group, state.joined[group.id]);
      },
    },
    (result) => {
      state.missionActive = false;
      if (result.missionCompleted) {
        state.joined[group.id] = { ...joinedInfo, missionComplete: true, photoUrl: result.photoUrl };
      }
      showRoleHub(container, state, group, state.joined[group.id]);
    }
  );
}

// ------------------------------------------------------------
// Screen 3: Role hub — status-aware: locked mission if the group is
// ongoing, review-only (tutorials/quiz) otherwise, success/failure
// once the group is marked completed.
// ------------------------------------------------------------
async function showRoleHub(container, state, group, joinedInfo) {
  const roleId = joinedInfo.roleId;
  const status = group.status || "upcoming";
  const roleName = state.rolesMap[roleId]?.name || roleId;
  const missionComplete = !!joinedInfo.missionComplete;
  const inProgress = !!joinedInfo.flowProgress;

  let resultBlock = "";
  const photoUrl = joinedInfo.photoUrl;
  if (status === "completed") {
    resultBlock = missionComplete
      ? `<div class="glass-card mission-result mission-result--success">
          <i class="fi fi-sr-check"></i> ${t("groups.completedThankYou")}
          ${photoUrl ? `<div class="mission-photo-preview"><img src="${photoUrl}" alt="${t("groups.missionPhotoAlt")}" /></div>` : ""}
        </div>`
      : `<div class="glass-card mission-result mission-result--failed"><i class="fi fi-sr-cross"></i> ${t("groups.notCompleted")}</div>`;
  } else if (missionComplete) {
    resultBlock = `<div class="glass-card mission-result mission-result--success">
        <i class="fi fi-sr-check"></i> ${t("groups.missionCompleteThankYou")}
        ${photoUrl ? `<div class="mission-photo-preview"><img src="${photoUrl}" alt="${t("groups.missionPhotoAlt")}" /></div>` : ""}
      </div>`;
  }

  container.innerHTML = `
    <div class="screen groups-screen">
      <button class="group-back" id="backBtn" type="button">‹ ${t("groups.backToGroup")}</button>
      <h2>${escapeHtml(group.name || t("groups.defaultGroupName"))}</h2>
      <div class="group-detail-meta">
        <span class="group-card__status group-card__status--${status}">${statusLabel(status)}</span>
        ${group.meetingDate ? `<span>${escapeHtml(group.meetingDate)}${group.meetingTime ? " · " + escapeHtml(group.meetingTime) : ""}</span>` : ""}
      </div>
      <div class="glass-card group-role-banner">${t("groups.yourRole")} <strong>${escapeHtml(roleName)}</strong></div>
      ${inProgress && !missionComplete ? `<div class="glass-card group-role-resume"><i class="fi fi-sr-hourglass"></i> ${t("groups.resumeMission")}</div>` : ""}
      ${resultBlock}
      <div id="hubActions" class="group-hub-actions"></div>
      
    </div>
  `;

  container.querySelector("#backBtn").addEventListener("click", () => showListScreen(container, state));

  const actions = container.querySelector("#hubActions");
  if (missionComplete) {
    return; // nothing further to do for this role
  }

  if (status === "ongoing") {
    actions.innerHTML = `<button class="btn-primary" id="openTodoBtn" type="button"><i class="fi fi-sr-list-check"></i> ${inProgress ? t("groups.continueMission") : t("groups.openTodoList")}</button>`;
    actions.querySelector("#openTodoBtn").addEventListener("click", async () => {
      actions.querySelector("#openTodoBtn").disabled = true;
      const role =
        state.rolesMap[roleId] ||
        (await getRole(languageService.getCurrentLanguage(), roleId));
      if (!role) return;
      const trained = await hasCompletedRoleTraining(state.uid, group.id, roleId, role.updatedAt || 0);
      state.missionActive = true;
      runMissionFlow(
        container,
        {
          uid: state.uid,
          role,
          group,
          skipTraining: trained,
          withMission: true,
          todoProgress: joinedInfo.todoProgress || {},
          resume: joinedInfo.flowProgress || null,
          onExit: () => {
            state.missionActive = false;
            showRoleHub(container, state, group, state.joined[group.id]);
          },
        },
        (result) => {
          state.missionActive = false;
          if (result.missionCompleted) {
            state.joined[group.id] = { ...joinedInfo, missionComplete: true, photoUrl: result.photoUrl };
          }
          showRoleHub(container, state, group, state.joined[group.id]);
        }
      );
    });
  } else if (status === "upcoming") {
    actions.innerHTML = `
      <p class="groups-subtitle">${t("groups.upcomingNotice")}</p>
      <button class="btn-secondary" id="reviewBtn" type="button"><i class="fi fi-sr-book"></i> ${t("groups.reviewTutorials")}</button>
    `;
      actions.querySelector("#reviewBtn").addEventListener("click", async () => {
      const role =
        state.rolesMap[roleId] ||
        (await getRole(languageService.getCurrentLanguage(), roleId));
      if (!role) return;
      state.missionActive = true;
      runMissionFlow(
        container,
        {
          uid: state.uid,
          role,
          group,
          withMission: false,
          onExit: () => {
            state.missionActive = false;
            showRoleHub(container, state, group, state.joined[group.id]);
          },
        },
        () => {
          state.missionActive = false;
          showRoleHub(container, state, group, state.joined[group.id]);
        }
      );
    });
  }
}

/**
 * Normalize a required-role's slot limit into a plain number (or null
 * for "no limit"). Tolerates a few different field names/shapes the
 * Data Center admin panel might use, and numeric strings from a
 * plain HTML number input.
 */
function resolveCapacity(requiredRole) {
  const raw = requiredRole.quantity ?? requiredRole.maxCapacity ?? requiredRole.slots ?? requiredRole.maxSlots ?? requiredRole.quota ?? requiredRole.limit;
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function findRoleIdByName(rolesMap, name) {
  const target = name.trim().toLowerCase();
  // Match on the untranslated source name first (data-center-service
  // preserves it as `sourceName` whenever `name` gets translated), then
  // fall back to the visible name for roles that were never translated.
  // Without this, picking any non-English language would translate the
  // role's name and this lookup would silently fail — so the mandatory
  // "general volunteer" training never started after joining a group.
  const entry = Object.entries(rolesMap).find(([, r]) => {
    const source = (r.sourceName || "").trim().toLowerCase();
    const visible = (r.name || "").trim().toLowerCase();
    return source === target || visible === target;
  });
  return entry ? entry[0] : null;
}

function loadingMarkup(text) {
  return `
    <div class="glass-card placeholder-block">
      <div class="cleanups-spinner"></div>
      <p>${text}</p>
    </div>
  `;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}
