import { getFirebase } from "../appConfig.js";

function normalize(text = "") {
  return String(text).trim().toLowerCase().replace(/\s+/g, " ");
}

function hashKey(text) {
  const normalized = normalize(text);
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash << 5) - hash + normalized.charCodeAt(i);
    hash |= 0;
  }
  return `h${Math.abs(hash)}`;
}

export async function lookupMemory(sourceText, lang) {
  if (!sourceText?.trim() || !lang) return null;
  const { db, dbSdk } = await getFirebase();
  const key = hashKey(sourceText);
  const snap = await dbSdk.get(dbSdk.ref(db, `translationMemory/${key}/${lang}`));
  return snap.val() || null;
}

export async function saveToMemory(sourceText, lang, translation) {
  if (!sourceText?.trim() || !translation?.trim() || !lang) return;
  const { db, dbSdk } = await getFirebase();
  const key = hashKey(sourceText);
  await dbSdk.set(dbSdk.ref(db, `translationMemory/${key}/${lang}`), {
    value: translation,
    sourceText: normalize(sourceText),
    lastUsed: Date.now()
  });
}
