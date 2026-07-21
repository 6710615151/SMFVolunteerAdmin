import { getFirebase } from "../appConfig.js";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_TRANSLATABLE_FIELDS,
  getTranslatableFields,
  isTranslatableField,
  mergeCategories
} from "./categoryRegistry.js";

const REGISTRY_PATH = "translationMeta/registry";
const CONFIG_PATH = "translationMeta/scannerConfig";

function buildContext(obj = {}, category = "") {
  const ctx = {};
  if (obj.imageUrl) ctx.imageUrl = obj.imageUrl;
  if (obj.description) ctx.description = obj.description;
  if (obj.eventDate) ctx.eventDate = obj.eventDate;
  if (obj.eventTime) ctx.eventTime = obj.eventTime;
  if (obj.location) ctx.location = obj.location;
  if (obj.meetingPlace) ctx.meetingPlace = obj.meetingPlace;
  if (obj.answer) ctx.answer = obj.answer;
  ctx.objectType = category;
  return ctx;
}

function collectFromObject(obj, basePath, category, objectId, fields, allowedFields, entries) {
  if (!obj || typeof obj !== "object") return;

  Object.entries(obj).forEach(([field, value]) => {
    if (!isTranslatableField(field, fields.includes("*") ? allowedFields : fields, value)) return;

    const sourcePath = `${basePath}/${field}`;
    entries.push({
      sourcePath,
      registryKey: sourcePath,
      sourceText: value.trim(),
      category,
      objectId,
      field,
      context: buildContext(obj, category),
      sourceUpdatedAt: Date.now()
    });
  });
}

function scanRolesTree(roles = {}, allowedFields, entries) {
  Object.entries(roles).forEach(([roleId, role]) => {
    if (!role || typeof role !== "object") return;

    collectFromObject(role, `roles/${roleId}`, "roles", roleId, ["name", "description"], allowedFields, entries);

    Object.entries(role.tutorials || {}).forEach(([tid, tutorial]) => {
      collectFromObject(
        tutorial,
        `roles/${roleId}/tutorials/${tid}`,
        "tutorials",
        tid,
        ["name", "description"],
        allowedFields,
        entries
      );
    });

    Object.entries(role.quizzes || {}).forEach(([qid, quiz]) => {
      collectFromObject(
        quiz,
        `roles/${roleId}/quizzes/${qid}`,
        "quizzes",
        qid,
        ["question", "answer"],
        allowedFields,
        entries
      );
    });

    Object.entries(role.todos || {}).forEach(([todoid, todo]) => {
      collectFromObject(
        todo,
        `roles/${roleId}/todos/${todoid}`,
        "todos",
        todoid,
        ["text"],
        allowedFields,
        entries
      );
    });
  });
}

function scanFlatCollection(data = {}, path, category, fields, allowedFields, entries) {
  Object.entries(data).forEach(([id, obj]) => {
    collectFromObject(obj, `${path}/${id}`, category, id, fields, allowedFields, entries);
  });
}

function scanUiStrings(data = {}, allowedFields, entries) {
  Object.entries(data).forEach(([key, obj]) => {
    if (typeof obj === "string" && obj.trim()) {
      entries.push({
        sourcePath: `uiStrings/${key}`,
        registryKey: `uiStrings/${key}`,
        sourceText: obj.trim(),
        category: "ui",
        objectId: key,
        field: "value",
        context: { objectType: "ui" },
        sourceUpdatedAt: Date.now()
      });
      return;
    }
    if (obj && typeof obj === "object") {
      Object.entries(obj).forEach(([field, value]) => {
        if (!isTranslatableField(field, allowedFields, value)) return;
        const sourcePath = `uiStrings/${key}/${field}`;
        entries.push({
          sourcePath,
          registryKey: sourcePath,
          sourceText: value.trim(),
          category: "ui",
          objectId: key,
          field,
          context: { objectType: "ui" },
          sourceUpdatedAt: Date.now()
        });
      });
    }
  });
}

export async function getScannerConfig() {
  const { db, dbSdk } = await getFirebase();
  const snap = await dbSdk.get(dbSdk.ref(db, CONFIG_PATH));
  const cfg = snap.val() || {};
  return {
    translatableFields: getTranslatableFields(cfg),
    categories: mergeCategories(cfg),
    lastScanAt: cfg.lastScanAt || 0
  };
}

export async function scanDatabase(onProgress) {
  const { db, dbSdk } = await getFirebase();
  const config = await getScannerConfig();
  const allowedFields = config.translatableFields;

  onProgress?.("Reading source database…");
  const rootSnap = await dbSdk.get(dbSdk.ref(db));
  const root = rootSnap.val() || {};

  const entries = [];

  scanRolesTree(root.roles || {}, allowedFields, entries);
  scanFlatCollection(root.events || {}, "events", "events", ["title", "description", "location"], allowedFields, entries);
  scanFlatCollection(root.groups || {}, "groups", "groups", ["name", "meetingPlace"], allowedFields, entries);
  scanFlatCollection(root.beachLocations || {}, "beachLocations", "beachLocations", ["name"], allowedFields, entries);
  scanFlatCollection(root.ranks || {}, "ranks", "ranks", ["name"], allowedFields, entries);
  scanUiStrings(root.uiStrings || {}, allowedFields, entries);

  onProgress?.(`Updating registry (${entries.length} strings)…`);

  const existingSnap = await dbSdk.get(dbSdk.ref(db, REGISTRY_PATH));
  const existing = existingSnap.val() || {};
  const updates = {};
  const now = Date.now();

  entries.forEach((entry) => {
    const safeKey = entry.registryKey.replace(/\//g, "__");
    const prev = existing[safeKey];

    if (prev && prev.sourceText !== entry.sourceText) {
      entry.sourceUpdatedAt = now;
      entry.previousSourceText = prev.sourceText;
    } else if (prev) {
      entry.sourceUpdatedAt = prev.sourceUpdatedAt || now;
    }

    updates[safeKey] = entry;
  });

  await dbSdk.update(dbSdk.ref(db, REGISTRY_PATH), updates);
  await dbSdk.update(dbSdk.ref(db, CONFIG_PATH), {
    translatableFields: allowedFields,
    categories: Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.key, { label: c.label, path: c.path }])),
    lastScanAt: now,
    registryVersion: (config.registryVersion || 0) + 1,
    totalStrings: entries.length
  });

  return { scanned: entries.length, updatedAt: now };
}

export async function getRegistry() {
  const { db, dbSdk } = await getFirebase();
  const snap = await dbSdk.get(dbSdk.ref(db, REGISTRY_PATH));
  const raw = snap.val() || {};

  return Object.entries(raw).map(([safeKey, item]) => ({
    ...item,
    registryKey: item.registryKey || safeKey.replace(/__/g, "/"),
    safeKey
  }));
}
