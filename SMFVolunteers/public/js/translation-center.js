// ============================================================
// Translation Center Controller
// Admin-only screen for managing DYNAMIC translations (roles,
// events, groups, beach locations, +languages). Static UI text is
// intentionally NOT editable here — it lives in i18n/static/*.json.
//
// Access control: gated behind auth + `users/{uid}/isAdmin === true`.
// Grant access by setting that field to `true` on a user in the
// Firebase Console (Users project database) — there's no in-app way
// to promote an admin on purpose, to keep this simple and safe.
// ============================================================
import { onAuthChange } from "../services/auth-service.js";
import { getProfile } from "../services/profile-service.js";
import {
  listenRoles,
  listenEvents,
  listenGroups,
  listenBeachLocations,
  listenRanks,
} from "../services/data-center-service.js";
import {
  listenLanguages,
  upsertLanguage,
  setLanguageEnabled,
  listenCategoryTranslations,
  saveTranslation,
  getMemorySuggestion,
  getRecentHistory,
} from "../services/translation-service.js";
import { languageService } from "../i18n/languageService.js";
import { renderLanguageTrigger } from "../i18n/languageSelector.js";
import { renderDOM } from "../i18n/domRenderer.js";
import { validateCompleteness } from "../i18n/validator.js";
import { formatRelativeTime } from "../i18n/formatter.js";

const splash = document.getElementById("splash");
const tabsEl = document.getElementById("tcTabs");
const contentEl = document.getElementById("tcContent");

const CATEGORIES = [
  {
    id: "roles",
    label: "Roles",
    fields: ["name", "description"],
    // Roles also have nested sub-items: tutorials, quizzes, todos.
    // These are handled separately in paintRoleSubItems() below.
    hasSubItems: true,
    subscribe: (cb) => listenRoles("en", (map) => cb(mapToArray(map))),
  },
  {
    id: "events",
    label: "Events",
    fields: ["title", "description"],
    subscribe: (cb) => listenEvents("en", cb),
  },
  {
    id: "groups",
    label: "Groups",
    fields: ["name"],
    subscribe: (cb) => listenGroups("en", cb),
  },
  {
    id: "beachLocations",
    label: "Beach Locations",
    fields: ["name"],
    subscribe: (cb) => listenBeachLocations("en", (map) => cb(mapToArray(map))),
  },
  {
    id: "ranks",
    label: "Ranks",
    fields: ["name"],
    subscribe: (cb) => listenRanks("en", (map) => cb(mapToArray(map))),
  },
];

let currentUser = null;
let activeTabId = "roles";
let languages = {};
let unsubscribers = [];

function mapToArray(map) {
  return Object.entries(map || {}).map(([id, data]) => ({ id, ...data }));
}

// ---- Boot: auth guard -> admin guard -> init ----
onAuthChange(async (user) => {
  if (!user) {
    window.location.href = "/login";
    return;
  }
  currentUser = user;

  const profile = await getProfile(user.uid);
  if (!profile?.isAdmin) {
    denyAccess();
    return;
  }

  await languageService.init();
  renderDOM(languageService.t.bind(languageService));
  renderLanguageTrigger(document.getElementById("langTrigger"), { placement: "floating" });

  listenLanguages((langs) => {
    languages = langs;
    renderTabs();
    renderActiveTab();
  });

  hideSplash();
});

function hideSplash() {
  splash.style.transition = "opacity 0.3s ease";
  splash.style.opacity = "0";
  setTimeout(() => splash.remove(), 300);
}

function denyAccess() {
  hideSplash();
  tabsEl.style.display = "none";
  contentEl.innerHTML = `
    <div class="tc-denied">
      <i class="fi fi-rr-lock" style="font-size:36px;color:var(--color-caption);"></i>
      <h2>Access restricted</h2>
      <p style="color:var(--color-caption);">The Translation Center is only available to Foundation administrators.</p>
      <a href="/" class="btn-secondary" style="text-decoration:none;padding:10px 20px;">Back to app</a>
    </div>
  `;
}

// ---- Tabs ----
const TAB_LIST = [...CATEGORIES.map((c) => ({ id: c.id, label: c.label })), { id: "languages", label: "Languages" }, { id: "history", label: "History" }];

