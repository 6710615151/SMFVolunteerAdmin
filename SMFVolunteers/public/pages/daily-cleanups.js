import { listenWeeklyCleanupSchedule, WEEK_DAYS } from "../services/data-center-service.js";
import { listenGroups, listenRoles } from "../services/data-center-service.js";
import { onAuthChange } from "../services/auth-service.js";
import { listenMyJoinedGroups } from "../services/group-service.js";
import { languageService } from "../i18n/languageService.js";
import { navigateToTab, registerPageCleanup } from "../js/app.js";

const t = languageService.t.bind(languageService);

const TODAY_INDEX = (() => {
  const jsDay = new Date().getDay();
  return jsDay === 0 ? 6 : jsDay - 1;
})();

export function render(container) {
  let currentGrid = null;
  let currentMonsoonSection = null;
  const state = { uid: null, joined: {}, groups: [], rolesMap: {}, gotJoined: false, gotGroups: false, gotRoles: false, listeners: [] };

  const teardown = () => {
    state.listeners.forEach((sub) => sub.unsub?.());
    state.listeners.length = 0;
    if (state._scheduleUnsub) { state._scheduleUnsub.unsub?.(); state._scheduleUnsub = null; }
    languageService.removeListener(onLangChange);
    unsubAuth();
  };
  registerPageCleanup(teardown);

  const buildShell = () => {
    container.innerHTML = `
      <div class="screen cleanups-screen">
        <div id="monsoonSection">
          <div class="cleanups-spinner"></div>
          <p>${t("dailyCleanups.loading")}</p>
        </div>

        <h3 style="margin-top:24px;">${t("dailyCleanups.title")}</h3>
        <p class="cleanups-subtitle">${t("dailyCleanups.subtitle")}</p>
        <div id="cleanupsGrid" class="cleanups-grid">
          <div class="glass-card placeholder-block">
            <div class="cleanups-spinner"></div>
            <p><i class="fi fi-sr-loading"></i> ${t("dailyCleanups.loading")}</p>
          </div>
        </div>
      </div>
    `;
    currentGrid = container.querySelector("#cleanupsGrid");
    currentMonsoonSection = container.querySelector("#monsoonSection");
  };

  buildShell();

  let lastWeek = null;
  const sub = listenWeeklyCleanupSchedule(languageService.getCurrentLanguage(), (week) => {
    lastWeek = week;
    if (currentGrid) renderWeek(currentGrid, week);
    renderMonsoon(currentMonsoonSection, state, week);
  });
  state._scheduleUnsub = sub;

  const unsubAuth = onAuthChange((user) => {
    if (!user) return;
    unsubAuth();
    state.uid = user.uid;

    const lang = languageService.getCurrentLanguage();

    const unsubJoined = listenMyJoinedGroups(state.uid, (joined) => {
      state.joined = joined || {};
      state.gotJoined = true;
      renderMonsoon(currentMonsoonSection, state, lastWeek);
    });
    state.listeners.push({ unsub: unsubJoined, setLang: () => {} });

    const subGroups = listenGroups(lang, (groups) => {
      state.groups = groups;
      state.gotGroups = true;
      renderMonsoon(currentMonsoonSection, state, lastWeek);
    });
    state.listeners.push(subGroups);

    const subRoles = listenRoles(lang, (roles) => {
      state.rolesMap = roles || {};
      state.gotRoles = true;
      renderMonsoon(currentMonsoonSection, state, lastWeek);
    });
    state.listeners.push(subRoles);
  });

  const onLangChange = (newLang) => {
    if (!document.body.contains(container)) return;
    sub.setLang(newLang);
    state.listeners.forEach((s) => s.setLang?.(newLang));
    buildShell();
    if (lastWeek !== null && currentGrid) renderWeek(currentGrid, lastWeek);
    if (lastWeek !== null && currentMonsoonSection) renderMonsoon(currentMonsoonSection, state, lastWeek);
  };
  languageService.addListener(onLangChange);

  const observer = new MutationObserver(() => {
    if (!document.body.contains(container)) {
      sub.unsub();
      languageService.removeListener(onLangChange);
      observer.disconnect();
      teardown();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function renderMonsoon(el, state, week) {
  if (!el) return;

  const todayKey = WEEK_DAYS[TODAY_INDEX];
  const todayData = week?.[todayKey];
  const hasTodayCleanup = todayData && (todayData.am?.length > 0 || todayData.pm?.length > 0);

  const beachRole = state.rolesMap && findBeachCleanupsRole(state.rolesMap);
  const matchedGroup = beachRole && state.groups && findTodayBeachGroup(state.groups, beachRole.id, TODAY_INDEX);
  const alreadyJoined = matchedGroup && state.joined && !!state.joined[matchedGroup.id];

  if (!hasTodayCleanup || !beachRole || !matchedGroup) {
    el.innerHTML = `
      <div class="glass-card placeholder-block" style="margin-top:0;">
        <h3><i class="fi fi-sr-hourglass"></i> ${t("dailyCleanups.tobecontinued")}</h3>
        <p>${t("dailyCleanups.noCleanupToday")}</p>
      </div>
    `;
    return;
  }

  const todayName = t(`dailyCleanups.days.${todayKey}`);

  el.innerHTML = `
    <div class="monsoon-card glass-card">
      <div class="monsoon-card__brand">
        <span class="monsoon-card__icon"><i class="fi fi-sr-umbrella-beach"></i></span>
        <div>
          <div class="monsoon-card__title">${t("dailyCleanups.monsoonTitle")}</div>
          <div class="monsoon-card__badge"><i class="fi fi-sr-calendar-day"></i> ${todayName} · ${t("dailyCleanups.today")}</div>
        </div>
      </div>
      <div class="monsoon-card__group">
        <div class="monsoon-card__group-name">${escapeHtml(matchedGroup.name || "")}</div>
        <div class="monsoon-card__group-meta">
          ${matchedGroup.meetingDate ? `<span><i class="fi fi-sr-calendar"></i> ${escapeHtml(matchedGroup.meetingDate)}${matchedGroup.meetingTime ? " " + escapeHtml(matchedGroup.meetingTime) : ""}</span>` : ""}
          ${matchedGroup.meetingPlace ? `<span><i class="fi fi-sr-marker"></i> ${escapeHtml(matchedGroup.meetingPlace)}</span>` : ""}
        </div>
      </div>
      <button class="btn-primary monsoon-card__btn" id="monsoonJoinBtn">
        ${alreadyJoined
          ? `<i class="fi fi-sr-check-circle"></i> ${t("dailyCleanups.alreadyJoined")}`
          : `<i class="fi fi-sr-users"></i> ${t("dailyCleanups.joinToday")}`
        }
      </button>
    </div>
  `;

  el.querySelector("#monsoonJoinBtn")?.addEventListener("click", () => navigateToTab("groups"));
}

function findBeachCleanupsRole(rolesMap) {
  const targetNames = ["beach cleanups", "beach cleanup", "beachcleanups"];
  return Object.values(rolesMap).find((r) => {
    const name = (r.name || "").trim().toLowerCase();
    const source = (r.sourceName || "").trim().toLowerCase();
    return targetNames.some((tn) => name.includes(tn) || source.includes(tn));
  }) || null;
}

function findTodayBeachGroup(groups, roleId, todayIndex) {
  const todayDate = new Date();
  const dateStr = [
    todayDate.getFullYear(),
    String(todayDate.getMonth() + 1).padStart(2, "0"),
    String(todayDate.getDate()).padStart(2, "0"),
  ].join("-");

  return groups.find((g) => {
    const hasRole = g.requiredRoles && roleId && (g.requiredRoles[roleId] != null);
    const status = g.status || "upcoming";
    const matchesDate = g.meetingDate === dateStr || (status === "ongoing" && (!g.meetingDate || g.meetingDate <= dateStr));
    return hasRole && matchesDate && (status === "ongoing" || status === "upcoming");
  }) || null;
}

let showFullWeek = false;

function renderWeek(grid, week) {
  const orderedDays = WEEK_DAYS.map((_, offset) => WEEK_DAYS[(TODAY_INDEX + offset) % WEEK_DAYS.length]);

  const today = orderedDays[0];
  const todayData = week[today] || { am: [], pm: [] };

  const todayCard = `
    <div class="cleanup-day glass-card cleanup-day--today">
      <div class="cleanup-day__header">
        <span class="cleanup-day__name">${t(`dailyCleanups.days.${today}`)}</span>
        <span class="cleanup-day__badge"><i class="fi fi-sr-calendar-day"></i> ${t("dailyCleanups.today")}</span>
      </div>
      <div class="cleanup-slot">
        <span class="cleanup-slot__label"><i class="fi fi-sr-sun"></i> ${t("dailyCleanups.morning")}</span>
        ${renderSlotLocations(todayData.am)}
      </div>
      <div class="cleanup-slot">
        <span class="cleanup-slot__label"><i class="fi fi-sr-cloud-sun"></i> ${t("dailyCleanups.afternoon")}</span>
        ${renderSlotLocations(todayData.pm)}
      </div>
    </div>
  `;

  const restCards = orderedDays.slice(1).map((day, i) => {
    const dayData = week[day] || { am: [], pm: [] };
    return `
      <div class="cleanup-day glass-card${showFullWeek ? "" : " cleanup-day--hidden"}" data-rest-day>
        <div class="cleanup-day__header">
          <span class="cleanup-day__name">${t(`dailyCleanups.days.${day}`)}</span>
        </div>
        <div class="cleanup-slot">
          <span class="cleanup-slot__label"><i class="fi fi-sr-sun"></i> ${t("dailyCleanups.morning")}</span>
          ${renderSlotLocations(dayData.am)}
        </div>
        <div class="cleanup-slot">
          <span class="cleanup-slot__label"><i class="fi fi-sr-cloud-sun"></i> ${t("dailyCleanups.afternoon")}</span>
          ${renderSlotLocations(dayData.pm)}
        </div>
      </div>
    `;
  }).join("");

  const viewMoreBtn = !showFullWeek && orderedDays.length > 1
    ? `<button class="btn-secondary cleanups-viewmore" id="viewMoreBtn"><i class="fi fi-sr-chevron-down"></i> ${t("dailyCleanups.viewMore")}</button>`
    : "";

  grid.innerHTML = todayCard + restCards + viewMoreBtn;

  if (!showFullWeek) {
    grid.querySelector("#viewMoreBtn")?.addEventListener("click", () => {
      showFullWeek = true;
      grid.querySelectorAll("[data-rest-day]").forEach((el) => el.classList.remove("cleanup-day--hidden"));
      grid.querySelector("#viewMoreBtn")?.remove();
    });
  }
}

function renderSlotLocations(names) {
  if (!names || names.length === 0) {
    return `<span class="cleanup-slot__empty"><i class="fi fi-sr-calendar-xmark"></i> ${t("dailyCleanups.noneScheduled")}</span>`;
  }
  return `<ul class="cleanup-slot__list">${names
    .map((name) => `<li><i class="fi fi-sr-marker"></i> ${escapeHtml(name)}</li>`)
    .join("")}</ul>`;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}
