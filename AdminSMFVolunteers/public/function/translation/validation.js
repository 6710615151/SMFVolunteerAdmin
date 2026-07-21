const PLACEHOLDER_RE = /\{(\w+)\}/g;

export function extractPlaceholders(text = "") {
  const found = new Set();
  let match;
  const re = new RegExp(PLACEHOLDER_RE.source, "g");
  while ((match = re.exec(String(text))) !== null) {
    found.add(match[1]);
  }
  return [...found];
}

export function validatePlaceholders(source = "", translation = "") {
  const sourceVars = extractPlaceholders(source);
  const translationVars = new Set(extractPlaceholders(translation));
  const missing = sourceVars.filter((v) => !translationVars.has(v));
  const extra = [...translationVars].filter((v) => !sourceVars.includes(v));

  return {
    valid: missing.length === 0,
    missing,
    extra
  };
}

export function applyPreviewPlaceholders(text = "") {
  const samples = {
    name: "Demo User",
    count: "3",
    date: "Jul 16, 2026",
    time: "10:00 AM",
    location: "Mai Khao Beach"
  };

  return String(text).replace(PLACEHOLDER_RE, (_, key) =>
    samples[key] !== undefined ? samples[key] : `{${key}}`
  );
}