function renderTabs() {
  tabsEl.innerHTML = TAB_LIST.map(
    (tab) => `<button class="tc-tab${tab.id === activeTabId ? " active" : ""}" data-tab="${tab.id}">${tab.label}</button>`
  ).join("");

  tabsEl.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTabId = btn.dataset.tab;
      renderTabs();
      renderActiveTab();
    });
  });
}

function clearSubscriptions() {
  unsubscribers.forEach((unsub) => {
    try {
      unsub();
    } catch {}
  });
  unsubscribers = [];
}

function renderActiveTab() {
  clearSubscriptions();
  const category = CATEGORIES.find((c) => c.id === activeTabId);
  if (category) {
    renderCategoryTab(category);
  } else if (activeTabId === "languages") {
    renderLanguagesTab();
  } else if (activeTabId === "history") {
    renderHistoryTab();
  }
}

// ---- Category (Roles / Events / Groups / Beach Locations) ----
function renderCategoryTab(category) {
  const enabledLangs = Object.values(languages).filter((l) => l.enabled !== false);
  const defaultTarget = enabledLangs.find((l) => !l.default)?.code || enabledLangs[0]?.code || "th";

  contentEl.innerHTML = `
    <div class="tc-toolbar">
      <select class="tc-select" id="tcLangSelect">
        ${enabledLangs.map((l) => `<option value="${l.code}" ${l.code === defaultTarget ? "selected" : ""}>${l.flag} ${l.name}</option>`).join("")}
      </select>
      <div class="tc-progress-wrap">
        <div class="tc-progress-bar"><div class="tc-progress-fill" id="tcProgressFill" style="width:0%"></div></div>
        <div class="tc-progress-label" id="tcProgressLabel">Loading…</div>
      </div>
    </div>
    <div class="tc-list" id="tcList"><div class="tc-empty">Loading content…</div></div>
  `;

  const langSelect = contentEl.querySelector("#tcLangSelect");
  let entities = [];
  let translations = {};

  const paint = () => {
    paintCategoryList(category, entities, translations, langSelect.value);
  };

  const unsubEntities = category.subscribe((list) => {
    entities = list;
    paint();
  });

  let unsubTranslations = () => {};
  const subscribeTranslations = (lang) => {
    unsubTranslations();
    unsubTranslations = listenCategoryTranslations(lang, category.id, (data) => {
      translations = data || {};
      paint();
    });
  };
  subscribeTranslations(langSelect.value);

  langSelect.addEventListener("change", () => subscribeTranslations(langSelect.value));

  unsubscribers.push(unsubEntities, () => unsubTranslations());
}

