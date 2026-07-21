import { getFirebase, escapeHtml, showToast } from "./appConfig.js";

const DAYS = [
  { key: "mon", label: "MONDAY", short: "Mon" },
  { key: "tue", label: "TUESDAY", short: "Tue" },
  { key: "wed", label: "WEDNESDAY", short: "Wed" },
  { key: "thu", label: "THURSDAY", short: "Thu" },
  { key: "fri", label: "FRIDAY", short: "Fri" },
  { key: "sat", label: "SATURDAY", short: "Sat" },
  { key: "sun", label: "SUNDAY", short: "Sun" }
];

const SESSIONS = [
  { key: "am", label: "MORNING", hint: "8.30-11.30" },
  { key: "pm", label: "Afternoon", hint: "12.30-16.30" }
];

const BeachSchedule = (() => {
  let db = null;
  let dbSdk = null;
  let unsubscribers = [];

  let locations = {}; // { id: { name } }
  let schedule = {}; // { day: { session: [locationId,...] } }
  let searchTerm = "";

  const $ = (sel) => document.querySelector(sel);

  function cellPath(day, session) {
    return `beachSchedule/${day}/${session}`;
  }

  function cellArray(day, session) {
    return (schedule[day] && schedule[day][session]) || [];
  }

  async function writeCellArray(day, session, arr) {
    const { dbSdk: sdk, db: database } = { dbSdk, db };
    const path = cellPath(day, session);
    schedule[day] = schedule[day] || {};
    schedule[day][session] = arr;
    await sdk.set(sdk.ref(database, path), arr.length ? arr : null);
  }

  function visibleLocations() {
    const list = Object.entries(locations).map(([id, value]) => ({ id, ...value }));
    list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    if (!searchTerm) return list;
    return list.filter((loc) =>
      loc.name.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }

  function renderBank() {
    const box = $("#beachBankList");
    if (!box) return;

    const list = visibleLocations();

    box.innerHTML = list.length
      ? list.map((loc) => `
          <span class="beach-chip" draggable="true" data-bank-id="${loc.id}">
            ${escapeHtml(loc.name)}
            <button type="button" class="chip-remove" data-delete-location="${loc.id}" title="Delete location">×</button>
          </span>
        `).join("")
      : `<p class="beach-loading">${searchTerm ? "No matching locations." : "No locations yet — add one above."}</p>`;
  }

  function renderGrid() {
    const grid = $("#beachGrid");
    if (!grid) return;

    const headerRow = [`<div class="beach-grid-head corner"></div>`]
      .concat(DAYS.map((d) => `<div class="beach-grid-head">${escapeHtml(d.label)}</div>`))
      .join("");

    const sessionRows = SESSIONS.map((session) => {
      const label = `
        <div class="beach-grid-session-label">
          ${escapeHtml(session.label)}<small>${escapeHtml(session.hint)}</small>
        </div>`;

      const cells = DAYS.map((day) => {
        const ids = cellArray(day.key, session.key);
        const chips = ids.map((locId, index) => {
          const loc = locations[locId];
          const name = loc ? loc.name : "(deleted location)";
          return `
            <span class="beach-chip" draggable="true"
              data-cell-day="${day.key}" data-cell-session="${session.key}" data-cell-index="${index}">
              ${escapeHtml(name)}
              <button type="button" class="chip-remove"
                data-remove-slot data-day="${day.key}" data-session="${session.key}" data-index="${index}" title="Remove">×</button>
            </span>`;
        }).join("");

        return `
          <div class="beach-cell" data-day="${day.key}" data-session="${session.key}">
            <button type="button" class="beach-cell-clear" data-clear-cell data-day="${day.key}" data-session="${session.key}">Clear</button>
            <div class="beach-cell-chips">
              ${chips || `<span class="beach-cell-empty">Drop here</span>`}
            </div>
          </div>`;
      }).join("");

      return label + cells;
    }).join("");

    grid.style.gridTemplateRows = `auto repeat(${SESSIONS.length}, minmax(92px, auto))`;
    grid.innerHTML = headerRow + sessionRows;
  }

  function render() {
    renderBank();
    renderGrid();
  }

  /* ── Drag & drop wiring (delegated, re-bound on every render) ── */
  function bindDnd() {
    const root = $("#beach-page");
    if (!root) return;

    root.addEventListener("dragstart", (e) => {
      const bankChip = e.target.closest("[data-bank-id]");
      const cellChip = e.target.closest("[data-cell-day]");

      if (bankChip) {
        e.dataTransfer.setData("application/json", JSON.stringify({
          source: "bank",
          locationId: bankChip.dataset.bankId
        }));
        bankChip.classList.add("dragging");
      } else if (cellChip) {
        e.dataTransfer.setData("application/json", JSON.stringify({
          source: "cell",
          day: cellChip.dataset.cellDay,
          session: cellChip.dataset.cellSession,
          index: Number(cellChip.dataset.cellIndex)
        }));
        cellChip.classList.add("dragging");
      }
    });

    root.addEventListener("dragend", (e) => {
      e.target.closest(".beach-chip")?.classList.remove("dragging");
    });

    root.addEventListener("dragover", (e) => {
      const cell = e.target.closest(".beach-cell");
      if (!cell) return;
      e.preventDefault();
      cell.classList.add("drag-over");
    });

    root.addEventListener("dragleave", (e) => {
      const cell = e.target.closest(".beach-cell");
      if (cell) cell.classList.remove("drag-over");
    });

    root.addEventListener("drop", async (e) => {
      const cell = e.target.closest(".beach-cell");
      if (!cell) return;

      e.preventDefault();
      cell.classList.remove("drag-over");

      let payload;
      try {
        payload = JSON.parse(e.dataTransfer.getData("application/json"));
      } catch {
        return;
      }

      const targetDay = cell.dataset.day;
      const targetSession = cell.dataset.session;

      if (payload.source === "bank") {
        const arr = [...cellArray(targetDay, targetSession), payload.locationId];
        await writeCellArray(targetDay, targetSession, arr);
      } else if (payload.source === "cell") {
        const { day: fromDay, session: fromSession, index: fromIndex } = payload;

        const fromArr = [...cellArray(fromDay, fromSession)];
        const [moved] = fromArr.splice(fromIndex, 1);
        if (moved === undefined) return;

        if (fromDay === targetDay && fromSession === targetSession) {
          fromArr.push(moved);
          await writeCellArray(targetDay, targetSession, fromArr);
        } else {
          await writeCellArray(fromDay, fromSession, fromArr);
          const toArr = [...cellArray(targetDay, targetSession), moved];
          await writeCellArray(targetDay, targetSession, toArr);
        }
      }

      render();
    });

    root.addEventListener("click", async (e) => {
      const removeBtn = e.target.closest("[data-remove-slot]");
      const clearBtn = e.target.closest("[data-clear-cell]");
      const deleteLocBtn = e.target.closest("[data-delete-location]");

      if (removeBtn) {
        const { day, session, index } = removeBtn.dataset;
        const arr = [...cellArray(day, session)];
        arr.splice(Number(index), 1);
        await writeCellArray(day, session, arr);
        render();
        return;
      }

      if (clearBtn) {
        const { day, session } = clearBtn.dataset;
        if (!cellArray(day, session).length) return;
        await writeCellArray(day, session, []);
        render();
        return;
      }

      if (deleteLocBtn) {
        const id = deleteLocBtn.dataset.deleteLocation;
        const name = locations[id]?.name || "this location";
        if (!confirm(`ลบ "${name}" ออกจากคลังสถานที่ถาวรใช่ไหม? (จะถูกลบออกจากตารางทุกช่องด้วย)`)) return;

        // remove from every schedule cell that references it
        for (const day of DAYS) {
          for (const session of SESSIONS) {
            const arr = cellArray(day.key, session.key);
            if (arr.includes(id)) {
              await writeCellArray(day.key, session.key, arr.filter((x) => x !== id));
            }
          }
        }

        await dbSdk.remove(dbSdk.ref(db, `beachLocations/${id}`));
        showToast("Location deleted", "success");
      }
    });
  }

  function bindToolbar() {
    const addBtn = $("#beachAddLocationBtn");
    const input = $("#beachLocationInput");
    const search = $("#beachSearchInput");

    addBtn?.addEventListener("click", async () => {
      const name = input.value.trim();
      if (!name) {
        showToast("กรุณากรอกชื่อสถานที่", "error");
        return;
      }

      const payload = {
        name,
        createdAt: Date.now()
      };

      await dbSdk.push(dbSdk.ref(db, "beachLocations"), payload);

      input.value = "";
      showToast("Location added", "success");
    });

    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addBtn.click();
      }
    });

    search?.addEventListener("input", () => {
      searchTerm = search.value.trim();
      renderBank();
    });
  }

  async function init() {
    if (!db) {
      const fb = await getFirebase();
      db = fb.db;
      dbSdk = fb.dbSdk;
    }

    const locRef = dbSdk.ref(db, "beachLocations");
    const unsubLoc = dbSdk.onValue(locRef, (snap) => {
      locations = snap.val() || {};
      render();
    });

    const scheduleRef = dbSdk.ref(db, "beachSchedule");
    const unsubSchedule = dbSdk.onValue(scheduleRef, (snap) => {
      schedule = snap.val() || {};
      render();
    });

    unsubscribers = [unsubLoc, unsubSchedule];

    bindToolbar();
    bindDnd();
  }

  function destroy() {
    unsubscribers.forEach((off) => off && off());
    unsubscribers = [];
  }

  return { init, destroy };
})();

export default BeachSchedule;
