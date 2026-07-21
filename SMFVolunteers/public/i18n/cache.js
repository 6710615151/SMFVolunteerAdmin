// ============================================================
// Cache Module
// Manages in-memory caches for static and dynamic translations
// ============================================================

class TranslationCache {
  constructor() {
    this.staticCache = {};
    this.dynamicCache = {};
  }

  // Static Cache
  setStatic(lang, translations) {
    this.staticCache[lang] = translations;
  }

  getStatic(lang) {
    return this.staticCache[lang] || null;
  }

  hasStatic(lang) {
    const data = this.staticCache[lang];
    // Only treat as cached if it's an object with at least one key.
    // An empty {} means the fetch failed — allow retry.
    return !!data && Object.keys(data).length > 0;
  }

  // Dynamic Cache
  setDynamic(lang, translations) {
    this.dynamicCache[lang] = translations;
  }

  getDynamic(lang) {
    return this.dynamicCache[lang] || null;
  }

  hasDynamic(lang) {
    return !!this.dynamicCache[lang];
  }

  // Clear all caches
  clear() {
    this.staticCache = {};
    this.dynamicCache = {};
  }
}

export const translationCache = new TranslationCache();
