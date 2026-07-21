/**
 * geminiService.js
 * Thin wrapper around Gemini generateContent REST API.
 *
 * Token-saving techniques used here:
 *  1. Replace long safeKeys with short numeric aliases (k0,k1,…) in the
 *     prompt — both input and output become much smaller.
 *  2. Minified JSON (no whitespace).
 *  3. Compact system prompt — no repeated boilerplate per batch.
 *  4. Key rotation + exponential backoff on 429.
 */

import { GEMINI_MODEL } from "../appConfig.js";

const GEMINI_API_BASE    = "https://generativelanguage.googleapis.com/v1beta/models";
const INITIAL_WAIT_MS    = 15_000;
const MAX_BACKOFF_ROUNDS = 4;

let _keyIndex = 0;

export function resetKeyRotation() { _keyIndex = 0; }

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * Translate a batch using short aliases to minimise tokens.
 *
 * @param {string[]} apiKeys
 * @param {string}   targetLangName
 * @param {string}   targetLangCode
 * @param {{ safeKey: string, sourceText: string }[]} items
 * @param {(msg: string) => void} [onWait]
 * @returns {Promise<Record<string, string>>}  { safeKey -> translated }
 */
export async function translateBatch(apiKeys, targetLangName, targetLangCode, items, onWait) {
  if (!items.length) return {};
  if (!apiKeys?.length) throw new Error("No Gemini API keys configured.");

  // ── Step 1: build alias map ─────────────────────────────────────────────
  // { "k0": "roles__abc__name", "k1": "events__xyz__title", … }
  const aliasToKey = {};   // k0 → safeKey
  const keyToAlias = {};   // safeKey → k0

  items.forEach((item, i) => {
    const alias = `k${i}`;
    aliasToKey[alias] = item.safeKey;
    keyToAlias[item.safeKey] = alias;
  });

  // ── Step 2: build compact input JSON using aliases ──────────────────────
  // {"k0":"Beach cleanup","k1":"Register now",…}
  const inputObj = {};
  items.forEach((item) => {
    inputObj[keyToAlias[item.safeKey]] = item.sourceText;
  });
  const inputJson = JSON.stringify(inputObj); // minified — no whitespace

  // ── Step 3: compact prompt ──────────────────────────────────────────────
  const prompt =
    `Translate JSON values from English to ${targetLangName}(${targetLangCode}). ` +
    `Return ONLY minified JSON. Keep keys unchanged. ` +
    `Preserve tokens like {name},{count},%s and HTML tags as-is.\n` +
    inputJson;

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, responseMimeType: "application/json" }
  };

  // ── Step 4: call API with rotation + backoff ────────────────────────────
  let backoffRound = 0;

  while (true) {
    let keysTriedThisRound = 0;

    while (keysTriedThisRound < apiKeys.length) {
      const key = apiKeys[_keyIndex % apiKeys.length];
      const url = `${GEMINI_API_BASE}/${GEMINI_MODEL}:generateContent?key=${key}`;

      let res;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
      } catch (err) {
        throw new Error(`Network error: ${err.message}`);
      }

      if (res.status === 429) {
        console.warn(`[Gemini] Key #${(_keyIndex % apiKeys.length) + 1} rate-limited, rotating…`);
        _keyIndex = (_keyIndex + 1) % apiKeys.length;
        keysTriedThisRound++;
        continue;
      }

      if (!res.ok) {
        const txt = await res.text().catch(() => res.status);
        throw new Error(`Gemini ${res.status}: ${txt}`);
      }

      const data   = await res.json();
      const parsed = parseResponse(data, targetLangName);

      // ── Step 5: remap aliases back to safeKeys ────────────────────────
      const result = {};
      for (const [alias, translated] of Object.entries(parsed)) {
        const safeKey = aliasToKey[alias];
        if (safeKey && typeof translated === "string") {
          result[safeKey] = translated;
        }
      }
      return result;
    }

    // All keys rate-limited → backoff
    backoffRound++;
    if (backoffRound > MAX_BACKOFF_ROUNDS) {
      throw new Error(
        `All ${apiKeys.length} key(s) are rate-limited and max retries reached. ` +
        `Wait a few minutes and try again.`
      );
    }
    const waitMs  = INITIAL_WAIT_MS * Math.pow(2, backoffRound - 1);
    const waitSec = Math.round(waitMs / 1000);
    console.warn(`[Gemini] Waiting ${waitSec}s (retry ${backoffRound}/${MAX_BACKOFF_ROUNDS})…`);
    onWait?.(`All keys rate-limited — waiting ${waitSec}s (retry ${backoffRound}/${MAX_BACKOFF_ROUNDS})…`);
    await sleep(waitMs);
  }
}

function parseResponse(data, langName) {
  const raw     = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
  let parsed;
  try { parsed = JSON.parse(cleaned); }
  catch { throw new Error(`Invalid JSON from Gemini for ${langName}:\n${cleaned.slice(0, 200)}`); }
  if (typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error(`Unexpected response shape for ${langName}`);
  return parsed;
}

/**
 * Chunk an array into smaller arrays of at most `size` elements.
 * Smaller chunks = fewer tokens per request = less likely to hit limits.
 */
export function chunkArray(arr, size = 40) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
