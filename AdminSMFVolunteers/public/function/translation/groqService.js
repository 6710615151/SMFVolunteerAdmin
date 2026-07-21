/**
 * groqService.js
 * Wrapper around Groq Chat Completions API (OpenAI-compatible).
 *
 * Token-saving techniques:
 *  1. Short numeric aliases (k0,k1,…) replace long safeKeys in prompt.
 *  2. Minified JSON — no whitespace.
 *  3. Compact system + user message.
 *  4. Key rotation + exponential backoff on 429.
 *
 * Groq free tier: ~6,000 tokens/min on llama-3.1-8b-instant
 * Chunk of 40 short strings ≈ 400-600 tokens → well within limit.
 */

import { GROQ_MODEL } from "../appConfig.js";

const GROQ_API_URL      = "https://api.groq.com/openai/v1/chat/completions";
const INITIAL_WAIT_MS   = 10_000;   // 10 s first backoff
const MAX_BACKOFF_ROUNDS = 4;        // 10 s → 20 s → 40 s → 80 s

let _keyIndex = 0;
export function resetKeyRotation() { _keyIndex = 0; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * Translate a batch using alias keys to minimise tokens.
 *
 * @param {string[]} apiKeys
 * @param {string}   targetLangName  e.g. "Thai"
 * @param {string}   targetLangCode  e.g. "th"
 * @param {{ safeKey: string, sourceText: string }[]} items
 * @param {(msg: string) => void} [onWait]
 * @returns {Promise<Record<string, string>>}  { safeKey -> translated }
 */
export async function translateBatch(apiKeys, targetLangName, targetLangCode, items, onWait) {
  if (!items.length) return {};
  if (!apiKeys?.length) throw new Error("No Groq API keys configured. Add key(s) to GROQ_API_KEYS in appConfig.js.");

  // ── Build alias map ───────────────────────────────────────────────────────
  const aliasToKey = {};
  const inputObj   = {};
  items.forEach((item, i) => {
    const alias = `k${i}`;
    aliasToKey[alias] = item.safeKey;
    inputObj[alias]   = item.sourceText;
  });

  const inputJson = JSON.stringify(inputObj); // minified

  // ── Build messages ────────────────────────────────────────────────────────
  const messages = [
    {
      role: "system",
      content:
        `You are a professional software localization translator.\n\n` +
        `Translate every JSON string value from English to ${targetLangName} (language code: ${targetLangCode}).\n\n` +
        `Requirements:\n` +
        `- Translate every string value.\n` +
        `- Do NOT leave any English text unless it is a placeholder, code, URL, or proper noun that should remain unchanged.\n` +
        `- Do NOT modify, translate, add, remove, or reorder any JSON keys.\n` +
        `- Preserve the exact JSON structure, including nested objects and arrays.\n` +
        `- Preserve all placeholders exactly, including {name}, {count}, {0}, {1}, {{name}}, \${value}, :name, %s, %d, %1$s, %2$d.\n` +
        `- Preserve HTML tags, HTML entities, Markdown syntax, escape sequences (\\n, \\t, \\", \\\\), URLs, file paths, email addresses, and code snippets exactly.\n` +
        `- Preserve ICU MessageFormat syntax exactly.\n` +
        `- Return valid minified JSON only.\n` +
        `- Do not include explanations, comments, markdown, or code fences.`
    },
    {
      role: "user",
      content: `Translate all values to ${targetLangName}:\n${inputJson}`
    }
  ];

  // max_tokens: 4 strings × ~60 tokens each + JSON overhead
  const estimatedOutputTokens = Math.max(items.length * 60 + 100, 256);

  const body = {
    model: GROQ_MODEL,
    messages,
    temperature: 0.1,
    max_tokens: estimatedOutputTokens,
    response_format: { type: "json_object" }
  };

  // ── Call API with key rotation + backoff ──────────────────────────────────
  let backoffRound = 0;

  while (true) {
    let keysTriedThisRound = 0;

    while (keysTriedThisRound < apiKeys.length) {
      const key = apiKeys[_keyIndex % apiKeys.length];

      // ── LOG: request ──────────────────────────────────────────────────────
      console.group(`[Groq] Request → key #${(_keyIndex % apiKeys.length) + 1}`);
      console.log("URL   :", GROQ_API_URL);
      console.log("Model :", GROQ_MODEL);
      console.log("Key   :", key.slice(0, 8) + "…" + key.slice(-4));   // partial — never log full key
      console.log("Items :", items.length, `(${targetLangName})`);
      console.log("Body  :", JSON.parse(JSON.stringify(body)));          // deep clone for readability
      console.groupEnd();

      let res;
      try {
        res = await fetch(GROQ_API_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${key}`
          },
          body: JSON.stringify(body)
        });
      } catch (err) {
        throw new Error(`Network error: ${err.message}`);
      }

      // ── LOG: raw response status ──────────────────────────────────────────
      console.log(`[Groq] Response status: ${res.status} ${res.statusText}`);

      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("retry-after") || 0);
        const body429 = await res.text().catch(() => "");
        console.warn(`[Groq] 429 body:`, body429);
        console.warn(
          `[Groq] Key #${(_keyIndex % apiKeys.length) + 1} rate-limited (429).` +
          (retryAfter ? ` Retry-After: ${retryAfter}s.` : "") +
          " Rotating key…"
        );
        _keyIndex = (_keyIndex + 1) % apiKeys.length;
        keysTriedThisRound++;
        if (retryAfter > 0) await sleep(retryAfter * 1000);
        continue;
      }

      if (!res.ok) {
        const txt = await res.text().catch(() => String(res.status));
        console.error(`[Groq] Error response body:`, txt);
        throw new Error(`Groq ${res.status}: ${txt}`);
      }

      const data = await res.json();

      // ── LOG: full response ────────────────────────────────────────────────
      console.group("[Groq] Response ✓");
      console.log("Usage    :", data?.usage);
      console.log("Raw text :", data?.choices?.[0]?.message?.content?.slice(0, 300));
      console.log("Full data:", data);
      console.groupEnd();

      const parsed = parseResponse(data, targetLangName);

      // Remap aliases → safeKeys
      const result = {};
      for (const [alias, translated] of Object.entries(parsed)) {
        const safeKey = aliasToKey[alias];
        if (safeKey && typeof translated === "string") {
          result[safeKey] = translated;
        }
      }
      return result;
    }

    // All keys exhausted → exponential backoff
    backoffRound++;
    if (backoffRound > MAX_BACKOFF_ROUNDS) {
      throw new Error(
        `All ${apiKeys.length} Groq key(s) are rate-limited and max retries reached. ` +
        `Wait a minute and try again.`
      );
    }
    const waitMs  = INITIAL_WAIT_MS * Math.pow(2, backoffRound - 1);
    const waitSec = Math.round(waitMs / 1000);
    console.warn(`[Groq] Waiting ${waitSec}s (retry ${backoffRound}/${MAX_BACKOFF_ROUNDS})…`);
    onWait?.(`All keys rate-limited — waiting ${waitSec}s (retry ${backoffRound}/${MAX_BACKOFF_ROUNDS})…`);
    await sleep(waitMs);
  }
}

function parseResponse(data, langName) {
  const raw = data?.choices?.[0]?.message?.content || "";
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
  let parsed;
  try { parsed = JSON.parse(cleaned); }
  catch { throw new Error(`Invalid JSON from Groq for ${langName}:\n${cleaned.slice(0, 200)}`); }
  if (typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error(`Unexpected response shape for ${langName}`);
  return parsed;
}

/**
 * Chunk array into batches of `size` elements.
 * Default 4 — ส่งทีละ 4 strings รอ Groq ตอบก่อนแล้วค่อยส่งชุดต่อไป
 */
export function chunkArray(arr, size = 4) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
