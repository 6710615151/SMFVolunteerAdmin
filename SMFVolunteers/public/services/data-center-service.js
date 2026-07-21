// ============================================================
// Data Center Service
// Realtime reads from the foundation's shared Data Center database
// (project: tutorialsmfvolunteer). This is where the Daily Beach
// Cleanups schedule and the Events feed live.
//
// Schema:
//   beachLocations/{id}: { name, createdAt }
//   beachSchedule/{day}/{am|pm}: [ beachLocationId, ... ]
//     day is one of: mon, tue, wed, thu, fri, sat, sun
//   events/{id}: { title, description, eventDate ("YYYY-MM-DD"),
//                  eventTime ("HH:MM"), location, imageUrl,
//                  imagePath, createdAt, updatedAt }
//   groups/{id}: { title, description, imageUrl, location,
//                  date ("YYYY-MM-DD"), time ("HH:MM"),
//                  status: "upcoming" | "ongoing" | "completed",
//                  createdAt,
//                  roles: {
//                    roleId: { name, capacity, todos: [ "text", ... ] }
//                  } }
//   roles/{roleId}: { name, description, updatedAt, todos, tutorials, quizzes }
//
// Translation merging:
//   Each listen* function subscribes to both the source data node and
//   translations/{lang}. When the language changes (via setLang) the
//   translations subscription is replaced with one for the new language.
//
// Nested-content translation schema (tutorials / quizzes / todos):
//   The flat key format is extended to support sub-items:
//     roles__{roleId}__tutorials__{tutorialId}__name
//     roles__{roleId}__tutorials__{tutorialId}__description
//     roles__{roleId}__quizzes__{quizId}__question
//     roles__{roleId}__todos__{todoIndex}__text
//
//   unwrapTranslations() splits on the FIRST and LAST "__" as before,
//   making the "middle" segment the compound entityId
//   (e.g. "-OxWG__tutorials__-OyABC" becomes the entityId key under
//   "roles"). A second helper mergeRoleNestedContent() then walks the
//   tutorials/quizzes/todos arrays and overlays translations per item.
// ============================================================
import { ref, onValue, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { dataCenterDb, initDataCenterAuth } from "../firebase/firebase-init.js";

// Ensure anonymous auth for Data Center reads (firebase rules require auth != null)
const authReady = initDataCenterAuth();

export const WEEK_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export const WEEK_DAY_LABELS = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

// ============================================================
// Translation merge helpers
// ============================================================

/**
 * Unwrap a flat `translations/{lang}` snapshot into a nested lookup:
 *   { category: { entityId: { field: "translatedText" } } }
 *
 * For simple top-level entities the entityId is the Firebase push-id,
 * e.g. "roles__-OxWG__name" → roles["-OxWG"]["name"].
 *
 * For nested sub-items the entityId is a compound string that contains
 * the sub-collection and item id joined by "__", e.g.
 * "roles__-OxWG__tutorials__-OyABC__name"
 *   → roles["-OxWG__tutorials__-OyABC"]["name"]
 *
 * The split rule is always: first "__" separates category, last "__"
 * separates field. Everything in between is the entityId. This is
 * backward-compatible — existing simple keys still parse identically.
 *
 * @param {Object|null} rawSnapshot
 * @returns {Object}
 */
function unwrapTranslations(rawSnapshot) {
  const nested = {};
  for (const [flatKey, record] of Object.entries(rawSnapshot || {})) {
    if (!record || record.status !== "approved" || typeof record.value !== "string") continue;

    const firstSplit = flatKey.indexOf("__");
    const lastSplit  = flatKey.lastIndexOf("__");
    if (firstSplit === -1 || lastSplit === -1 || firstSplit === lastSplit) continue;

    const category = flatKey.slice(0, firstSplit);
    const entityId  = flatKey.slice(firstSplit + 2, lastSplit);
    const field     = flatKey.slice(lastSplit + 2);

    nested[category]                  = nested[category] || {};
    nested[category][entityId]        = nested[category][entityId] || {};
    nested[category][entityId][field] = record.value;
  }
  return nested;
}

/**
 * Overlay translated top-level fields (name, description, title…) on a
 * source-language entity object. Returns a shallow copy; never mutates.
 */
function mergeTranslations(item, category, translationsForCategory) {
  if (!translationsForCategory || !item?.id) return item;
  const overrides = translationsForCategory[item.id];
  if (!overrides) return item;

  const TRANSLATABLE = {
    groups:         ["name"],
    roles:          ["name", "description"],
    events:         ["title", "description"],
    beachLocations: ["name"],
    ranks:          ["name"],
  };

  const allowed = TRANSLATABLE[category];
  if (!allowed) return item;

  const merged = { ...item };
  for (const field of allowed) {
    if (typeof overrides[field] === "string" && overrides[field].length > 0) {
      // Preserve the untranslated source value under `source{Field}` so
      // code that must match a fixed, language-independent value (e.g.
      // finding the mandatory "general volunteer" role) never breaks when
      // the visible name is translated. Only `name` is preserved for now.
      if (field === "name") merged.sourceName = item.name;
      merged[field] = overrides[field];
    }
  }
  return merged;
}

/**
 * Overlay translated text onto the tutorials, quizzes, and todos arrays
 * of a role object. Called after mergeTranslations() so the top-level
 * name/description are already translated.
 *
 * Looks for keys of the form:
 *   translationsForRoles["{roleId}__tutorials__{tutId}"]["name"]
 *   translationsForRoles["{roleId}__tutorials__{tutId}"]["description"]
 *   translationsForRoles["{roleId}__quizzes__{quizId}"]["question"]
 *   translationsForRoles["{roleId}__todos__{todoIndex}"]["text"]
 *
 * @param {Object} role   — already-merged role object (has .id, .tutorials, .quizzes, .todos)
 * @param {Object} translationsForRoles — nested["roles"] from unwrapTranslations
 * @returns {Object} shallow copy of role with translated sub-items
 */
function mergeRoleNestedContent(role, translationsForRoles) {
  if (!translationsForRoles || !role?.id) return role;

  const roleId = role.id;

  // Translate tutorials (name + description per item)
  const tutorials = (role.tutorials || []).map((tut) => {
    const key = `${roleId}__tutorials__${tut.id}`;
    const overrides = translationsForRoles[key];
    if (!overrides) return tut;
    const merged = { ...tut };
    if (typeof overrides.name === "string" && overrides.name.length > 0)
      merged.name = overrides.name;
    if (typeof overrides.description === "string" && overrides.description.length > 0)
      merged.description = overrides.description;
    return merged;
  });

  // Translate quizzes (question per item)
  const quizzes = (role.quizzes || []).map((quiz) => {
    const key = `${roleId}__quizzes__${quiz.id}`;
    const overrides = translationsForRoles[key];
    if (!overrides) return quiz;
    const merged = { ...quiz };
    if (typeof overrides.question === "string" && overrides.question.length > 0)
      merged.question = overrides.question;
    return merged;
  });

  // Translate todos (text per index — todos are strings, not objects with ids,
  // so we key by numeric index: "{roleId}__todos__{i}")
  const todos = (role.todos || []).map((text, i) => {
    const key = `${roleId}__todos__${i}`;
    const overrides = translationsForRoles[key];
    if (typeof overrides?.text === "string" && overrides.text.length > 0)
      return overrides.text;
    return text;
  });

  return { ...role, tutorials, quizzes, todos };
}

/**
 * Build a fully merged role object from raw DB data + translations.
 * Handles both top-level fields (name, description) and nested
 * sub-content (tutorials, quizzes, todos).
 */
function buildMergedRole(roleId, rawData, translationsForRoles) {
  const base = {
    id:          roleId,
    name:        rawData.name        || roleId,
    description: rawData.description || "",
    points:      rawData.points      || 0,
    updatedAt:   rawData.updatedAt   || rawData.createdAt || 0,
    todos:       toTodosArray(rawData.todos),
    tutorials:   toSortedArray(rawData.tutorials),
    quizzes:     toSortedArray(rawData.quizzes),
  };
  const topMerged = mergeTranslations(base, "roles", translationsForRoles);
  return mergeRoleNestedContent(topMerged, translationsForRoles);
}

/**
 * Subscribe to `translations/{lang}` synchronously.
 * Re-subscribes when the caller calls setLang(newLang). Race-free.
 */
function subscribeTranslations(initialLang, onTranslations) {
  let unsubFirebase = null;

  const attach = (lang) => {
    if (unsubFirebase) unsubFirebase();
    unsubFirebase = onValue(ref(dataCenterDb, `translations/${lang}`), (snap) => {
      onTranslations(unwrapTranslations(snap.exists() ? snap.val() : {}));
    });
  };

  attach(initialLang);

  return {
    setLang: (lang) => attach(lang),
    unsub: () => { if (unsubFirebase) unsubFirebase(); },
  };
}

// ============================================================
// listen* functions
// ============================================================

/**
 * Subscribe to `beachLocations` with translations merged in.
 * @param {(locations: Record<string, {name:string, createdAt:number}>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenBeachLocations(lang, callback) {
  let rawLocations    = null;
  let translations    = {};
  let gotData         = false;
  let gotTranslations = false;

  const emit = () => {
    if (!gotData || !gotTranslations) return;
    const result = {};
    for (const [id, loc] of Object.entries(rawLocations || {})) {
      const merged = mergeTranslations({ id, ...loc }, "beachLocations", translations["beachLocations"]);
      const { id: _id, ...rest } = merged;
      result[id] = rest;
    }
    callback(result);
  };

  const unsubLoc = onValue(ref(dataCenterDb, "beachLocations"), (snap) => {
    rawLocations = snap.exists() ? snap.val() : {};
    gotData = true;
    emit();
  });

  const trans = subscribeTranslations(lang, (t) => {
    translations    = t;
    gotTranslations = true;
    emit();
  });

  return {
    unsub: () => { unsubLoc(); trans.unsub(); },
    setLang: (newLang) => trans.setLang(newLang),
  };
}

/**
 * Subscribe to `beachSchedule`.
 * (No entity translations — the schedule only stores IDs.)
 * @param {(schedule: Record<string, {am?:string[], pm?:string[]}>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenBeachSchedule(callback) {
  return onValue(ref(dataCenterDb, "beachSchedule"), (snap) => {
    callback(snap.exists() ? snap.val() : {});
  });
}

/**
 * Convenience combined subscription: resolves location IDs to
 * (translated) names. Re-fires whenever schedule, locations, or
 * translations change — including on language switch.
 * @param {(week: Record<string, {am: string[], pm: string[]}>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenWeeklyCleanupSchedule(lang, callback) {
  let locations       = {};
  let schedule        = {};
  let translations    = {};
  let gotLocations    = false;
  let gotSchedule     = false;
  let gotTranslations = false;

  const emit = () => {
    if (!gotLocations || !gotSchedule || !gotTranslations) return;
    const nameById = {};
    for (const [id, loc] of Object.entries(locations)) {
      const merged = mergeTranslations({ id, ...loc }, "beachLocations", translations["beachLocations"]);
      nameById[id] = merged.name || "Unknown location";
    }
    const week = {};
    for (const day of WEEK_DAYS) {
      const daySchedule = schedule[day] || {};
      week[day] = {
        am: (daySchedule.am || []).map((id) => nameById[id] || "Unknown location"),
        pm: (daySchedule.pm || []).map((id) => nameById[id] || "Unknown location"),
      };
    }
    callback(week);
  };

  const unsubLoc = onValue(ref(dataCenterDb, "beachLocations"), (snap) => {
    locations    = snap.exists() ? snap.val() : {};
    gotLocations = true;
    emit();
  });
  const unsubSchedule = onValue(ref(dataCenterDb, "beachSchedule"), (snap) => {
    schedule    = snap.exists() ? snap.val() : {};
    gotSchedule = true;
    emit();
  });

  const trans = subscribeTranslations(lang, (t) => {
    translations    = t;
    gotTranslations = true;
    emit();
  });

  return {
    unsub: () => { unsubLoc(); unsubSchedule(); trans.unsub(); },
    setLang: (newLang) => trans.setLang(newLang),
  };
}

/**
 * Subscribe to `events` (sorted newest-first) with translations merged in.
 * @param {(events: Array<{id:string} & Record<string, any>>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenEvents(lang, callback) {
  let rawEvents       = {};
  let translations    = {};
  let gotData         = false;
  let gotTranslations = false;

  const emit = () => {
    if (!gotData || !gotTranslations) return;
    const list = Object.entries(rawEvents)
      .map(([id, data]) => mergeTranslations({ id, ...data }, "events", translations["events"]))
      .sort((a, b) => {
        const aKey = `${a.eventDate || ""} ${a.eventTime || ""}`;
        const bKey = `${b.eventDate || ""} ${b.eventTime || ""}`;
        return bKey.localeCompare(aKey);
      });
    callback(list);
  };

  const unsubEvents = onValue(ref(dataCenterDb, "events"), (snap) => {
    rawEvents = snap.exists() ? snap.val() : {};
    gotData   = true;
    emit();
  });

  const trans = subscribeTranslations(lang, (t) => {
    translations    = t;
    gotTranslations = true;
    emit();
  });

  return {
    unsub: () => { unsubEvents(); trans.unsub(); },
    setLang: (newLang) => trans.setLang(newLang),
  };
}

/**
 * Subscribe to `groups` (ongoing → upcoming → completed, newest-first
 * within each bucket) with translations merged in.
 * @param {(groups: Array<{id:string} & Record<string, any>>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenGroups(lang, callback) {
  let rawGroups       = {};
  let translations    = {};
  let gotData         = false;
  let gotTranslations = false;

  const emit = () => {
    if (!gotData || !gotTranslations) return;
    const list = Object.entries(rawGroups).map(([id, data]) => {
      const base = {
        id,
        ...data,
        name:          data.name         || data.title    || "Untitled group",
        meetingDate:   data.meetingDate   || data.date     || null,
        meetingTime:   data.meetingTime   || data.time     || null,
        meetingPlace:  data.meetingPlace  || data.location || null,
        requiredRoles: data.requiredRoles || data.roles    || {},
        status:        data.status        || "upcoming",
        visibility:    data.visibility    || "public",
        password:      data.password      || null,
      };
      return mergeTranslations(base, "groups", translations["groups"]);
    });
    const STATUS_ORDER = { ongoing: 0, upcoming: 1, completed: 2 };
    list.sort((a, b) => {
      const statusDiff = (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3);
      if (statusDiff !== 0) return statusDiff;
      const aKey = a.createdAt || `${a.meetingDate || ""} ${a.meetingTime || ""}`;
      const bKey = b.createdAt || `${b.meetingDate || ""} ${b.meetingTime || ""}`;
      return bKey > aKey ? 1 : bKey < aKey ? -1 : 0;
    });
    callback(list);
  };

  const unsubGroups = onValue(ref(dataCenterDb, "groups"), (snap) => {
    rawGroups = snap.exists() ? snap.val() : {};
    gotData   = true;
    emit();
  });

  const trans = subscribeTranslations(lang, (t) => {
    translations    = t;
    gotTranslations = true;
    emit();
  });

  return {
    unsub: () => { unsubGroups(); trans.unsub(); },
    setLang: (newLang) => trans.setLang(newLang),
  };
}

/**
 * Subscribe to the whole `roles` collection with translations merged in.
 * Uses buildMergedRole so nested tutorial/quiz/todo content is also
 * translated, not just the top-level name and description.
 * @param {(roles: Record<string, any>) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenRoles(lang, callback) {
  let rawRoles        = {};
  let translations    = {};
  let gotData         = false;
  let gotTranslations = false;

  const emit = () => {
    if (!gotData || !gotTranslations) return;
    const result = {};
    for (const [id, data] of Object.entries(rawRoles)) {
      result[id] = buildMergedRole(id, data, translations["roles"]);
    }
    callback(result);
  };

  const unsubRoles = onValue(ref(dataCenterDb, "roles"), (snap) => {
    rawRoles = snap.exists() ? snap.val() : {};
    gotData  = true;
    emit();
  });

  const trans = subscribeTranslations(lang, (t) => {
    translations    = t;
    gotTranslations = true;
    emit();
  });

  return {
    unsub: () => { unsubRoles(); trans.unsub(); },
    setLang: (newLang) => trans.setLang(newLang),
  };
}

/**
 * Subscribe to one role's definition with name/description translated.
 * @param {string} roleId
 * @param {(role: {id:string, name:string, description?:string, todos:string[], tutorials:Array, quizzes:Array} | null) => void} callback
 * @returns {() => void} unsubscribe
 */
export function listenRole(lang, roleId, callback) {
  let rawRole         = null;
  let translations    = {};
  let gotData         = false;
  let gotTranslations = false;

  const emit = () => {
    if (!gotData || !gotTranslations) return;
    if (rawRole === null) { callback(null); return; }
    callback(buildMergedRole(roleId, rawRole, translations["roles"]));
  };

  const unsubRole = onValue(ref(dataCenterDb, `roles/${roleId}`), (snap) => {
    rawRole = snap.exists() ? snap.val() : null;
    gotData = true;
    emit();
  });

  const trans = subscribeTranslations(lang, (t) => {
    translations    = t;
    gotTranslations = true;
    emit();
  });

  return {
    unsub: () => { unsubRole(); trans.unsub(); },
    setLang: (newLang) => trans.setLang(newLang),
  };
}

/**
 * One-shot fetch of a role with name/description translated for the
 * current language.
 * @param {string} roleId
 * @returns {Promise<{id:string, name:string, description?:string, todos:string[], tutorials:Array, quizzes:Array} | null>}
 */
export async function getRole(lang, roleId) {
  // Wait for anonymous auth before making one-shot reads (onValue handles
  // auth retries automatically, but get() does not).
  await authReady;
  const { cachedGetRole } = await import("./role-cache.js");
  return cachedGetRole(roleId, lang, async () => {
    const [roleSnap, transSnap] = await Promise.all([
      get(ref(dataCenterDb, `roles/${roleId}`)),
      get(ref(dataCenterDb, `translations/${lang}`)),
    ]);

    if (!roleSnap.exists()) return null;
    const translations = unwrapTranslations(transSnap.exists() ? transSnap.val() : {});
    return buildMergedRole(roleId, roleSnap.val(), translations["roles"]);
  });
}

/**
 * Subscribe to `ranks` with translations merged in.
 * @param {string} lang - Language code for translations
 * @param {(ranks: Record<string, {name:string, minScore:number, iconUrl?:string, order?:number}>) => void} callback
 * @returns {{ unsub: () => void, setLang: (lang: string) => void }}
 */
export function listenRanks(lang, callback) {
  let rawRanks       = {};
  let translations   = {};
  let gotData        = false;
  let gotTranslations = false;

  const emit = () => {
    if (!gotData || !gotTranslations) return;
    const result = {};
    for (const [id, rank] of Object.entries(rawRanks || {})) {
      const merged = mergeTranslations({ id, ...rank }, "ranks", translations["ranks"]);
      result[id] = merged;
    }
    callback(result);
  };

  const unsubRanks = onValue(ref(dataCenterDb, "ranks"), (snap) => {
    rawRanks = snap.exists() ? snap.val() : {};
    gotData = true;
    emit();
  });

  const trans = subscribeTranslations(lang, (t) => {
    translations    = t;
    gotTranslations = true;
    emit();
  });

  return {
    unsub: () => { unsubRanks(); trans.unsub(); },
    setLang: (newLang) => trans.setLang(newLang),
  };
}

// ============================================================
// Internal helpers
// ============================================================

function toSortedArray(map) {
  return Object.entries(map || {})
    .map(([id, data]) => ({ id, ...data }))
    .sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) {
        return a.order - b.order;
      }
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
}

/**
 * Normalize a role's `todos` field into a plain string array in stable
 * order. Handles every shape the admin panel might have written:
 *   - plain array of strings:  ["text", ...]
 *   - plain array of objects:  [{ text: "..." }, ...]
 *   - id-keyed map of strings: { id: "text", ... }
 *   - id-keyed map of objects: { id: { text: "...", createdAt }, ... }
 */
function toTodosArray(todos) {
  if (!todos) return [];
  const toText = (item) => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") return item.text || item.title || item.name || "";
    return String(item ?? "");
  };

  if (Array.isArray(todos)) return todos.map(toText);

  return Object.entries(todos)
    .map(([id, data]) => ({ id, data }))
    .sort((a, b) => (a.data?.createdAt || 0) - (b.data?.createdAt || 0))
    .map((entry) => toText(entry.data));
}