function paintCategoryList(category, entities, translations, lang) {
  const listEl = contentEl.querySelector("#tcList");
  if (!listEl) return;

  if (!entities.length) {
    listEl.innerHTML = `<div class="tc-empty">No ${category.label.toLowerCase()} found yet.</div>`;
    updateProgress(0, 0);
    return;
  }

  // Completeness across all entities/fields for this language.
  const baseline = {};
  const target = {};
  entities.forEach((entity) => {
    baseline[entity.id] = {};
    target[entity.id] = translations[entity.id] || {};
    category.fields.forEach((field) => {
      baseline[entity.id][field] = entity[field] || "";
    });
  });
  const { total, translated, percent } = validateCompleteness(baseline, target);
  updateProgress(translated, total, percent);

  listEl.innerHTML = entities
    .map((entity) => {
      const entityTranslations = translations[entity.id] || {};
      const missingCount = category.fields.filter((f) => !entityTranslations[f] || !String(entityTranslations[f]).trim()).length;

      return `
        <div class="glass-card tc-entity-card" data-entity="${entity.id}">
          <div class="tc-entity-title">
            ${escapeHtml(entity.name || entity.title || entity.id)}
            <span class="tc-badge ${missingCount ? "missing" : ""}">${missingCount ? `${missingCount} missing` : "complete"}</span>
          </div>
          ${category.fields
            .map(
              (field) => `
            <div class="tc-field">
              <label>${capitalize(field)} — source (English)</label>
              <div class="tc-source">${escapeHtml(entity[field] || "—")}</div>
              <label>${capitalize(field)} — translation</label>
              <textarea rows="${field === "description" ? 3 : 1}" data-field="${field}" placeholder="Enter translation…">${escapeHtml(entityTranslations[field] || "")}</textarea>
              <span class="tc-suggestion" data-suggest-for="${field}" style="display:none;"></span>
            </div>
          `
            )
            .join("")}
          <button class="btn-primary tc-save-btn" data-save="${entity.id}">Save changes</button>
          ${category.hasSubItems ? `<div class="tc-subitems" id="subitems-${entity.id}"><div class="tc-empty" style="font-size:12px;">Loading sub-items…</div></div>` : ""}
        </div>
      `;
    })
    .join("");

  // Wire up memory suggestions.
  entities.forEach((entity) => {
    category.fields.forEach(async (field) => {
      const sourceText = entity[field];
      if (!sourceText) return;
      const card = listEl.querySelector(`[data-entity="${entity.id}"]`);
      const textarea = card?.querySelector(`textarea[data-field="${field}"]`);
      if (!textarea || textarea.value.trim()) return;
      const suggestion = await getMemorySuggestion(lang, sourceText);
      if (!suggestion) return;
      const hint = card.querySelector(`[data-suggest-for="${field}"]`);
      hint.textContent = `Suggested: "${suggestion}" (click to use)`;
      hint.style.display = "inline-block";
      hint.addEventListener("click", () => {
        textarea.value = suggestion;
        hint.style.display = "none";
      });
    });
  });

  // Wire up top-level save buttons.
  listEl.querySelectorAll("[data-save]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const entityId = btn.dataset.save;
      const entity = entities.find((e) => e.id === entityId);
      const card = listEl.querySelector(`[data-entity="${entityId}"]`);
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        for (const field of category.fields) {
          const textarea = card.querySelector(`textarea[data-field="${field}"]`);
          const value = textarea.value.trim();
          const existing = (translations[entityId] || {})[field] || "";
          if (value !== existing) {
            await saveTranslation({
              lang,
              category: category.id,
              entityId,
              field,
              value,
              sourceText: entity[field] || "",
              editedBy: currentUser?.email || currentUser?.uid,
            });
          }
        }
        btn.innerHTML = `<i class="fi fi-sr-check"></i> Saved`;
        setTimeout(() => {
          btn.textContent = "Save changes";
          btn.disabled = false;
        }, 1200);
      } catch (error) {
        console.error("[TranslationCenter] Save failed:", error);
        btn.textContent = "Failed — try again";
        btn.disabled = false;
      }
    });
  });

  // Paint sub-items for roles (tutorials / quizzes / todos).
  if (category.hasSubItems) {
    entities.forEach((entity) => {
      paintRoleSubItems(entity, translations, lang);
    });
  }
}

/**
 * Render and wire the tutorials / quizzes / todos sub-item editors
 * for one role card. Uses the compound key format:
 *   roles__{roleId}__tutorials__{tutId}__name
 *   roles__{roleId}__quizzes__{quizId}__question
 *   roles__{roleId}__todos__{index}__text
 *
 * @param {Object} role          — entity object from listenRoles callback
 * @param {Object} translations  — full translations map for this lang/category (keyed by entityId)
 * @param {string} lang
 */
