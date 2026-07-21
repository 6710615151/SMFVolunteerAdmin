// ============================================================
// Language Service - Centralized Localization Manager
// ============================================================
import { translationCache } from "./cache.js";
import { loadStaticTranslations } from "./staticLoader.js";
import { loadDynamicTranslations, loadAvailableLanguages } from "./dynamicLoader.js";
import { renderDOM } from "./domRenderer.js";
import { replacePlaceholders } from "./placeholder.js";
import { getWithFallback } from "./fallback.js";
import { auth, db } from "../firebase/firebase-init.js";
import { ref, set } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const STORAGE_KEY = "smfvolunteers_language";
const FIRST_RUN_KEY = "smfvolunteers_lang_chosen";
const DEFAULT_LANG = "en";

// Map app language codes → BCP-47 lang tags for CSS :lang() font switching.
const LANG_TAG = {
  en: "en",
  th: "th",
  zh: "zh",
  cn: "zh",
  ja: "ja",
  jp: "ja",
  ko: "ko",
  ru: "ru",
};

// Map browser BCP-47 tags to app language codes.
const BROWSER_LANG_MAP = {
  th: "th",
  en: "en",
  zh: "zh", "zh-cn": "zh", "zh-tw": "zh", "zh-hk": "zh",
  ja: "ja",
  ko: "ko",
  ru: "ru",
};

/**
 * Detect the best matching app language from the browser's preferred
 * languages. Falls back to DEFAULT_LANG if nothing matches.
 */
function detectBrowserLanguage(availableLanguages = {}) {
  const supported = new Set(Object.keys(availableLanguages));
  for (const tag of navigator.languages || [navigator.language]) {
    const lower = (tag || "").toLowerCase();
    // Try exact match first (e.g. "th"), then prefix (e.g. "zh-TW" → "zh")
    const mapped = BROWSER_LANG_MAP[lower] || BROWSER_LANG_MAP[lower.split("-")[0]];
    if (mapped && supported.has(mapped)) return mapped;
  }
  return DEFAULT_LANG;
}

class LanguageService {
  constructor() {
    this.currentLang = DEFAULT_LANG;
    this.availableLanguages = {};
    this.listeners = [];
  }

  /**
   * Whether this is the user's first time (no language has been
   * explicitly chosen yet). Used by login.js to show the forced picker.
   */
  isFirstRun() {
    return !localStorage.getItem(FIRST_RUN_KEY);
  }

  /** Mark that the user has chosen a language — clears first-run flag. */
  markLanguageChosen() {
    try { localStorage.setItem(FIRST_RUN_KEY, "1"); } catch { /* no-op */ }
  }

  /**
   * Initialize the language service
   */
  async init() {
    // Load available languages — use a short timeout so a Data Center
    // permission error or network hiccup never blocks the app from starting.
    // If it fails we fall back to the built-in static language list.
    const langTimeout = new Promise((resolve) =>
      setTimeout(() => resolve(null), 3000)
    );
    const loaded = await Promise.race([loadAvailableLanguages(), langTimeout]);
    this.availableLanguages = loaded || {
      en: { name: "English", code: "en", flag: "EN", enabled: true, default: true },
      th: { name: "ไทย",    code: "th", flag: "TH", enabled: true },
      zh: { name: "中文",    code: "zh", flag: "ZH", enabled: true },
      ja: { name: "日本語",  code: "ja", flag: "JA", enabled: true },
      ko: { name: "한국어",  code: "ko", flag: "KO", enabled: true },
      ru: { name: "Русский", code: "ru", flag: "RU", enabled: true },
    };

    const savedLang = localStorage.getItem(STORAGE_KEY);
    if (savedLang) {
      this.currentLang = savedLang;
    } else {
      this.currentLang = detectBrowserLanguage(this.availableLanguages);
    }

    // Load static translations for the current language
    await this.loadLanguage(this.currentLang);

    // Set <html lang> for CSS font switching
    this._applyLangAttribute(this.currentLang);

    // Initial DOM render
    this.render();
  }

