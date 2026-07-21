import { getFirebase, isAllowedEmail, escapeHtml, showToast } from "../appConfig.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getMergedItems,
  saveTranslation,
  suggestFromMemory,
  STATUS
} from "./translationService.js";
import { getLanguages } from "./languageService.js";
import { getHistory } from "./historyService.js";
import { validatePlaceholders, applyPreviewPlaceholders } from "./validation.js";
import { getCategoryLabel, DEFAULT_CATEGORIES } from "./categoryRegistry.js";
import { checkForUpdate } from "../version-check.js";

const $ = (id) => document.getElementById(id);

let langCode = "";
let allItems = [];
let filteredItems = [];
let selectedKey = null;
let currentFilter = "all";
let searchQuery = "";
let currentSort = "newest";

function getLangFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get("lang") || "th";
}

function statusIcon(status) {
  const map = {
    [STATUS.MISSING]: "tx-status--missing fi-ts-ban",
    [STATUS.APPROVED]: "tx-status--approved fi-ts-check-circle"
  };
  return map[status] || "fi-ts-circle";
}

function applyFilters() {
  filteredItems = allItems.filter((item) => {
    if (currentFilter !== "all" && item.translationStatus !== currentFilter) return false;

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const hay = [
        item.sourceText,
        item.translation,
        item.registryKey,
        item.category
      ].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  filteredItems.sort((a, b) => {
    const aTime = a.sourceUpdatedAt || 0;
    const bTime = b.sourceUpdatedAt || 0;
    return currentSort === "newest" ? bTime - aTime : aTime - bTime;
  });
}

function renderCategoryNav() {
  const nav = $("txCategoryList");
  if (!nav) return;

  const categories = [...new Set(allItems.map((i) => i.category))];
  const counts = {};

  allItems.forEach((item) => {
    if (!counts[item.category]) counts[item.category] = { total: 0, missing: 0 };
    counts[item.category].total++;
    if (item.translationStatus === STATUS.MISSING) counts[item.category].missing++;
  });

  nav.innerHTML = `
    <button type="button" class="tx-cat-nav-item active" data-category="all">
      <span>All</span>
      <small>${allItems.length}</small>
    </button>
    ${categories.map((cat) => {
      const c = counts[cat] || { total: 0, missing: 0 };
      const pct = c.total ? Math.round(((c.total - c.missing) / c.total) * 100) : 0;
      return `
        <button type="button" class="tx-cat-nav-item" data-category="${escapeHtml(cat)}">
          <span>${escapeHtml(getCategoryLabel(DEFAULT_CATEGORIES, cat))}</span>
          <div class="tx-cat-nav-meta">
            <div class="tx-progress-bar tx-progress-bar--sm">
              <div class="tx-progress-bar__fill" style="width:${pct}%"></div>
            </div>
            <small>${c.missing} missing</small>
          </div>
        </button>
      `;
    }).join("")}
  `;

  nav.querySelectorAll(".tx-cat-nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      nav.querySelectorAll(".tx-cat-nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderStringList(btn.dataset.category);
    });
  });
}

function renderStringList(categoryFilter = "all") {
  const list = $("txStringList");
  if (!list) return;

  applyFilters();
  let items = filteredItems;
  if (categoryFilter !== "all") {
    items = items.filter((i) => i.category === categoryFilter);
  }

  if (!items.length) {
    list.innerHTML = `<div class="empty">No strings match your filters.</div>`;
    return;
  }

  list.innerHTML = items.map((item) => `
    <button type="button" class="tx-string-row ${selectedKey === item.registryKey ? "active" : ""}"
      data-key="${escapeHtml(item.registryKey)}">
      <span class="tx-status-icon ${statusIcon(item.translationStatus)}"></span>
      <div class="tx-string-row__body">
        <strong>${escapeHtml(item.sourceText?.slice(0, 80) || "")}${(item.sourceText?.length || 0) > 80 ? "…" : ""}</strong>
        <span>${escapeHtml(getCategoryLabel(DEFAULT_CATEGORIES, item.category))} · ${escapeHtml(item.registryKey)}</span>
      </div>
    </button>
  `).join("");

  list.querySelectorAll(".tx-string-row").forEach((row) => {
    row.addEventListener("click", () => selectItem(row.dataset.key));
  });
}

async function selectItem(registryKey) {
  selectedKey = registryKey;
  const item = allItems.find((i) => i.registryKey === registryKey);
  if (!item) return;

  $("txEditorEmpty").hidden = true;
  $("txEditorForm").hidden = false;

  $("txEditorCategory").textContent = getCategoryLabel(DEFAULT_CATEGORIES, item.category);
  $("txEditorCategory").className = "tx-badge";
  $("txEditorPath").textContent = item.registryKey;
  $("txEditorObjectId").textContent = `ID: ${item.objectId}`;
  $("txEditorSource").textContent = item.sourceText;
  $("txEditorTranslation").value = item.translation || "";
  $("txEditorError").textContent = "";

  updateLivePreview();
  renderContextPreview(item);
  renderStringList(document.querySelector(".tx-cat-nav-item.active")?.dataset.category || "all");

  const memory = await suggestFromMemory(item.sourceText, langCode);
  const hint = $("txMemoryHint");
  if (memory?.value && memory.value !== item.translation) {
    hint.hidden = false;
    hint.innerHTML = `
      Suggested from translation memory:
      <button type="button" class="tx-link" id="txApplyMemory">${escapeHtml(memory.value)}</button>
    `;
    $("txApplyMemory")?.addEventListener("click", () => {
      $("txEditorTranslation").value = memory.value;
      updateLivePreview();
    });
  } else {
    hint.hidden = true;
  }

  const history = await getHistory(langCode, registryKey);
  $("txHistoryList").innerHTML = history.length
    ? history.map((h) => `
        <div class="tx-history-entry">
          <div><strong>${escapeHtml(h.editor)}</strong> · ${new Date(h.time).toLocaleString()}</div>
          <div class="tx-history-diff">
            <del>${escapeHtml(h.oldValue?.slice(0, 80) || "—")}</del>
            <ins>${escapeHtml(h.newValue?.slice(0, 80) || "—")}</ins>
          </div>
        </div>
      `).join("")
    : `<div class="empty empty--flush">No history yet.</div>`;
}

