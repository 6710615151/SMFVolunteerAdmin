// ============================================================
// Placeholder Module
// Handles placeholder replacement in translated strings
// ============================================================

/**
 * Replace placeholders in a string
 * @param {string} text - Text with placeholders (e.g., "Hello {name}")
 * @param {Object} placeholders - Key-value pairs for replacement
 * @returns {string} Text with placeholders replaced
 */
export function replacePlaceholders(text, placeholders = {}) {
  if (!text) return text;
  
  return Object.keys(placeholders).reduce((result, key) => {
    const regex = new RegExp(`{${key}}`, "g");
    return result.replace(regex, placeholders[key]);
  }, text);
}
