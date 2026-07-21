import { getFirebase, isAllowedEmail, escapeHtml, showToast } from "../appConfig.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getLanguages, saveLanguage, deleteLanguage, ensureDefaultLanguages, saveLanguageOrder } from "./languageService.js";
import { checkForUpdate } from "../version-check.js";

const $ = (id) => document.getElementById(id);
let editingCode = null;
let currentSort = "order";   // default: use DB order
let cachedLanguages = {};    // kept in sync after every refresh

// ── Sorting ──────────────────────────────────────────────────────────────────

function sortLanguages(langs, sort) {
  return [...langs].sort((a, b) => {
    // Source language always stays on top
    if (a.isSource && !b.isSource) return -1;
    if (!a.isSource && b.isSource) return 1;

    switch (sort) {
      case "name-asc":
        return a.name.localeCompare(b.name);
      case "name-desc":
        return b.name.localeCompare(a.name);
      case "enabled-first":
        if (a.enabled === b.enabled) return a.name.localeCompare(b.name);
        return a.enabled ? -1 : 1;
      case "disabled-first":
        if (a.enabled === b.enabled) return a.name.localeCompare(b.name);
        return a.enabled ? 1 : -1;
      case "order":
      default:
        return (a.order ?? 999) - (b.order ?? 999);
    }
  });
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderLanguages(languages) {
  const list = $("txLangList");
  if (!list) return;

  cachedLanguages = languages;
  const langs = sortLanguages(Object.values(languages), currentSort);

  // Only non-source, non-first/last items need both arrows; compute once
  const movable = langs.filter((l) => !l.isSource);

  list.innerHTML = langs.map((lang, idx) => {
    const isFirst = movable[0]?.code === lang.code;
    const isLast  = movable[movable.length - 1]?.code === lang.code;

    const reorderBtns = lang.isSource ? "" : `
      <div class="tx-reorder-btns">
        <button type="button" class="tx-reorder-btn tx-move-up"
          data-code="${escapeHtml(lang.code)}"
          aria-label="Move ${escapeHtml(lang.name)} up"
          ${isFirst ? "disabled" : ""}>▲</button>
        <button type="button" class="tx-reorder-btn tx-move-down"
          data-code="${escapeHtml(lang.code)}"
          aria-label="Move ${escapeHtml(lang.name)} down"
          ${isLast ? "disabled" : ""}>▼</button>
      </div>`;

    return `
    <article class="tx-lang-row ${lang.isSource ? "tx-lang-row--source" : ""}">
      ${reorderBtns}
      <div class="tx-lang-row__flag">${lang.flag || "🌐"}</div>
      <div class="tx-lang-row__info">
        <strong>${escapeHtml(lang.name)}</strong>
        <span>${escapeHtml(lang.code)}${lang.isSource ? " · Source" : ""}</span>
      </div>
      <div class="tx-lang-row__status">
        <span class="tx-badge ${lang.enabled ? "tx-badge--approved" : "tx-badge--missing"}">
          ${lang.enabled ? "Enabled" : "Disabled"}
        </span>
      </div>
      <div class="tx-lang-row__actions">
        ${lang.isSource ? "" : `
          <button type="button" class="secondary tx-edit-lang" data-code="${escapeHtml(lang.code)}">Edit</button>
          <button type="button" class="secondary tx-toggle-lang" data-code="${escapeHtml(lang.code)}"
            data-enabled="${lang.enabled ? "0" : "1"}">
            ${lang.enabled ? "Disable" : "Enable"}
          </button>
          <button type="button" class="secondary tx-delete-lang" data-code="${escapeHtml(lang.code)}">Delete</button>
        `}
      </div>
    </article>`;
  }).join("");

  // Edit
  list.querySelectorAll(".tx-edit-lang").forEach((btn) => {
    btn.addEventListener("click", () => openDialog(btn.dataset.code, languages));
  });

  // Toggle enable/disable
  list.querySelectorAll(".tx-toggle-lang").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const code = btn.dataset.code;
      const lang = languages[code];
      await saveLanguage(code, { ...lang, enabled: btn.dataset.enabled === "1" });
      showToast(`Language ${btn.dataset.enabled === "1" ? "enabled" : "disabled"}`, "success");
      refresh();
    });
  });

  // Delete
  list.querySelectorAll(".tx-delete-lang").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm(`Delete language "${btn.dataset.code}"? Translations will remain in database.`)) return;
      try {
        await deleteLanguage(btn.dataset.code);
        showToast("Language deleted", "success");
        refresh();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  // ▲▼ reorder — only active when using DB order
  list.querySelectorAll(".tx-move-up, .tx-move-down").forEach((btn) => {
    btn.addEventListener("click", () => moveLanguage(btn.dataset.code, btn.classList.contains("tx-move-up") ? -1 : 1));
  });
}

