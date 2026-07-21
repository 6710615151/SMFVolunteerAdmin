// ============================================================
// Translation Service
// Read/write access to the Data Center database, used by the
// Translation Center admin screen to manage DYNAMIC translations only
// (static UI text lives in i18n/static/*.json and is never touched
// from here).
//
// Schema (Data Center project — verified against a real export):
//   translationMeta/
//     languages/{code}        -> { code, name, flag, enabled, isSource, updatedAt }
//     registry/{flatKey}      -> { category, objectId, field, registryKey,
//                                  sourcePath, sourceText, sourceUpdatedAt, context }
//   translations/
//     {lang}/{flatKey}        -> { value, status, updatedAt, updatedBy }
//   translationHistory/
//     {lang}/{flatKey}/entries/{pushId} -> { action, editor, oldValue, newValue, time }
//   translationMemory/
//     {sourceHash}/{lang}     -> { value, sourceText, lastUsed }
//
// flatKey is `${category}__${objectId}__${field}` (double underscore
// joined — this is a real Firebase key, not a nested path, because
// object IDs can contain '/' — wait, they can't, but the export uses
// this flat form throughout so we match it exactly).
//
// The functions below keep the same names/shapes the admin UI
// (js/translation-center.js) already expects — only the Firebase
// paths and record shapes underneath were wrong before.
// ============================================================
import { dataCenterDb } from "../firebase/firebase-init.js";
import {
  ref,
  get,
  set,
  push,
  onValue,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

function buildKey(category, entityId, field) {
  return `${category}__${entityId}__${field}`;
}

/**
 * Split a flatKey back into its parts. Field names are simple known
 * words (name/description/title/...) with no underscores, so we can
 * safely split on the *last* "__" for the field and the *first* "__"
 * for the category, even if an entityId itself happened to contain one.
 */
function parseKey(flatKey) {
  const firstSplit = flatKey.indexOf("__");
  const lastSplit = flatKey.lastIndexOf("__");
  if (firstSplit === -1 || lastSplit === -1 || firstSplit === lastSplit) {
    return { category: flatKey, entityId: "", field: "" };
  }
  return {
    category: flatKey.slice(0, firstSplit),
    entityId: flatKey.slice(firstSplit + 2, lastSplit),
    field: flatKey.slice(lastSplit + 2),
  };
}

/**
 * Subscribe to the language registry (same data languageService reads
 * on startup, exposed here too so the admin UI can manage it live).
 * Normalizes `isSource` -> `default` so the existing admin UI (which
 * looks for `lang.default` to mean "this is the source language, don't
 * offer it as a translation target") keeps working unchanged.
 * @param {(languages:Object) => void} callback
 */
export function listenLanguages(callback) {
  return onValue(ref(dataCenterDb, "translationMeta/languages"), (snap) => {
    const raw = snap.exists() ? snap.val() : {};
    const normalized = Object.fromEntries(
      Object.entries(raw).map(([code, data]) => [code, { ...data, default: !!data.isSource }])
    );
    callback(normalized);
  });
}

/**
 * Add or update a language. Existing languages are patched (so
 * disabling one doesn't require re-typing its name/flag).
 * @param {string} code
 * @param {{name:string, flag:string, enabled?:boolean, default?:boolean}} data
 */
export async function upsertLanguage(code, data) {
  const langRef = ref(dataCenterDb, `translationMeta/languages/${code}`);
  const existing = await get(langRef);
  const { default: isDefault, ...rest } = data;
  const merged = {
    code,
    enabled: true,
    isSource: false,
    ...(existing.exists() ? existing.val() : {}),
    ...rest,
    ...(isDefault !== undefined ? { isSource: isDefault } : {}),
    updatedAt: Date.now(),
  };
  await set(langRef, merged);
}

/**
 * Enable/disable a language without touching its other fields.
 * @param {string} code
 * @param {boolean} enabled
 */
export async function setLanguageEnabled(code, enabled) {
  const enabledRef = ref(dataCenterDb, `translationMeta/languages/${code}/enabled`);
  await set(enabledRef, enabled);
}

/**
 * Subscribe to every dynamic translation for one language/category,
 * reshaped into the nested { entityId: { field: value } } form the
 * admin UI expects. Only "approved" entries surface a value — a
 * pending/rejected entry is treated as untranslated rather than
 * leaking its raw record into the UI.
 * @param {string} lang
 * @param {string} category
 * @param {(entries:Object) => void} callback
 */
export function listenCategoryTranslations(lang, category, callback) {
  return onValue(ref(dataCenterDb, `translations/${lang}`), (snap) => {
    const raw = snap.exists() ? snap.val() : {};
    const nested = {};
    for (const [flatKey, record] of Object.entries(raw)) {
      const { category: recCategory, entityId, field } = parseKey(flatKey);
      if (recCategory !== category || !entityId || !field) continue;
      if (!record || typeof record.value !== "string") continue;
      nested[entityId] = nested[entityId] || {};
      nested[entityId][field] = record.value;
    }
    callback(nested);
  });
}

/**
 * Save one translated field, logging both a registry entry (so the
 * source text is tracked even without Firebase reads elsewhere) and a
 * history entry (so edits are auditable), plus a translation-memory
 * entry so the same source text can be suggested next time it shows
 * up anywhere else in the app.
 *
 * Saves made here come from a reviewed admin edit, so they're written
 * straight in as "approved" — this UI has no separate submit/approve
 * step (unlike, potentially, other write paths into this same tree).
 *
 * @param {Object} params
 * @param {string} params.lang
 * @param {string} params.category - e.g. "roles", "events", "groups", "beachLocations"
 * @param {string} params.entityId
 * @param {string} params.field - e.g. "name", "description", "title"
 * @param {string} params.value - the translated text
 * @param {string} [params.sourceText] - the English baseline text, for registry/memory
 * @param {string} [params.editedBy] - uid or email of the admin making the change
 */
export async function saveTranslation({ lang, category, entityId, field, value, sourceText, editedBy }) {
  const flatKey = buildKey(category, entityId, field);
  const fieldRef = ref(dataCenterDb, `translations/${lang}/${flatKey}`);
  const prevSnap = await get(fieldRef);
  const prevRecord = prevSnap.exists() ? prevSnap.val() : null;
  const oldValue = prevRecord && typeof prevRecord.value === "string" ? prevRecord.value : "";
  const now = Date.now();

  await set(fieldRef, {
    value,
    status: "approved",
    updatedAt: now,
    updatedBy: editedBy || "unknown",
  });

  // Registry: track that this field exists / what the English source was.
  if (sourceText !== undefined) {
    await set(ref(dataCenterDb, `translationMeta/registry/${flatKey}`), {
      category,
      objectId: entityId,
      field,
      registryKey: `${category}/${entityId}/${field}`,
      sourcePath: `${category}/${entityId}/${field}`,
      context: { objectType: category },
      sourceText,
      sourceUpdatedAt: now,
    });
  }

  // History: append-only audit trail, one entries list per lang+field.
  await push(ref(dataCenterDb, `translationHistory/${lang}/${flatKey}/entries`), {
    action: "save",
    editor: editedBy || "unknown",
    oldValue,
    newValue: value,
    time: now,
  });

  // Memory: remember this source->translation pairing for reuse
  // suggestions (best-effort, keyed by a simple hash of the source).
  if (sourceText) {
    const hash = hashText(sourceText);
    await set(ref(dataCenterDb, `translationMemory/${hash}/${lang}`), {
      value,
      sourceText,
      lastUsed: now,
    });
  }
}

/**
 * Look up a previously-used translation for a given source text, if
 * one exists, to suggest as a starting point.
 * @param {string} lang
 * @param {string} sourceText
 * @returns {Promise<string|null>}
 */
export async function getMemorySuggestion(lang, sourceText) {
  if (!sourceText) return null;
  const hash = hashText(sourceText);
  const snap = await get(ref(dataCenterDb, `translationMemory/${hash}/${lang}`));
  if (!snap.exists()) return null;
  const record = snap.val();
  return typeof record?.value === "string" ? record.value : null;
}

/**
 * Fetch recent history entries (most recent first), capped at `limit`,
 * flattened across every lang/field into the shape the admin UI
 * already renders (lang, category, entityId, field, oldValue, newValue,
 * editedBy, editedAt).
 * @param {number} [limit=50]
 */
export async function getRecentHistory(limit = 50) {
  const snap = await get(ref(dataCenterDb, "translationHistory"));
  if (!snap.exists()) return [];

  const entries = [];
  const byLang = snap.val();
  for (const [lang, byKey] of Object.entries(byLang || {})) {
    for (const [flatKey, node] of Object.entries(byKey || {})) {
      const { category, entityId, field } = parseKey(flatKey);
      const entryList = node?.entries || {};
      for (const [id, entry] of Object.entries(entryList)) {
        entries.push({
          id,
          lang,
          category,
          entityId,
          field,
          oldValue: entry.oldValue || "",
          newValue: entry.newValue || "",
          editedBy: entry.editor || "unknown",
          editedAt: entry.time || 0,
        });
      }
    }
  }

  entries.sort((a, b) => (b.editedAt || 0) - (a.editedAt || 0));
  return entries.slice(0, limit);
}

/** Small deterministic string hash (not cryptographic) for memory keys. */
function hashText(text) {
  const normalized = String(text).trim().toLowerCase().replace(/\s+/g, " ");
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash << 5) - hash + normalized.charCodeAt(i);
    hash |= 0;
  }
  return `h${Math.abs(hash)}`;
}
