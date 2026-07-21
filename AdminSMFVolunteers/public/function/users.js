import { getClientFirebase, isClientFirebaseConfigured, escapeHtml } from "./appConfig.js";

const Users = (() => {
  let db = null;
  let fb = null;
  let unsubscribe = null;

  let users = [];

  const $ = (selector) => document.querySelector(selector);

  function initials(user) {
    const source = user.name || user.username || "?";
    return source.trim().charAt(0).toUpperCase();
  }

  function formatDate(ms) {
    if (!ms) return "—";
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    }).format(new Date(ms));
  }

  function visibleUsers() {
    const search = ($("#userSearch")?.value || "").trim().toLowerCase();
    const optInOnly = $("#optInOnlyFilter")?.checked;

    return users.filter((user) => {
      if (optInOnly && !user.newsletterOptIn) return false;

      if (!search) return true;

      return `${user.username || ""} ${user.name || ""} ${user.email || ""}`
        .toLowerCase()
        .includes(search);
    });
  }

  function userCardHtml(user) {
    return `
      <article class="users-card" data-id="${user.id}">
        <span class="users-avatar">${
          user.avatarUrl
            ? `<img src="${escapeHtml(user.avatarUrl)}" alt="${escapeHtml(user.username || user.name || "")}" />`
            : escapeHtml(initials(user))
        }</span>

        <div class="users-card-body">
          <h2>${escapeHtml(user.username || "(no username)")}</h2>
          <p>${escapeHtml(user.name || "No name on file")}</p>
          <p class="users-card-email">${escapeHtml(user.email || "No email on file")}</p>
        </div>

        ${user.newsletterOptIn ? `<span class="users-optin-badge"><span class="fi fi-ts-envelope"></span> OPT-IN</span>` : ""}

        <button type="button" class="secondary users-details-btn" data-id="${user.id}">
          Details
        </button>
      </article>
    `;
  }

  function render() {
    const box = $("#users");
    if (!box) return;

    const visible = visibleUsers();

    $("#allUserCount") && ($("#allUserCount").textContent = users.length);
    $("#completeUserCount") &&
      ($("#completeUserCount").textContent = users.filter((u) => u.profileComplete).length);
    $("#optInUserCount") &&
      ($("#optInUserCount").textContent = users.filter((u) => u.newsletterOptIn).length);
    $("#visibleUserCount") && ($("#visibleUserCount").textContent = visible.length);

    box.innerHTML = visible.length
      ? visible.map(userCardHtml).join("")
      : `<p class="loading">No users found.</p>`;
  }

  function infoRow(label, value) {
    return `
      <div class="user-detail-field">
        <dt>${escapeHtml(label)}</dt>
        <dd>${value ? escapeHtml(String(value)) : "—"}</dd>
      </div>
    `;
  }

  function groupBoxHtml(groupId, joined) {
    const photoHtml = joined.photoUrl
      ? `<img class="role-detail-photo" src="${escapeHtml(joined.photoUrl)}" alt="Mission completion photo" />`
      : `<div class="role-detail-photo role-detail-photo--empty"><span class="fi fi-ts-picture"></span><small>No photo yet</small></div>`;

    const statusHtml = joined.missionComplete
      ? `<span class="role-detail-status role-detail-status--done"><span class="fi fi-ts-check-circle"></span> Completed</span>`
      : `<span class="role-detail-status role-detail-status--pending"><span class="fi fi-ts-circle"></span> In progress</span>`;

    return `
      <article class="role-detail-box">
        ${photoHtml}
        <div class="role-detail-box-body">
          <h3>Group ${escapeHtml(groupId)}</h3>
          <p class="role-detail-qty">Joined ${formatDate(joined.joinedAt)}</p>
          ${statusHtml}
        </div>
      </article>
    `;
  }

  function openDetail(user) {
    $("#userDetailTitle").textContent = user.username || "(no username)";
    $("#userDetailName").textContent = user.name || "No name on file";

    const avatar = $("#userDetailAvatar");
    avatar.innerHTML = user.avatarUrl
      ? `<img src="${escapeHtml(user.avatarUrl)}" alt="${escapeHtml(user.username || "")}" />`
      : escapeHtml(initials(user));

    $("#userDetailInfo").innerHTML = [
      infoRow("Email", user.email),
      infoRow("Facebook", user.facebook),
      infoRow("Instagram", user.instagram),
      infoRow("Profile complete", user.profileComplete ? "Yes" : "No"),
      infoRow("Newsletter opt-in", user.newsletterOptIn ? "Yes" : "No"),
      infoRow("Joined app", formatDate(user.createdAt)),
      infoRow("Last updated", formatDate(user.updatedAt))
    ].join("");

    const joinedGroups = Object.entries(user.joinedGroups || {});
    $("#userDetailGroups").innerHTML = joinedGroups.length
      ? joinedGroups.map(([groupId, joined]) => groupBoxHtml(groupId, joined)).join("")
      : `<p class="picker-empty">No groups joined yet.</p>`;

    const modal = $("#userDetailModal");
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
  }

  function closeDetail() {
    const modal = $("#userDetailModal");
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
  }

  function exportOptInJson() {
    const optInUsers = users
      .filter((user) => user.newsletterOptIn)
      .map((user) => ({
        name: user.name || user.username || "",
        email: user.email || ""
      }));

    if (!optInUsers.length) {
      window.alert("No newsletter opt-in users to export yet.");
      return;
    }

    const blob = new Blob([JSON.stringify(optInUsers, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = "newsletter-optin-users.json";
    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    $("#userSearch").oninput = render;
    $("#optInOnlyFilter").onchange = render;
    $("#exportOptInButton").onclick = exportOptInJson;

    $("#users").onclick = (event) => {
      const btn = event.target.closest(".users-details-btn, .users-card");
      if (!btn) return;

      const user = users.find((item) => item.id === btn.dataset.id);
      if (user) openDetail(user);
    };

    $("#closeUserDetail").onclick = closeDetail;

    $("#userDetailModal").onmousedown = (event) => {
      if (
        event.target === $("#userDetailModal") ||
        event.target.classList.contains("group-modal__backdrop")
      ) {
        closeDetail();
      }
    };
  }

  async function init() {
    if (!$("#users")) return;

    bindEvents();

    try {
      const { db: database, dbSdk } = await getClientFirebase();
      db = database;
      fb = dbSdk;

      unsubscribe?.();

      unsubscribe = fb.onValue(
        fb.ref(db, "users"),
        (snapshot) => {
          users = Object.entries(snapshot.val() || {})
            .map(([id, user]) => ({ id, ...user }))
            .sort((a, b) => (a.username || "").localeCompare(b.username || ""));

          render();
        },
        (error) => {
          console.error("[Users] Load error:", error);
          $("#users").innerHTML = `<p class="loading">Cannot load users.</p>`;
        }
      );
    } catch (error) {
      console.error("[Users] Init error:", error);
      $("#users").innerHTML = `<p class="loading">Cannot load users.</p>`;
    }
  }

  function destroy() {
    unsubscribe?.();
    unsubscribe = null;
  }

  return { init, destroy };
})();

export default Users;
window.Users = Users;