function paintRoleSubItems(role, translations, lang) {
  const container = contentEl.querySelector(`#subitems-${role.id}`);
  if (!container) return;

  const tutorials = toSortedClientArray(role.tutorials);
  const quizzes   = toSortedClientArray(role.quizzes);
  const todos     = toClientTodosArray(role.todos);

  if (!tutorials.length && !quizzes.length && !todos.length) {
    container.innerHTML = `<p style="font-size:12px;color:var(--color-caption);margin:8px 0 0;">No tutorials, quizzes, or to-dos defined for this role yet.</p>`;
    return;
  }

  const getSubTrans = (compoundId, field) => {
    const key = compoundId; // e.g. "-OxWG__tutorials__-OyABC"
    return (translations[key] || {})[field] || "";
  };

  let html = "";

  if (tutorials.length) {
    html += `<div class="tc-subgroup"><div class="tc-subgroup-label"><i class="fi fi-sr-book-alt"></i> Tutorials (${tutorials.length})</div>`;
    tutorials.forEach((tut) => {
      const compId = `${role.id}__tutorials__${tut.id}`;
      html += `
        <div class="tc-subitem glass-card" data-subitem="${compId}">
          <div class="tc-subitem-source">${escapeHtml(tut.name || tut.id)}</div>
          <div class="tc-field">
            <label>Name — translation</label>
            <textarea rows="1" data-subfield="name" placeholder="Enter translation…">${escapeHtml(getSubTrans(compId, "name"))}</textarea>
          </div>
          <div class="tc-field">
            <label>Description — source</label>
            <div class="tc-source" style="font-size:11px;">${escapeHtml(tut.description || "—")}</div>
            <label>Description — translation</label>
            <textarea rows="2" data-subfield="description" placeholder="Enter translation…">${escapeHtml(getSubTrans(compId, "description"))}</textarea>
          </div>
          <button class="btn-secondary tc-sub-save-btn" style="margin-top:6px;font-size:12px;" data-subsave="${compId}" data-subcat="roles">Save</button>
        </div>`;
    });
    html += `</div>`;
  }

  if (quizzes.length) {
    html += `<div class="tc-subgroup"><div class="tc-subgroup-label"><i class="fi fi-sr-question"></i> Quizzes (${quizzes.length})</div>`;
    quizzes.forEach((quiz) => {
      const compId = `${role.id}__quizzes__${quiz.id}`;
      html += `
        <div class="tc-subitem glass-card" data-subitem="${compId}">
          <div class="tc-subitem-source">${escapeHtml(quiz.question || quiz.id)}</div>
          <div class="tc-field">
            <label>Question — translation</label>
            <textarea rows="2" data-subfield="question" placeholder="Enter translation…">${escapeHtml(getSubTrans(compId, "question"))}</textarea>
          </div>
          <button class="btn-secondary tc-sub-save-btn" style="margin-top:6px;font-size:12px;" data-subsave="${compId}" data-subcat="roles">Save</button>
        </div>`;
    });
    html += `</div>`;
  }

  if (todos.length) {
    html += `<div class="tc-subgroup"><div class="tc-subgroup-label"><i class="fi fi-sr-list-check"></i> To-do items (${todos.length})</div>`;
    todos.forEach(({ index, text }) => {
      const compId = `${role.id}__todos__${index}`;
      html += `
        <div class="tc-subitem glass-card" data-subitem="${compId}">
          <div class="tc-subitem-source">${escapeHtml(text)}</div>
          <div class="tc-field">
            <label>Text — translation</label>
            <textarea rows="1" data-subfield="text" placeholder="Enter translation…">${escapeHtml(getSubTrans(compId, "text"))}</textarea>
          </div>
          <button class="btn-secondary tc-sub-save-btn" style="margin-top:6px;font-size:12px;" data-subsave="${compId}" data-subcat="roles">Save</button>
        </div>`;
    });
    html += `</div>`;
  }

  container.innerHTML = html;

  // Wire sub-item save buttons.
  container.querySelectorAll(".tc-sub-save-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const compId = btn.dataset.subsave;   // e.g. "-OxWG__tutorials__-OyABC"
      const card   = container.querySelector(`[data-subitem="${compId}"]`);
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        const textareas = card.querySelectorAll("textarea[data-subfield]");
        for (const ta of textareas) {
          const field = ta.dataset.subfield;
          const value = ta.value.trim();
          const existing = getSubTrans(compId, field);
          if (value === existing) continue;

          // Save using compound entityId so the flat key becomes e.g.
          // roles__-OxWG__tutorials__-OyABC__name
          await saveTranslation({
            lang,
            category: "roles",
            entityId: compId,   // compound: "{roleId}__tutorials__{tutId}"
            field,
            value,
            sourceText: card.querySelector(".tc-subitem-source")?.textContent || "",
            editedBy: currentUser?.email || currentUser?.uid,
          });
        }
        btn.innerHTML = `<i class="fi fi-sr-check"></i> Saved`;
        setTimeout(() => { btn.textContent = "Save"; btn.disabled = false; }, 1200);
      } catch (err) {
        console.error("[TranslationCenter] Sub-item save failed:", err);
        btn.textContent = "Failed";
        btn.disabled = false;
      }
    });
  });
}

/** Convert a raw tutorials/quizzes map or array into a sorted client array. */
function toSortedClientArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((item, i) => (typeof item === "object" ? { id: String(i), ...item } : { id: String(i), name: String(item) }));
  return Object.entries(raw)
    .map(([id, data]) => ({ id, ...(typeof data === "object" ? data : { name: String(data) }) }))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

/** Convert a raw todos map/array into { index, text } pairs. */
function toClientTodosArray(raw) {
  if (!raw) return [];
  const toText = (item) => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") return item.text || item.title || item.name || "";
    return String(item ?? "");
  };
  if (Array.isArray(raw)) return raw.map((item, i) => ({ index: i, text: toText(item) }));
  return Object.entries(raw)
    .map(([, data]) => data)
    .sort((a, b) => (a?.createdAt || 0) - (b?.createdAt || 0))
    .map((data, i) => ({ index: i, text: toText(data) }));
}

