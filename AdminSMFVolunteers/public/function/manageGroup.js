import { getGroupFirebase, isClientFirebaseConfigured } from "./appConfig.js";

const Group = (() => {
  let db = null;
  let fb = null;
  let unsubscribeGroups = null;
  let unsubscribeRoles = null;
  let statusTimer = null;

  let groups = [];
  let roles = [];
  let editingId = null;

  const $ = (selector) => document.querySelector(selector);

  const escapeHtml = (value = "") =>
    String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    }[char]));

  function getStatus(group) {
    const today = new Date();

    const todayKey = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0")
    ].join("-");

    if (group.meetingDate < todayKey) return "complete";
    if (group.meetingDate === todayKey) return "ongoing";

    return "upcoming";
  }

  function statusLabel(status) {
    return {
      upcoming: `<span class="fi fi-ts-circle"> </span>UPCOMING`,
      ongoing: `<span class="fi fi-ts-circle"> </span> ONGOING`,
      complete: `<span class="fi fi-ts-check-circle"> </span> COMPLETE`
    }[status] || "UPCOMING";
  }

  async function connectFirebase() {
    if (db) return;

    const { db: database, dbSdk } = await getGroupFirebase();
    db = database;
    fb = dbSdk;
  }

  // สถานะ role ที่เลือกไว้ในฟอร์ม ระหว่างเปิด dialog อยู่
  // { [roleId]: { name, quantity, responsible } }
  // เลือก role ซ้ำได้เรื่อย ๆ — ถ้าซ้ำจะนับจำนวนรวมแทนที่จะขึ้นแถวใหม่
  let pickedRoles = {};

  function selectedRoles() {
    return pickedRoles;
  }

  function renderRoleAddOptions() {
    const select = $("#roleAddSelect");
    if (!select) return;

    select.innerHTML = roles.length
      ? roles.map((role) =>
        `<option value="${role.id}">${escapeHtml(role.name)}</option>`
      ).join("")
      : `<option value="">No roles found. Create a role first.</option>`;
  }

  function addPickedRole(roleId) {
    if (!roleId) return;

    const role = roles.find((item) => item.id === roleId);
    if (!role) return;

    if (pickedRoles[roleId]) {
      pickedRoles[roleId].quantity += 1;
    } else {
      pickedRoles[roleId] = {
        name: role.name,
        quantity: 1,
        responsible: ""
      };
    }

    renderRolePicker();
  }

  function changePickedQuantity(roleId, delta) {
    const entry = pickedRoles[roleId];
    if (!entry) return;

    entry.quantity = Math.max(1, entry.quantity + delta);
    renderRolePicker();
  }

  function removePickedRole(roleId) {
    delete pickedRoles[roleId];
    renderRolePicker();
  }

  function setPickedResponsible(roleId, value) {
    if (!pickedRoles[roleId]) return;
    pickedRoles[roleId].responsible = value;
  }

  function renderRolePicker() {
    const picker = $("#rolePicker");
    if (!picker) return;

    const entries = Object.entries(pickedRoles);

    picker.innerHTML = entries.length
      ? entries.map(([roleId, entry]) => `
          <div class="role-row" data-role-id="${roleId}">
            <span class="role-row-name">${escapeHtml(entry.name)}</span>

            <div class="role-qty">
              <button type="button" class="role-qty-btn" data-qty="-1" aria-label="Decrease quantity">−</button>
              <span class="role-qty-value">${entry.quantity}</span>
              <button type="button" class="role-qty-btn" data-qty="1" aria-label="Increase quantity">+</button>
            </div>

            <input
              class="group-field role-row-responsible"
              type="text"
              placeholder="Responsible person (assign later)"
              value="${escapeHtml(entry.responsible || "")}"
            />

            <button type="button" class="role-row-remove" aria-label="Remove role">×</button>
          </div>
        `).join("")
      : `<p class="picker-empty">No roles added yet.</p>`;
  }

  function bindRolePickerEvents() {
    $("#roleAddBtn").onclick = () => {
      const select = $("#roleAddSelect");
      addPickedRole(select.value);
    };

    $("#rolePicker").onclick = (event) => {
      const row = event.target.closest(".role-row");
      if (!row) return;
      const roleId = row.dataset.roleId;

      const qtyBtn = event.target.closest(".role-qty-btn");
      if (qtyBtn) {
        changePickedQuantity(roleId, Number(qtyBtn.dataset.qty));
        return;
      }

      if (event.target.closest(".role-row-remove")) {
        removePickedRole(roleId);
      }
    };

    $("#rolePicker").oninput = (event) => {
      const row = event.target.closest(".role-row");
      if (!row || !event.target.classList.contains("role-row-responsible")) return;

      setPickedResponsible(row.dataset.roleId, event.target.value);
    };
  }

  function syncGroupPasswordField() {
    const passwordInput = $("#groupPassword");
    const isPrivate = $("#groupVisibilityPrivate")?.checked;
    if (!passwordInput) return;

    passwordInput.hidden = !isPrivate;
    passwordInput.disabled = !isPrivate;
    if (!isPrivate) passwordInput.value = "";
  }

  function visibleGroups() {
    const search = ($("#groupSearch")?.value || "").trim().toLowerCase();
    const filter = $("#groupStatusFilter")?.value || "all";

    return groups.filter((group) => {
      const status = getStatus(group);
      const text = `${group.name} ${group.meetingPlace}`.toLowerCase();

      return (!search || text.includes(search)) &&
        (filter === "all" || filter === status);
    });
  }

  function roleCount(group) {
    return Object.keys(group.requiredRoles || {}).length;
  }

  function visibilityBadgeHtml(group) {
    if (group.visibility !== "private") {
      return `<span class="group-visibility-tag group-visibility-tag--public"><span class="fi fi-ts-globe"></span> PUBLIC</span>`;
    }

    return `
      <span class="group-visibility-tag group-visibility-tag--private">
        <span class="fi fi-ts-lock"></span> PRIVATE · ${escapeHtml(group.password || "----")}
      </span>
    `;
  }

  function render() {
    const box = $("#groups");
    if (!box) return;

    const all = groups.length;
    const ongoing = groups.filter(
      (group) => getStatus(group) === "upcoming"
    ).length;
    const complete = groups.filter(
      (group) => getStatus(group) === "complete"
    ).length;

    const visible = visibleGroups();

    $("#allGroupCount").textContent = all;
    $("#ongoingGroupCount").textContent = ongoing;
    $("#completeGroupCount").textContent = complete;
    $("#visibleGroupCount").textContent = visible.length;

    box.innerHTML = visible.length
      ? visible.map((group) => {
        const status = getStatus(group);

        return `
            <article class="group-card">
              <div class="group-header">
                <div class="group-badges">
                  <span class="group-status ${status}">
                    ${statusLabel(status)}
                  </span>
                  ${visibilityBadgeHtml(group)}
                </div>

                <button type="button" class="group-edit" data-id="${group.id}">
                  Edit
                </button>
              </div>

              <h2 class="group-title">${escapeHtml(group.name)}</h2>

              <dl class="group-info">
                <div>
                  <dt>DATE</dt>
                  <dd>${escapeHtml(group.meetingDate)}</dd>
                </div>

                <div>
                  <dt>TIME</dt>
                  <dd>${escapeHtml(group.meetingTime)}</dd>
                </div>

                <div class="wide">
                  <dt>PLACE</dt>
                  <dd>${escapeHtml(group.meetingPlace)}</dd>
                </div>
              </dl>

              <div class="group-footer">
                <div class="required-roles">
                  <span>REQUIRED ROLES</span>
                  <button type="button" class="group-view" data-id="${group.id}">
                    <span class="fi fi-ts-eye"></span>
                    View (${roleCount(group)})
                  </button>
                </div>

                <button type="button" class="group-delete" data-id="${group.id}">
                  Delete group
                </button>
              </div>
            </article>
          `;
      }).join("")
      : `<p class="loading">No groups found.</p>`;
  }

  function openDialog(group = null) {
    editingId = group?.id ?? null;

    $("#groupDialogTitle").textContent = editingId
      ? "Edit group"
      : "Create group";

    $("#groupName").value = group?.name ?? "";
    $("#meetingDate").value = group?.meetingDate ?? "";
    $("#meetingTime").value = group?.meetingTime ?? "";
    $("#meetingPlace").value = group?.meetingPlace ?? "";
    $("#groupError").textContent = "";

    const isPrivate = group?.visibility === "private";
    $("#groupVisibilityPublic").checked = !isPrivate;
    $("#groupVisibilityPrivate").checked = isPrivate;
    $("#groupPassword").value = isPrivate ? (group?.password ?? "") : "";
    syncGroupPasswordField();

    const existingRoles = group?.requiredRoles || {};
    pickedRoles = Object.fromEntries(
      Object.entries(existingRoles).map(([roleId, role]) => [
        roleId,
        {
          name: role.name,
          quantity: role.quantity || 1,
          responsible: role.responsible || ""
        }
      ])
    );

    renderRoleAddOptions();
    renderRolePicker();

    const modal = $("#groupDialog");
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
  }

  function formatDateTime(group) {
    const parts = [group.meetingDate, group.meetingTime, group.meetingPlace]
      .filter(Boolean);
    return parts.map(escapeHtml).join(" · ") || "—";
  }

  function roleBoxHtml(role, submission) {
    const qty = role.quantity || 1;

    // ผู้รับผิดชอบตัวจริง มาจากฝั่ง client (คนที่กดรับ role นี้ในแอป)
    // ถ้ายังไม่มีใครรับผ่านแอป ใช้ชื่อที่ admin พิมพ์ไว้ตอนสร้างกลุ่มแทน
    const responsible = submission?.responsibleName
      ? escapeHtml(submission.responsibleName)
      : role.responsible
        ? escapeHtml(role.responsible)
        : "Unassigned";

    const statusHtml = submission?.missionComplete
      ? `<span class="role-detail-status role-detail-status--done"><span class="fi fi-ts-check-circle"></span> Completed</span>`
      : `<span class="role-detail-status role-detail-status--pending"><span class="fi fi-ts-circle"></span> Pending</span>`;

    return `
      <article class="role-detail-box role-detail-box--compact">
        <div class="role-detail-box-body">
          <h3>${escapeHtml(role.name)}</h3>
          <p class="role-detail-qty">Needed ×${qty}</p>
          <p class="role-detail-responsible">
            <span class="fi fi-ts-user"></span> ${responsible}
          </p>
          ${statusHtml}
        </div>
      </article>
    `;
  }

  async function fetchClientSubmissionsForGroup(groupId) {
    // ข้อมูล "ใครรับผิดชอบ role ไหน" + รูปที่อัปโหลดตอนทำงานเสร็จ
    // มาจากฐานข้อมูลฝั่ง client (group-participants/{groupId}/{userId})
    // และ users/{userId}/joinedGroups/{groupId} ตามลำดับ
    if (!isClientFirebaseConfigured()) return {};

    try {
      const { db: clientDb, dbSdk: clientSdk } = await getClientFirebase();

      const participantsSnap = await clientSdk.get(
        clientSdk.ref(clientDb, `group-participants/${groupId}`)
      );
      const participants = participantsSnap.val() || {};

      const byRoleId = {};

      await Promise.all(
        Object.entries(participants).map(async ([userId, participant]) => {
          const roleId = participant.roleId;
          if (!roleId) return;

          const [joinedSnap, userSnap] = await Promise.all([
            clientSdk.get(
              clientSdk.ref(clientDb, `users/${userId}/joinedGroups/${groupId}`)
            ),
            clientSdk.get(clientSdk.ref(clientDb, `users/${userId}`))
          ]);

          const joined = joinedSnap.val() || {};
          const user = userSnap.val() || {};
          const responsibleName = user.name || user.username || participant.name || "";

          const entry = { ...joined, responsibleName };

          // เก็บข้อมูลล่าสุด/ที่มีคนรับผิดชอบก่อน ถ้ามีหลายคนในบทบาทเดียวกัน
          if (!byRoleId[roleId] || entry.responsibleName) {
            byRoleId[roleId] = entry;
          }
        })
      );

      return byRoleId;
    } catch (error) {
      console.warn("[Group] Cannot load client submissions:", error);
      return {};
    }
  }

  async function openDetailDialog(group) {
    $("#groupDetailTitle").textContent = group.name;
    $("#groupDetailMeta").textContent = formatDateTime(group);

    const passwordEl = $("#groupDetailPassword");
    if (group.visibility === "private") {
      passwordEl.textContent = `Private group · password ${group.password || "----"}`;
      passwordEl.hidden = false;
    } else {
      passwordEl.textContent = "";
      passwordEl.hidden = true;
    }

    const box = $("#groupDetailRoles");
    box.innerHTML = `<p class="picker-empty">Loading…</p>`;

    const modal = $("#groupDetailModal");
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");

    const requiredRoles = Object.entries(group.requiredRoles || {});

    if (!requiredRoles.length) {
      box.innerHTML = `<p class="picker-empty">No roles added yet.</p>`;
      return;
    }

    const submissions = await fetchClientSubmissionsForGroup(group.id);

    box.innerHTML = requiredRoles
      .map(([roleId, role]) => roleBoxHtml(role, submissions[roleId]))
      .join("");
  }

  function closeDetailDialog() {
    const modal = $("#groupDetailModal");
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
  }

  function closeDialog() {
    const modal = $("#groupDialog");

    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");

    editingId = null;
    pickedRoles = {};

    $("#groupVisibilityPublic").checked = true;
    $("#groupVisibilityPrivate").checked = false;
    $("#groupPassword").value = "";
    syncGroupPasswordField();
  }

  async function syncStatuses() {
    for (const group of groups) {
      const status = getStatus(group);

      if (group.status !== status) {
        await fb.update(fb.ref(db, `groups/${group.id}`), {
          status,
          updatedAt: Date.now()
        });
      }
    }
  }

  function bindEvents() {
    $("#createGroupButton").onclick = () => openDialog();
    $("#cancelGroup").onclick = closeDialog;
    $("#cancelGroupFooter").onclick = closeDialog;

    bindRolePickerEvents();

    $("#groupVisibilityPublic").onchange = syncGroupPasswordField;
    $("#groupVisibilityPrivate").onchange = syncGroupPasswordField;

    $("#groupSearch").oninput = render;
    $("#groupStatusFilter").onchange = render;

    $("#groupDialog").onmousedown = (event) => {
      if (
        event.target === $("#groupDialog") ||
        event.target.classList.contains("group-modal__backdrop")
      ) {
        closeDialog();
      }
    };

    $("#closeGroupDetail").onclick = closeDetailDialog;

    $("#groupDetailModal").onmousedown = (event) => {
      if (
        event.target === $("#groupDetailModal") ||
        event.target.classList.contains("group-modal__backdrop")
      ) {
        closeDetailDialog();
      }
    };

    $("#groups").onclick = async (event) => {
      const view = event.target.closest(".group-view");
      const edit = event.target.closest(".group-edit");
      const remove = event.target.closest(".group-delete");

      if (view) {
        const group = groups.find((item) => item.id === view.dataset.id);
        if (group) openDetailDialog(group);
        return;
      }

      if (edit) {
        const group = groups.find((item) => item.id === edit.dataset.id);
        if (group) openDialog(group);
        return;
      }

      if (remove) {
        const group = groups.find((item) => item.id === remove.dataset.id);
        if (!group) return;

        const confirmed = window.confirm(
          `Delete "${group.name}"? This cannot be undone.`
        );

        if (confirmed) {
          await fb.remove(fb.ref(db, `groups/${group.id}`));
        }
      }
    };

    $("#groupForm").onsubmit = async (event) => {
      event.preventDefault();

      const name = $("#groupName").value.trim();
      const meetingDate = $("#meetingDate").value;
      const meetingTime = $("#meetingTime").value;
      const meetingPlace = $("#meetingPlace").value.trim();
      const requiredRoles = selectedRoles();

      const isPrivate = $("#groupVisibilityPrivate").checked;
      const password = $("#groupPassword").value.trim();

      if (!name || !meetingDate || !meetingTime || !meetingPlace) {
        $("#groupError").textContent = "Please complete all group details.";
        return;
      }

      if (isPrivate && !/^\d{4}$/.test(password)) {
        $("#groupError").textContent = "Private groups need a 4-digit password.";
        return;
      }

      const data = {
        name,
        meetingDate,
        meetingTime,
        meetingPlace,
        requiredRoles,
        visibility: isPrivate ? "private" : "public",
        password: isPrivate ? password : null,
        status: getStatus({ meetingDate }),
        updatedAt: Date.now()
      };

      try {
        if (editingId) {
          await fb.update(fb.ref(db, `groups/${editingId}`), data);
        } else {
          const newGroup = fb.push(fb.ref(db, "groups"));

          await fb.set(newGroup, {
            ...data,
            createdAt: Date.now()
          });
        }

        closeDialog();
      } catch (error) {
        console.error("[Group] Save error:", error);
        $("#groupError").textContent = "Cannot save group. Please try again.";
      }
    };
  }

  async function init() {
    if (!$("#groups")) return;

    await connectFirebase();
    destroy();
    bindEvents();

    // แสดง Role ทุก status เพื่อให้เลือกเข้ากลุ่มได้
    unsubscribeRoles = fb.onValue(fb.ref(db, "roles"), (snapshot) => {
      roles = Object.entries(snapshot.val() || {})
        .map(([id, role]) => ({ id, ...role }));

      renderRoleAddOptions();
    });

    unsubscribeGroups = fb.onValue(fb.ref(db, "groups"), (snapshot) => {
      groups = Object.entries(snapshot.val() || {})
        .map(([id, group]) => ({ id, ...group }))
        .sort((a, b) =>
          `${a.meetingDate}T${a.meetingTime}`.localeCompare(
            `${b.meetingDate}T${b.meetingTime}`
          )
        );

      render();
      syncStatuses();
    });

    statusTimer = window.setInterval(syncStatuses, 60 * 1000);
  }

  function destroy() {
    unsubscribeGroups?.();
    unsubscribeRoles?.();

    unsubscribeGroups = null;
    unsubscribeRoles = null;

    if (statusTimer) {
      window.clearInterval(statusTimer);
      statusTimer = null;
    }
  }

  return {
    init,
    destroy
  };
})();

export default Group;
window.Group = Group;