// ── Reorder logic ─────────────────────────────────────────────────────────────

async function moveLanguage(code, direction) {
  const langs = sortLanguages(Object.values(cachedLanguages), "order");
  const movable = langs.filter((l) => !l.isSource);
  const idx = movable.findIndex((l) => l.code === code);
  const swapIdx = idx + direction;

  if (swapIdx < 0 || swapIdx >= movable.length) return;

  // Swap order values between the two items
  const orderMap = {};
  langs.forEach((l) => { orderMap[l.code] = l.order ?? 999; });

  const aOrder = orderMap[movable[idx].code];
  const bOrder = orderMap[movable[swapIdx].code];
  orderMap[movable[idx].code]   = bOrder;
  orderMap[movable[swapIdx].code] = aOrder;

  try {
    await saveLanguageOrder(orderMap);
    // Update local cache immediately so UI feels instant
    Object.keys(orderMap).forEach((c) => {
      if (cachedLanguages[c]) cachedLanguages[c].order = orderMap[c];
    });
    renderLanguages(cachedLanguages);
  } catch (err) {
    showToast("Failed to save order: " + err.message, "error");
  }
}

// ── Dialog ────────────────────────────────────────────────────────────────────

function openDialog(code = null, languages = {}) {
  editingCode = code;
  const dialog = $("txLangDialog");
  const form   = $("txLangForm");

  $("txLangDialogTitle").textContent = code ? "Edit Language" : "Add Language";
  $("txLangError").textContent = "";

  if (code && languages[code]) {
    const lang = languages[code];
    $("txLangFlag").value      = lang.flag || "";
    $("txLangCode").value      = lang.code;
    $("txLangCode").readOnly   = true;
    $("txLangName").value      = lang.name;
    $("txLangEnabled").checked = lang.enabled !== false;
  } else {
    form.reset();
    $("txLangCode").readOnly   = false;
    $("txLangEnabled").checked = true;
  }

  dialog.showModal();
}

// ── Data ──────────────────────────────────────────────────────────────────────

async function refresh() {
  const languages = await ensureDefaultLanguages();
  cachedLanguages = languages;
  renderLanguages(languages);
}

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  document.querySelector('style[data-hide-body]')?.remove();
  const { auth } = await getFirebase();
  onAuthStateChanged(auth, (user) => {
    if (!user || !isAllowedEmail(user.email)) {
      window.location.replace("./auth.html");
    }
  });

  $("txAddLangBtn")?.addEventListener("click", () => openDialog());
  $("txLangCancel")?.addEventListener("click", () => $("txLangDialog").close());
  $("txLangCloseBtn")?.addEventListener("click", () => $("txLangDialog").close());

  // Sort pills
  $("txSortPills")?.addEventListener("click", (e) => {
    const pill = e.target.closest(".tx-sort-pill");
    if (!pill) return;
    currentSort = pill.dataset.sort;

    $("txSortPills").querySelectorAll(".tx-sort-pill").forEach((p) => {
      p.classList.toggle("active", p === pill);
      p.setAttribute("aria-pressed", p === pill ? "true" : "false");
    });

    // Show/hide reorder buttons: only meaningful when in DB order mode
    const reorderVisible = currentSort === "order";
    document.querySelectorAll(".tx-reorder-btns").forEach((el) => {
      el.style.visibility = reorderVisible ? "" : "hidden";
    });

    renderLanguages(cachedLanguages);
  });

  // Form submit
  $("txLangForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = ($("txLangCode").value || "").trim().toLowerCase();
    const data = {
      flag:     $("txLangFlag").value.trim(),
      name:     $("txLangName").value.trim(),
      enabled:  $("txLangEnabled").checked,
      isSource: false
    };

    if (!code || !data.name) {
      $("txLangError").textContent = "Code and name are required.";
      return;
    }

    try {
      // New language gets appended at the end
      if (!editingCode) {
        const existing = Object.values(cachedLanguages);
        const maxOrder = existing.reduce((m, l) => Math.max(m, l.order ?? 0), 0);
        data.order = maxOrder + 1;
      }

      await saveLanguage(editingCode || code, { ...data, code: editingCode || code });
      $("txLangDialog").close();
      showToast("Language saved", "success");
      refresh();
    } catch (err) {
      $("txLangError").textContent = err.message;
    }
  });

  // Set version display
  const versionEl = document.getElementById("appVersion");
  if (versionEl) {
    const meta = document.querySelector('meta[name="app-version"]');
    if (meta) versionEl.textContent = meta.content;
  }

  checkForUpdate();

  await refresh();
}

document.addEventListener("DOMContentLoaded", init);
