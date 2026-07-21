import { getFirebase } from "../appConfig.js";
import { getCategoryLabel, DEFAULT_CATEGORIES } from "./categoryRegistry.js";
import { getRegistry } from "./scanner.js";
import { getLanguages, getTargetLanguages } from "./languageService.js";
import { appendHistory, getRecentHistory } from "./historyService.js";
import { saveToMemory, lookupMemory } from "./translationMemory.js";

export const STATUS = {
  MISSING: "missing",
  APPROVED: "approved"
};

function translationPath(lang, safeKey) {
  return `translations/${lang}/${safeKey}`;
}

function safeKeyFromRegistryKey(registryKey) {
  return registryKey.replace(/\//g, "__");
}

export function resolveStatus(registryItem, translationItem) {
  return translationItem?.value?.trim() ? STATUS.APPROVED : STATUS.MISSING;
}

async function getAllTranslations(lang) {
  const { db, dbSdk } = await getFirebase();
  const snap = await dbSdk.get(dbSdk.ref(db, `translations/${lang}`));
  return snap.val() || {};
}

export async function getMergedItems(lang) {
  const registry = await getRegistry();
  const translations = lang ? await getAllTranslations(lang) : {};

  return registry.map((item) => {
    const safeKey = item.safeKey || safeKeyFromRegistryKey(item.registryKey);
    const trans = translations[safeKey] || {};
    const status = resolveStatus(item, trans);

    return {
      ...item,
      safeKey,
      translation: trans.value || "",
      translationStatus: status,
      updatedAt: trans.updatedAt || null,
      updatedBy: trans.updatedBy || null
    };
  });
}

export async function getStats() {
  const registry = await getRegistry();
  const languages = await getLanguages();
  const targetLangs = Object.values(languages).filter((l) => l.enabled && !l.isSource);
  const categories = new Set(registry.map((r) => r.category));

  let missing = 0;
  let approved = 0;

  for (const lang of targetLangs) {
    const translations = await getAllTranslations(lang.code);
    registry.forEach((item) => {
      const safeKey = item.safeKey || safeKeyFromRegistryKey(item.registryKey);
      const trans = translations[safeKey];
      const status = resolveStatus(item, trans);
      if (status === STATUS.MISSING) missing++;
      if (status === STATUS.APPROVED) approved++;
    });
  }

  const totalStrings = registry.length;
  const totalSlots = totalStrings * targetLangs.length;
  const completionRate = totalSlots
    ? Math.round(((totalSlots - missing) / totalSlots) * 100)
    : 100;

  return {
    totalLanguages: Object.values(languages).filter((l) => l.enabled).length,
    totalCategories: categories.size,
    totalStrings,
    missing,
    approved,
    completionRate
  };
}

export async function getLanguageProgress(langCode) {
  const items = await getMergedItems(langCode);
  const total = items.length;
  const missing = items.filter((i) => i.translationStatus === STATUS.MISSING).length;
  const completed = total - missing;
  const percent = total ? Math.round((completed / total) * 100) : 0;

  return { total, missing, completed, percent };
}

export async function getCategoryProgress(langCode) {
  const items = await getMergedItems(langCode);
  const byCategory = {};

  items.forEach((item) => {
    if (!byCategory[item.category]) {
      byCategory[item.category] = { total: 0, done: 0 };
    }
    byCategory[item.category].total++;
    if (item.translationStatus !== STATUS.MISSING) {
      byCategory[item.category].done++;
    }
  });

  return Object.entries(byCategory).map(([key, data]) => ({
    key,
    label: getCategoryLabel(DEFAULT_CATEGORIES, key),
    total: data.total,
    done: data.done,
    percent: data.total ? Math.round((data.done / data.total) * 100) : 0
  })).sort((a, b) => a.label.localeCompare(b.label));
}

export async function getRecentActivity() {
  const history = await getRecentHistory(20);
  const registry = await getRegistry();
  const registryMap = Object.fromEntries(registry.map((r) => [r.registryKey, r]));

  return history.map((h) => ({
    ...h,
    sourceText: registryMap[h.registryKey]?.sourceText || "",
    category: registryMap[h.registryKey]?.category || ""
  }));
}

export async function saveTranslation(lang, registryKey, value, editor, status = STATUS.APPROVED) {
  const { db, dbSdk, auth } = await getFirebase();
  const safeKey = safeKeyFromRegistryKey(registryKey);
  const path = translationPath(lang, safeKey);
  const ref = dbSdk.ref(db, path);

  const prevSnap = await dbSdk.get(ref);
  const prev = prevSnap.val()?.value || "";

  const payload = {
    value: value.trim(),
    status,
    updatedAt: Date.now(),
    updatedBy: editor || auth.currentUser?.email || "admin"
  };

  await dbSdk.set(ref, payload);

  const registry = (await getRegistry()).find((r) => r.registryKey === registryKey);
  if (registry?.sourceText) {
    await saveToMemory(registry.sourceText, lang, value.trim());
  }

  await appendHistory(lang, registryKey, {
    editor: payload.updatedBy,
    oldValue: prev,
    newValue: value.trim(),
    action: "save"
  });

  return payload;
}

export async function approveTranslation(lang, registryKey, editor) {
  const items = await getMergedItems(lang);
  const item = items.find((i) => i.registryKey === registryKey);
  if (!item) throw new Error("Item not found");

  return saveTranslation(lang, registryKey, item.translation || "", editor, STATUS.APPROVED);
}

export async function suggestFromMemory(sourceText, lang) {
  return lookupMemory(sourceText, lang);
}

export { getTargetLanguages, getLanguages };
