import { getFirebase } from "../appConfig.js";

function historyPath(lang, registryKey) {
  const safeKey = registryKey.replace(/\//g, "__");
  return `translationHistory/${lang}/${safeKey}/entries`;
}

export async function appendHistory(lang, registryKey, entry) {
  const { db, dbSdk } = await getFirebase();
  const ref = dbSdk.ref(db, historyPath(lang, registryKey));
  await dbSdk.push(ref, {
    editor: entry.editor || "unknown",
    time: entry.time || Date.now(),
    oldValue: entry.oldValue ?? "",
    newValue: entry.newValue ?? "",
    action: entry.action || "save"
  });
}

export async function getHistory(lang, registryKey, limit = 20) {
  const { db, dbSdk } = await getFirebase();
  const snap = await dbSdk.get(dbSdk.ref(db, historyPath(lang, registryKey)));
  const entries = snap.val() || {};

  return Object.entries(entries)
    .map(([id, data]) => ({ id, ...data }))
    .sort((a, b) => (b.time || 0) - (a.time || 0))
    .slice(0, limit);
}

export async function getRecentHistory(limit = 15) {
  const { db, dbSdk } = await getFirebase();
  const snap = await dbSdk.get(dbSdk.ref(db, "translationHistory"));
  const all = snap.val() || {};
  const items = [];

  Object.entries(all).forEach(([lang, keys]) => {
    Object.entries(keys || {}).forEach(([safeKey, bucket]) => {
      Object.values(bucket?.entries || {}).forEach((entry) => {
        items.push({
          lang,
          registryKey: safeKey.replace(/__/g, "/"),
          ...entry
        });
      });
    });
  });

  return items.sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, limit);
}