  /**
   * Load translations for a language
   * @param {string} lang - Language code
   */
  async loadLanguage(lang) {
    // Load static if not cached
    if (!translationCache.hasStatic(lang)) {
      const staticTranslations = await loadStaticTranslations(lang);
      translationCache.setStatic(lang, staticTranslations);
    }

    // Load dynamic if not cached
    if (!translationCache.hasDynamic(lang)) {
      const dynamicTranslations = await loadDynamicTranslations(lang);
      translationCache.setDynamic(lang, dynamicTranslations);
    }

    // Ensure fallback language is loaded
    if (!translationCache.hasStatic("en")) {
      const enStatic = await loadStaticTranslations("en");
      translationCache.setStatic("en", enStatic);
    }
  }

  /**
   * Get translated text
   * @param {string} key - Translation key
   * @param {Object} [placeholders] - Placeholder values
   * @returns {string} Translated text
   */
  t(key, placeholders = {}) {
    const text = getWithFallback(key, this.currentLang);
    return replacePlaceholders(text, placeholders);
  }

  /**
   * Change current language
   * @param {string} lang - Language code
   */
  async setLanguage(lang) {
    if (lang === this.currentLang && !this.isFirstRun()) return;

    const previousLang = this.currentLang;
    this.currentLang = lang;

    // Save to localStorage and mark that the user has made an explicit choice.
    localStorage.setItem(STORAGE_KEY, lang);
    this.markLanguageChosen();

    // Sync to user profile if logged in
    const user = auth.currentUser;
    if (user) {
      try {
        await set(ref(db, `users/${user.uid}/language`), lang);
      } catch (error) {
        console.error("[LanguageService] Failed to sync language to profile:", error);
      }
    }

    // Load translations for the new language (cache miss is fine — it fetches once).
    await this.loadLanguage(lang);

    // Drop cached role definitions for the *previous* language so the
    // next getRole() for the new language re-fetches fresh translations.
    try {
      const { invalidateRoleCacheForLang } = await import("../services/role-cache.js");
      invalidateRoleCacheForLang(previousLang);
    } catch { /* no-op */ }

    // Set <html lang> so CSS :lang() font rules activate for the new language.
    this._applyLangAttribute(lang);

    // Re-render all data-i18n elements in the DOM.
    this.render();

    // Notify page-level listeners so they can re-subscribe entity data
    // from data-center-service with the new language.
    this.notifyListeners(lang);
  }

  /**
   * Render all translated content in DOM
   */
  render() {
    renderDOM(this.t.bind(this));
  }

  /**
   * Render translated content in a specific container
   * @param {HTMLElement} container - Container element
   */
  renderContainer(container) {
    renderDOM(this.t.bind(this), container);
  }

  /**
   * Get current language
   * @returns {string} Language code
   */
  getCurrentLanguage() {
    return this.currentLang;
  }

  /**
   * Get available languages
   * @returns {Object} Available languages
   */
  getAvailableLanguages() {
    return this.availableLanguages;
  }

  /**
   * Add language change listener
   * @param {function} callback - Callback function
   */
  addListener(callback) {
    this.listeners.push(callback);
  }

  /**
   * Remove language change listener
   * @param {function} callback - Callback function
   */
  removeListener(callback) {
    this.listeners = this.listeners.filter(l => l !== callback);
  }

  /** Set <html lang="..."> so CSS :lang() font rules activate correctly. */
  _applyLangAttribute(lang) {
    if (typeof document !== "undefined") {
      document.documentElement.lang = LANG_TAG[lang] || lang;
    }
  }

  /**
   * Notify all listeners
   * @param {string} lang - New language code
   */
  notifyListeners(lang) {

    this.listeners.forEach(callback => callback(lang));
  }
}

// Create singleton instance
export const languageService = new LanguageService();

// Expose to window for debugging/testing
if (typeof window !== 'undefined') {
  window.languageService = languageService;
}
