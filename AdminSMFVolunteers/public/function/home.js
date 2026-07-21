import { getFirebase, getClientFirebase, isClientFirebaseConfigured, escapeHtml, showToast } from "./appConfig.js";
import { ref, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const Home = (() => {
  let db = null;
  let unsubscribe = null;
  let unsubscribeUsers = null;

  let adminData = {};
  let usersData = {};

  let deferredPrompt = null;
  let installHandler = null;
  let installedHandler = null;

  const $ = (id) => document.getElementById(id);
  const entries = (value) => Object.values(value || {});

  function todayKey() {
    const today = new Date();
    return [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0")
    ].join("-");
  }

  function groupStatus(group, today = todayKey()) {
    if (!group.meetingDate) return "upcoming";
    if (group.meetingDate < today) return "complete";
    if (group.meetingDate === today) return "ongoing";
    return "upcoming";
  }

  function countdownLabel(dateStr, today = todayKey()) {
    const diff = Math.round(
      (new Date(`${dateStr}T00:00:00`) - new Date(`${today}T00:00:00`)) /
        86400000
    );

    if (diff <= 0) return "Today";
    if (diff === 1) return "Tomorrow";
    return `In ${diff} days`;
  }

  function dateParts(value) {
    const d = new Date(`${value || ""}T00:00:00`);

    if (Number.isNaN(+d)) return { day: "—", mon: "" };

    return {
      day: d.getDate(),
      mon: d.toLocaleDateString("en-US", { month: "short" })
    };
  }

  function render(data = {}) {
    const roles = entries(data.roles);
    const groups = entries(data.groups);
    const events = entries(data.events);

    const today = todayKey();
    const ongoingGroups = groups
      .filter((group) => groupStatus(group, today) === "ongoing")
      .sort((a, b) => String(a.meetingTime).localeCompare(String(b.meetingTime)));

    const upcomingGroups = groups
      .filter((group) => groupStatus(group, today) === "upcoming")
      .sort((a, b) =>
        `${a.meetingDate}T${a.meetingTime}`.localeCompare(
          `${b.meetingDate}T${b.meetingTime}`
        )
      );

    const nextGroup = upcomingGroups[0] || null;

    const users = entries(data.users);
    const completeUsers = users.filter((u) => u.profileComplete).length;

    $("userCount").textContent = users.length;
    $("userDetail").textContent = `${completeUsers} profile complete`;

    $("groupCount").textContent = groups.length;
    $("groupDetail").textContent = `${upcomingGroups.length} upcoming`;

    $("upcomingCount").textContent = upcomingGroups.length;
    $("eventCount").textContent = events.length;
    $("eventDetail").textContent = events.length
      ? "Published events"
      : "No events yet";

    $("ongoingBadgeCount").textContent = ongoingGroups.length;

    $("ongoingGroupsList").innerHTML = ongoingGroups.length
      ? ongoingGroups.map((group) => `
          <div class="live-row">
            <span class="pulse-dot"></span>
            <div class="live-body">
              <div class="live-name">${escapeHtml(group.name || "Untitled group")}</div>
              <div class="live-meta">
                ${escapeHtml(group.meetingTime || "Time TBA")}
                ·
                ${escapeHtml(group.meetingPlace || "Location TBA")}
              </div>
            </div>
          </div>
        `).join("")
      : `<div class="empty empty--flush">No groups meeting today.</div>`;

    $("nextGroupCard").innerHTML = nextGroup
      ? `
        <div class="next-name">${escapeHtml(nextGroup.name || "Untitled group")}</div>
        <div class="next-meta">
          ${escapeHtml(dateParts(nextGroup.meetingDate).day)}
          ${escapeHtml(dateParts(nextGroup.meetingDate).mon)}
          ·
          ${escapeHtml(nextGroup.meetingTime || "Time TBA")}
          ·
          ${escapeHtml(nextGroup.meetingPlace || "Location TBA")}
        </div>
        <span class="next-countdown">${countdownLabel(nextGroup.meetingDate, today)}</span>
      `
      : `<div class="empty empty--flush">No upcoming groups scheduled.</div>`;

    const activity = [
      ...events.map((event) => ({ ...event, type: "Event" })),
      ...upcomingGroups.map((group) => ({
        ...group,
        title: group.name,
        eventDate: group.meetingDate,
        eventTime: group.meetingTime,
        location: group.meetingPlace,
        type: "Group"
      }))
    ]
      .sort((a, b) => String(a.eventDate).localeCompare(String(b.eventDate)))
      .slice(0, 5);

    $("eventsList").innerHTML = activity.length
      ? activity.map((item) => {
          const d = dateParts(item.eventDate);

          return `
            <div class="event-row">
              <div class="date-block">
                <b>${d.day}</b>
                <span>${d.mon}</span>
              </div>
              <div>
                <div class="event-name">${escapeHtml(item.title || "Untitled")}</div>
                <div class="event-meta">
                  ${escapeHtml(item.eventTime || "Time TBA")}
                  ·
                  ${escapeHtml(item.location || "Location TBA")}
                </div>
              </div>
              <span class="tag">${item.type}</span>
            </div>
          `;
        }).join("")
      : `<div class="empty">No upcoming activity found.</div>`;
  }

  function renderAll() {
    render({ ...adminData, users: usersData });
  }

  async function loadJsonFile(file) {
    if (!file) return;

    try {
      const data = JSON.parse(await file.text());
      adminData = data;
      usersData = data.users || {};
      renderAll();
      showToast(`Showing data from ${file.name}`, "success");
    } catch {
      showToast("This file is not valid JSON.", "error");
    }
  }

  async function init() {
    const jsonFile = $("jsonFile");

    jsonFile?.addEventListener("change", (event) => {
      loadJsonFile(event.target.files?.[0]);
    });

    try {
      const firebase = await getFirebase();
      db = firebase.db;

      unsubscribe = onValue(
        ref(db),
        (snapshot) => {
          adminData = snapshot.val() || {};
          renderAll();
        },
        (error) => {
          showToast("Firebase connection failed. Check database rules.", "error");
        }
      );

      if (isClientFirebaseConfigured()) {
        const { db: clientDb } = await getClientFirebase();
        unsubscribeUsers = onValue(
          ref(clientDb, "users"),
          (snapshot) => {
            usersData = snapshot.val() || {};
            renderAll();
          },
          (error) => {
            console.error("[Home] Load client users error:", error);
          }
        );
      }
    } catch (e) {
      console.error("[Home] Init error:", e);
      showToast("Firebase could not be initialized.", "error");
    }

    const installBtn = $("installBtn");

    installHandler = (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (installBtn) installBtn.style.display = "inline-flex";
    };

    window.addEventListener("beforeinstallprompt", installHandler);

    if (installBtn) {
      installBtn.addEventListener("click", async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === "accepted") {
          installBtn.classList.add("installed");
          installBtn.textContent = "Installed";
          showToast("App installed successfully!", "success");
        }
        deferredPrompt = null;
      });
    }

    installedHandler = () => {
      if (installBtn) {
        installBtn.classList.add("installed");
        installBtn.textContent = "Installed";
      }
      deferredPrompt = null;
    };

    window.addEventListener("appinstalled", installedHandler);
  }

  function destroy() {
    unsubscribe?.();
    unsubscribe = null;
    unsubscribeUsers?.();
    unsubscribeUsers = null;

    if (installHandler) {
      window.removeEventListener("beforeinstallprompt", installHandler);
      installHandler = null;
    }
    if (installedHandler) {
      window.removeEventListener("appinstalled", installedHandler);
      installedHandler = null;
    }
    deferredPrompt = null;
  }

  return { init, destroy, render };
})();

export default Home;