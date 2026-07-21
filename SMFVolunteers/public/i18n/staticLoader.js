// ============================================================
// Static Loader Module
// Loads static translation JSON files from local storage
// ============================================================

// The static JSON filenames on disk predate the language codes used in
// translationMeta/languages (ja, zh) — map code -> filename here instead
// of renaming the files everywhere.
const FILE_MAP = {
  ja: "jp",
  zh: "cn",
};

const CACHE_PREFIX = "maikhao_static_";
const CACHE_VERSION = "20260721-164005"; // bump this to invalidate all cached static files at once

/**
 * Load static translations for a language
 * @param {string} lang - Language code (en, th, ja, ko, ru, zh)
 * @returns {Promise<Object>} Static translations
 */
export async function loadStaticTranslations(lang) {
  const cacheKey = `${CACHE_PREFIX}${CACHE_VERSION}_${lang}`;

  // 1. Check localStorage first so a page refresh doesn't re-fetch every
  //    static file on every navigation (the old in-memory-only cache reset
  //    on every reload).
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (error) {
    // localStorage unavailable or entry corrupted — fall through to fetch.
  }

  // 2. Fetch using an absolute path so it works from any page URL
  //    (login, complete-profile, etc.) not just the root.
  const fileName = FILE_MAP[lang] || lang;
  const base = new URL("/i18n/static/", window.location.origin).href;
  try {
    const response = await fetch(`${base}${fileName}.json`);
    if (!response.ok) {
      throw new Error(`Failed to load static translations for ${lang}`);
    }
    const data = await response.json();

    try {
      localStorage.setItem(cacheKey, JSON.stringify(data));
    } catch (error) {
      // Storage full or unavailable — not fatal, just skip caching this time.
    }

    return data;
  } catch (error) {
    console.error(`[StaticLoader] Error loading ${lang}:`, error);
    return {};
  }
}