function renderContextPreview(item) {
  const ctx = item.context || {};
  const box = $("txContextPreview");
  if (!box) return;

  let html = "";

  if (ctx.imageUrl) {
    html += `<img class="tx-context-img" src="${escapeHtml(ctx.imageUrl)}" alt="Context" />`;
  }

  if (item.category === "events") {
    html += `<div class="tx-context-detail">
      ${ctx.eventDate ? `<span>📅 ${escapeHtml(ctx.eventDate)}</span>` : ""}
      ${ctx.location ? `<span>📍 ${escapeHtml(ctx.location)}</span>` : ""}
    </div>`;
  }

  if (item.category === "tutorials" && ctx.description) {
    html += `<p class="tx-context-desc">${escapeHtml(ctx.description)}</p>`;
  }

  if (item.category === "quizzes" && ctx.answer) {
    html += `<span class="tx-badge">Answer: ${escapeHtml(ctx.answer)}</span>`;
  }

  box.innerHTML = html || `<span class="tx-context-empty">No additional context</span>`;
}

function updateLivePreview() {
  const text = $("txEditorTranslation")?.value || "";
  $("txLivePreview").textContent = applyPreviewPlaceholders(text);
}

async function handleSave() {
  if (!selectedKey) return;

  const item = allItems.find((i) => i.registryKey === selectedKey);
  const translation = $("txEditorTranslation").value;
  const validation = validatePlaceholders(item?.sourceText || "", translation);

  if (!validation.valid) {
    $("txEditorError").textContent = `Missing placeholders: ${validation.missing.map((v) => `{${v}}`).join(", ")}`;
    return;
  }

  $("txEditorError").textContent = "";

  try {
    const { auth } = await getFirebase();
    await saveTranslation(langCode, selectedKey, translation, auth.currentUser?.email);
    showToast("Translation saved", "success");
    await loadData();
    selectItem(selectedKey);
  } catch (err) {
    showToast(err.message || "Save failed", "error");
  }
}

function navigateItem(direction) {
  const activeCat = document.querySelector(".tx-cat-nav-item.active")?.dataset.category || "all";
  applyFilters();
  let items = filteredItems;
  if (activeCat !== "all") items = items.filter((i) => i.category === activeCat);

  const idx = items.findIndex((i) => i.registryKey === selectedKey);
  if (direction === "prev" && idx > 0) selectItem(items[idx - 1].registryKey);
  if (direction === "nextMissing") {
    const next = items.slice(idx + 1).find((i) => i.translationStatus === STATUS.MISSING)
      || items.find((i) => i.translationStatus === STATUS.MISSING);
    if (next) selectItem(next.registryKey);
  }
}

async function loadData() {
  allItems = await getMergedItems(langCode);
  renderCategoryNav();
  renderStringList("all");
}

async function init() {
  document.querySelector('style[data-hide-body]')?.remove();
  langCode = getLangFromUrl();

  const { auth } = await getFirebase();
  onAuthStateChanged(auth, async (user) => {
    if (!user || !isAllowedEmail(user.email)) {
      window.location.replace("./auth.html");
      return;
    }
  });

  const languages = await getLanguages();
  const lang = languages[langCode];
  if (lang) {
    $("txEditorLangFlag").textContent = lang.flag || "🌐";
    $("txEditorLangName").textContent = `${lang.name} Editor`;
    document.title = `${lang.name} — Translation Editor`;
  }

  $("txGlobalSearch")?.addEventListener("input", (e) => {
    searchQuery = e.target.value.trim();
    renderStringList(document.querySelector(".tx-cat-nav-item.active")?.dataset.category || "all");
  });

  document.querySelectorAll(".tx-filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".tx-filter-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      currentFilter = pill.dataset.filter;
      renderStringList(document.querySelector(".tx-cat-nav-item.active")?.dataset.category || "all");
    });
  });

  document.querySelectorAll(".tx-sort-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".tx-sort-pill").forEach((p) => {
        p.classList.remove("active");
        p.setAttribute("aria-pressed", "false");
      });
      pill.classList.add("active");
      pill.setAttribute("aria-pressed", "true");
      currentSort = pill.dataset.sort;
      renderStringList(document.querySelector(".tx-cat-nav-item.active")?.dataset.category || "all");
    });
  });

  $("txEditorTranslation")?.addEventListener("input", updateLivePreview);
  $("txSaveBtn")?.addEventListener("click", () => handleSave());
  $("txCopyBtn")?.addEventListener("click", () => {
    const item = allItems.find((i) => i.registryKey === selectedKey);
    if (item) {
      $("txEditorTranslation").value = item.sourceText;
      updateLivePreview();
    }
  });
  $("txPrevBtn")?.addEventListener("click", () => navigateItem("prev"));
  $("txNextMissingBtn")?.addEventListener("click", () => navigateItem("nextMissing"));

  // Set version display
  const versionEl = document.getElementById("appVersion");
  if (versionEl) {
    const meta = document.querySelector('meta[name="app-version"]');
    if (meta) versionEl.textContent = meta.content;
  }

  checkForUpdate();

  await loadData();
}

document.addEventListener("DOMContentLoaded", init);
