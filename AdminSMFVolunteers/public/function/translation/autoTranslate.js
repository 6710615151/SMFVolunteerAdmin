/**
 * autoTranslate.js
 * Orchestrator: loads registry, calls Groq per language in chunks,
 * then bulk-saves results to Firebase under translations/{lang}/{safeKey}.
 *
 * API keys are read from appConfig.js (GROQ_API_KEYS array).
 * Keys are rotated automatically by groqService when a 429 is hit.
 */

import { getFirebase, getGroqApiKeys, isGroqConfigured } from "../appConfig.js";
import { getRegistry } from "./scanner.js";
import { translateBatch, chunkArray, resetKeyRotation } from "./groqService.js";
import { STATUS } from "./translationService.js";

const TRANSLATIONS_PATH = "translations";
const CHUNK_SIZE = 4;  // ส่งทีละ 4 strings รอ response แล้วค่อยส่งชุดต่อไป

async function getExistingKeys(db, dbSdk, langCode) {
  const snap = await dbSdk.get(dbSdk.ref(db, `${TRANSLATIONS_PATH}/${langCode}`));
  const data = snap.val() || {};
  const existing = new Set();
  Object.entries(data).forEach(([key, val]) => {
    if (val?.value?.trim()) existing.add(key);
  });
  return existing;
}

async function bulkSave(db, dbSdk, langCode, translationMap, editor) {
  const updates = {};
  const now = Date.now();
  Object.entries(translationMap).forEach(([safeKey, value]) => {
    if (typeof value !== "string" || !value.trim()) return;
    updates[`${TRANSLATIONS_PATH}/${langCode}/${safeKey}`] = {
      value: value.trim(),
      status: STATUS.APPROVED,
      updatedAt: now,
      updatedBy: editor,
      autoTranslated: true
    };
  });
  if (Object.keys(updates).length) {
    await dbSdk.update(dbSdk.ref(db), updates);
  }
  return Object.keys(updates).length;
}

/**
 * Main entry point.
 *
 * @param {{
 *   languages:   { code: string, name: string, flag?: string }[],
 *   onProgress:  (msg: string, detail?: { lang: string, done: number, total: number, keyIndex: number }) => void,
 *   overwrite:   boolean
 * }} options
 */
export async function runAutoTranslate({ languages, onProgress = () => {}, overwrite = false }) {
  if (!isGroqConfigured()) {
    throw new Error("No Groq API keys found. Add your key(s) to GROQ_API_KEYS in function/appConfig.js.");
  }

  const apiKeys = getGroqApiKeys();
  resetKeyRotation(); // start from key #1 for each new job

  if (!languages?.length) throw new Error("Select at least one target language.");

  const { db, dbSdk, auth } = await getFirebase();
  const editor = auth.currentUser?.email || "ai-auto-translate";

  onProgress("Loading string registry…");
  const registry = await getRegistry();

  if (!registry.length) {
    throw new Error("Registry is empty. Run a Database Scan first.");
  }

  const results = [];

  for (const lang of languages) {
    const langLabel = `${lang.flag || ""} ${lang.name} (${lang.code})`.trim();
    onProgress(`Preparing ${langLabel}…`, { lang: lang.code, done: 0, total: registry.length });

    let items = registry
      .map((r) => ({ safeKey: r.safeKey, sourceText: r.sourceText }))
      .filter((i) => i.safeKey && i.sourceText?.trim());

    const totalInRegistry = items.length;

    if (!overwrite) {
      const existingKeys = await getExistingKeys(db, dbSdk, lang.code);
      items = items.filter((i) => !existingKeys.has(i.safeKey));
      const skipped = totalInRegistry - items.length;
      console.log(`[AutoTranslate] ${langLabel}: ${skipped} already translated (skipped), ${items.length} to translate`);
    }

    if (!items.length) {
      onProgress(`${langLabel}: all ${totalInRegistry} strings already translated — skipped.`, { lang: lang.code, done: 0, total: 0 });
      results.push({ lang: lang.code, saved: 0, errors: [] });
      continue;
    }

    onProgress(`${langLabel}: translating ${items.length} strings (${totalInRegistry - items.length} already done)…`, { lang: lang.code, done: 0, total: items.length });

    const chunks = chunkArray(items, CHUNK_SIZE);
    const errors = [];
    const allTranslations = {};
    let chunksDone = 0;

    for (const chunk of chunks) {
      const chunkNum = chunksDone + 1;
      onProgress(
        `Translating ${langLabel} — batch ${chunkNum}/${chunks.length} (${chunk.length} strings)…`,
        { lang: lang.code, done: chunksDone * CHUNK_SIZE, total: items.length }
      );

      try {
        const result = await translateBatch(apiKeys, lang.name, lang.code, chunk, (waitMsg) => {
          onProgress(`⏳ ${waitMsg}`, { lang: lang.code, done: chunksDone * CHUNK_SIZE, total: items.length });
        });
        Object.assign(allTranslations, result);
      } catch (err) {
        errors.push(`Batch ${chunkNum}: ${err.message}`);
        // Continue with remaining chunks
      }

      chunksDone++;
    }

    onProgress(`Saving ${langLabel} to database…`, { lang: lang.code, done: items.length, total: items.length });

    let saved = 0;
    try {
      saved = await bulkSave(db, dbSdk, lang.code, allTranslations, editor);
    } catch (err) {
      errors.push(`Save failed: ${err.message}`);
    }

    onProgress(
      `${langLabel}: saved ${saved} translations.${errors.length ? ` (${errors.length} batch error(s))` : ""}`,
      { lang: lang.code, done: items.length, total: items.length }
    );

    results.push({ lang: lang.code, saved, errors });
  }

  return results;
}