function updateProgress(translated, total, percent) {
  const fill = contentEl.querySelector("#tcProgressFill");
  const label = contentEl.querySelector("#tcProgressLabel");
  if (!fill || !label) return;
  const pct = total ? Math.round((translated / total) * 100) : percent || 0;
  fill.style.width = `${pct}%`;
  label.textContent = total ? `${translated}/${total} fields translated (${pct}%)` : "Nothing to translate yet";
}

// ---- Languages tab ----
function renderLanguagesTab() {
  contentEl.innerHTML = `
    <div class="tc-lang-manager">
      <div id="tcLangList"></div>
      <div class="glass-card tc-add-lang-form">
        <input type="text" id="tcNewLangCode" placeholder="Code (e.g. vi)" maxlength="5" />
        <input type="text" id="tcNewLangName" placeholder="Name (e.g. Tiếng Việt)" />
        <input type="text" id="tcNewLangFlag" placeholder="Flag emoji" maxlength="4" />
        <button class="btn-primary" id="tcAddLangBtn">Add language</button>
      </div>
      <p style="font-size:12px;color:var(--color-caption);padding:0 4px;">
        New languages appear everywhere in the app immediately — every selector reads this list live, so adding one here needs zero code changes.
      </p>
    </div>
  `;

  const listEl = contentEl.querySelector("#tcLangList");
  const paint = () => {
    listEl.innerHTML = Object.values(languages)
      .map(
        (lang) => `
        <div class="glass-card tc-lang-row">
          <span class="flag">${(lang.code || "").toUpperCase()}</span>
          <span class="grow">${escapeHtml(lang.name)} <span style="color:var(--color-caption);font-size:12px;">(${lang.code})</span>${lang.default ? ' <span class="tc-badge">default</span>' : ""}</span>
          <label style="display:flex;align-items:center;gap:6px;font-size:13px;">
            <input type="checkbox" data-toggle="${lang.code}" ${lang.enabled !== false ? "checked" : ""} />
            Enabled
          </label>
        </div>
      `
      )
      .join("");

    listEl.querySelectorAll("[data-toggle]").forEach((cb) => {
      cb.addEventListener("change", async () => {
        await setLanguageEnabled(cb.dataset.toggle, cb.checked);
      });
    });
  };
  paint();

  contentEl.querySelector("#tcAddLangBtn").addEventListener("click", async () => {
    const code = contentEl.querySelector("#tcNewLangCode").value.trim().toLowerCase();
    const name = contentEl.querySelector("#tcNewLangName").value.trim();
    const flag = contentEl.querySelector("#tcNewLangFlag").value.trim() || "";
    if (!code || !name) {
      alert("Please enter both a language code and a name.");
      return;
    }
    await upsertLanguage(code, { name, flag, enabled: true });
    contentEl.querySelector("#tcNewLangCode").value = "";
    contentEl.querySelector("#tcNewLangName").value = "";
    contentEl.querySelector("#tcNewLangFlag").value = "";
  });
}

// ---- History tab ----
async function renderHistoryTab() {
  contentEl.innerHTML = `<div class="tc-list"><div class="tc-empty">Loading history…</div></div>`;
  const entries = await getRecentHistory(50);
  const listEl = contentEl.querySelector(".tc-list");

  if (!entries.length) {
    listEl.innerHTML = `<div class="tc-empty">No edits yet.</div>`;
    return;
  }

  listEl.innerHTML = entries
    .map(
      (entry) => `
      <div class="glass-card tc-history-item">
        <div class="meta">${formatRelativeTime(entry.editedAt, languageService.getCurrentLanguage())} · ${escapeHtml(entry.editedBy)} · ${entry.lang.toUpperCase()} · ${entry.category}/${entry.entityId}/${entry.field}</div>
        <div>"${escapeHtml(truncate(entry.oldValue, 60)) || "(empty)"}" → "${escapeHtml(truncate(entry.newValue, 60))}"</div>
      </div>
    `
    )
    .join("");
}

// ---- Utils ----
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function truncate(str, len) {
  if (!str) return "";
  return str.length > len ? `${str.slice(0, len)}…` : str;
}
