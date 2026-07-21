// ============================================================
// Formatter Module
// Locale-aware date/number/currency/relative-time formatting.
// Maps our internal language codes (en/th/jp/cn/...) to real
// BCP-47 locales and wraps the native Intl API so the rest of the
// app never has to think about that mapping.
// ============================================================

// Internal language code -> BCP-47 locale used by Intl.*
const LOCALE_MAP = {
  en: "en-US",
  th: "th-TH",
  jp: "ja-JP",
  cn: "zh-CN",
};

/**
 * Resolve a BCP-47 locale string for an internal language code.
 * Falls back to the code itself (Intl will fall back to a default
 * locale on its own if it's not recognized) so newly-added languages
 * still work without a code change here.
 * @param {string} lang
 * @returns {string}
 */
export function toLocale(lang) {
  return LOCALE_MAP[lang] || lang || "en-US";
}

/**
 * Format a date.
 * @param {Date|number|string} date
 * @param {string} lang - internal language code
 * @param {Intl.DateTimeFormatOptions} [options]
 */
export function formatDate(date, lang, options = { year: "numeric", month: "long", day: "numeric" }) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(toLocale(lang), options).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

/**
 * Format a time (HH:MM style, localized).
 * @param {Date|number|string} date
 * @param {string} lang
 */
export function formatTime(date, lang) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(toLocale(lang), { hour: "2-digit", minute: "2-digit" }).format(d);
  } catch {
    return d.toLocaleTimeString();
  }
}

/**
 * Format a plain number.
 * @param {number} value
 * @param {string} lang
 * @param {Intl.NumberFormatOptions} [options]
 */
export function formatNumber(value, lang, options = {}) {
  try {
    return new Intl.NumberFormat(toLocale(lang), options).format(value);
  } catch {
    return String(value);
  }
}

/**
 * Format a relative time ("3 days ago", "in 2 hours", ...).
 * @param {Date|number|string} date
 * @param {string} lang
 */
export function formatRelativeTime(date, lang) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return "";

  const diffMs = d.getTime() - Date.now();
  const diffSec = Math.round(diffMs / 1000);
  const divisions = [
    { amount: 60, unit: "second" },
    { amount: 60, unit: "minute" },
    { amount: 24, unit: "hour" },
    { amount: 7, unit: "day" },
    { amount: 4.34524, unit: "week" },
    { amount: 12, unit: "month" },
    { amount: Number.POSITIVE_INFINITY, unit: "year" },
  ];

  try {
    const rtf = new Intl.RelativeTimeFormat(toLocale(lang), { numeric: "auto" });
    let duration = diffSec;
    for (const division of divisions) {
      if (Math.abs(duration) < division.amount) {
        return rtf.format(Math.round(duration), division.unit);
      }
      duration /= division.amount;
    }
    return "";
  } catch {
    return formatDate(d, lang);
  }
}
