import { getFirebase } from "../appConfig.js";

const META_PATH = "translationMeta/languages";

const DEFAULT_LANGUAGES = {
  en: {
    code: "en",
    name: "English",
    flag: "🇺🇸",
    enabled: true,
    isSource: true,
    order: 0
  }
};

export async function getLanguages() {
  const { db, dbSdk } = await getFirebase();
  const snap = await dbSdk.get(dbSdk.ref(db, META_PATH));
  const data = snap.val() || {};

  if (!Object.keys(data).length) {
    return { ...DEFAULT_LANGUAGES };
  }

  return data;
}

export async function getTargetLanguages() {
  const all = await getLanguages();
  return Object.values(all).filter((lang) => lang.enabled && !lang.isSource);
}

export async function saveLanguage(code, data) {
  const { db, dbSdk } = await getFirebase();
  await dbSdk.set(dbSdk.ref(db, `${META_PATH}/${code}`), {
    code,
    ...data,
    updatedAt: Date.now()
  });
}

export async function deleteLanguage(code) {
  if (code === "en") throw new Error("Cannot delete source language");
  const { db, dbSdk } = await getFirebase();
  await dbSdk.remove(dbSdk.ref(db, `${META_PATH}/${code}`));
}

/**
 * Bulk-write only the `order` field for every language.
 * @param {Record<string, number>} orderMap  e.g. { en: 0, th: 1, ja: 2 }
 */
export async function saveLanguageOrder(orderMap) {
  const { db, dbSdk } = await getFirebase();
  const updates = {};
  for (const [code, order] of Object.entries(orderMap)) {
    updates[`${META_PATH}/${code}/order`] = order;
  }
  await dbSdk.update(dbSdk.ref(db), updates);
}

export async function ensureDefaultLanguages() {
  const langs = await getLanguages();

  // Assign order to any language that is missing it
  const needsOrder = Object.values(langs).some((l) => l.order === undefined || l.order === null);
  if (!langs.en || needsOrder) {
    const sorted = Object.values(langs).sort((a, b) => {
      if (a.isSource) return -1;
      if (b.isSource) return 1;
      return (a.name || "").localeCompare(b.name || "");
    });

    const orderMap = {};
    sorted.forEach((lang, i) => {
      orderMap[lang.code] = i;
    });

    // Also ensure English exists
    if (!langs.en) {
      await saveLanguage("en", DEFAULT_LANGUAGES.en);
      orderMap["en"] = 0;
    }

    await saveLanguageOrder(orderMap);
  }

  return getLanguages();
}
