// ============================================================
// Fallback Module
// Handles fallback logic for missing translations
// ============================================================
import { translationCache } from "./cache.js";

const FALLBACK_LANG = "en";

/**
 * Get translation with fallback chain
 * @param {string} key - Translation key
 * @param {string} currentLang - Current language
 * @returns {string} Translated text or key
 */
export function getWithFallback(key, currentLang) {
  // 1. Static Cache (current lang)
  const staticCurrent = asString(getNestedValue(translationCache.getStatic(currentLang), key));
  if (staticCurrent) return staticCurrent;

  // 2. Dynamic Cache (current lang)
  const dynamicCurrent = asString(getNestedValue(translationCache.getDynamic(currentLang), key));
  if (dynamicCurrent) return dynamicCurrent;

  // 3. Static Cache (fallback lang)
  const staticFallback = asString(getNestedValue(translationCache.getStatic(FALLBACK_LANG), key));
  if (staticFallback) return staticFallback;

  // 4. Dynamic Cache (fallback lang)
  const dynamicFallback = asString(getNestedValue(translationCache.getDynamic(FALLBACK_LANG), key));
  if (dynamicFallback) return dynamicFallback;

  // 5. Return key
  return key;
}

/**
 * Only accept plain, non-empty strings as a valid translation.
 * Dynamic content records can be un-approved or malformed (an object like
 * { status, value } instead of a plain string) — reject those rather than
 * letting them render as "[object Object]".
 * @param {*} value
 * @returns {string|undefined}
 */
function asString(value) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * Get nested value from object using dot notation
 * @param {Object} obj - Object to search
 * @param {string} path - Path with dot notation (e.g., "login.title")
 * @returns {*} Value or undefined
 */
function getNestedValue(obj, path) {
  if (!obj || !path) return undefined;
  return path.split(".").reduce((current, part) => {
    return current && current[part] !== undefined ? current[part] : undefined;
  }, obj);
}
