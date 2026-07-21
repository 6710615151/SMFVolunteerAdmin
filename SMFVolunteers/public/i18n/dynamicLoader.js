// ============================================================
// Dynamic Loader Module
// Loads dynamic translations from Firebase Data Center
// ============================================================
import { dataCenterDb } from "../firebase/firebase-init.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/**
 * Load dynamic translations for a language from Firebase
 * @param {string} lang - Language code
 * @returns {Promise<Object>} Dynamic translations
 */
export async function loadDynamicTranslations(lang) {
  try {
    const translationsRef = ref(dataCenterDb, `translations/${lang}`);
    const snapshot = await get(translationsRef);
    if (!snapshot.exists()) return {};
    return unwrapApprovedRecords(snapshot.val());
  } catch (error) {
    // Data Center may not be accessible yet (user not signed in, or
    // rules not configured) — dynamic translations are non-critical,
    // static strings will be used as fallback.
    if (!error?.message?.includes("Permission denied")) {
      console.warn(`[DynamicLoader] Could not load translations for ${lang}:`, error.message);
    }
    return {};
  }
}

/**
 * The Data Center stores each dynamic translation under a flat key like
 * "roles__-OxWGb...__description" pointing at a { status, value, ... }
 * record — not a plain string. Reshape that into a nested
 * { category: { entityId: { field: "text" } } } object (dot-path
 * lookups like "roles.-OxWGb....description" work against it via
 * getNestedValue in fallback.js), keeping only approved string values
 * so an unapproved/pending edit never surfaces in the UI.
 * @param {Object} rawRecords
 * @returns {Object}
 */
function unwrapApprovedRecords(rawRecords) {
  const nested = {};
  for (const [flatKey, record] of Object.entries(rawRecords || {})) {
    if (!record || record.status !== "approved" || typeof record.value !== "string") continue;

    const firstSplit = flatKey.indexOf("__");
    const lastSplit = flatKey.lastIndexOf("__");
    if (firstSplit === -1 || lastSplit === -1 || firstSplit === lastSplit) continue;

    const category = flatKey.slice(0, firstSplit);
    const entityId = flatKey.slice(firstSplit + 2, lastSplit);
    const field = flatKey.slice(lastSplit + 2);

    nested[category] = nested[category] || {};
    nested[category][entityId] = nested[category][entityId] || {};
    nested[category][entityId][field] = record.value;
  }
  return nested;
}

const FALLBACK_LANGUAGES = {
  en: { name: "English",  code: "en", flag: "EN", enabled: true, default: true },
  th: { name: "ไทย",      code: "th", flag: "TH", enabled: true },
  zh: { name: "中文",      code: "zh", flag: "ZH", enabled: true },
  ja: { name: "日本語",    code: "ja", flag: "JA", enabled: true },
  ko: { name: "한국어",    code: "ko", flag: "KO", enabled: true },
  ru: { name: "Русский",  code: "ru", flag: "RU", enabled: true },
};

/**
 * Normalize language flags: replace emoji flags with text codes
 * so they display consistently across all devices.
 */
function normalizeFlags(languages) {
  const FLAG_MAP = {
    en: "EN", th: "TH", zh: "ZH", ja: "JA", ko: "KO", ru: "RU",
  };
  for (const [code, lang] of Object.entries(languages)) {
    if (FLAG_MAP[code]) lang.flag = FLAG_MAP[code];
  }
  return languages;
}

/**
 * Load available languages from Firebase
 * @returns {Promise<Object>} Available languages
 */
export async function loadAvailableLanguages() {
  try {
    const languagesRef = ref(dataCenterDb, `translationMeta/languages`);
    const snapshot = await get(languagesRef);
    if (snapshot.exists()) {
      return normalizeFlags(snapshot.val());
    }
    return FALLBACK_LANGUAGES;
  } catch (error) {
    if (!error?.message?.includes("Permission denied")) {
      console.warn("[DynamicLoader] Could not load languages:", error.message);
    }
    return FALLBACK_LANGUAGES;
  }
}
