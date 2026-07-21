// ============================================================
// Validator Module
// Compares a language's translations against the English baseline
// to report missing keys. Used by the Translation Center to show
// completion status per language/category, and can be used as a
// sanity check for static JSON files too.
// ============================================================

/**
 * Flatten a nested object into dot-notation keys.
 * @param {Object} obj
 * @param {string} [prefix]
 * @returns {Object<string,string>}
 */
export function flatten(obj, prefix = "") {
  const out = {};
  if (!obj || typeof obj !== "object") return out;
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      Object.assign(out, flatten(value, path));
    } else {
      out[path] = value;
    }
  }
  return out;
}

/**
 * Compare a translation object against the English baseline.
 * @param {Object} baseline - The `en` translation object (static or dynamic)
 * @param {Object} target - The translation object being validated
 * @returns {{ total:number, translated:number, missing:string[], percent:number }}
 */
export function validateCompleteness(baseline, target) {
  const flatBaseline = flatten(baseline);
  const flatTarget = flatten(target);

  const keys = Object.keys(flatBaseline);
  const missing = keys.filter((key) => {
    const value = flatTarget[key];
    return value === undefined || value === null || String(value).trim() === "";
  });

  const total = keys.length;
  const translated = total - missing.length;
  const percent = total === 0 ? 100 : Math.round((translated / total) * 100);

  return { total, translated, missing, percent };
}

/**
 * Validate a single translation string. Empty/whitespace-only text is
 * treated as "not translated" so it can never be saved as a fallback
 * for blank text (per the "never display blank text" rule).
 * @param {string} value
 * @returns {boolean}
 */
export function isValidTranslation(value) {
  return typeof value === "string" && value.trim().length > 0;
}
