// ============================================================
// Role Cache
// `getRole()` is called every time a volunteer opens a group /
// role (mission-flow) AND by home.js to check training status.
// Without caching, switching language or re-entering a group
// re-fetches the entire role definition (tutorials + quizzes +
// todos) from the Data Center on every single entry — a visible
// delay right at the moment the tutorial should appear.
//
// This module caches each role by `${roleId}::${lang}` with a
// short TTL so:
//   1. Re-opening the same role (same language) is instant.
//   2. A background refresh keeps the data fresh without blocking UI.
//   3. Changing language invalidates only the stale lang entries.
// ============================================================

const TTL_MS = 5 * 60 * 1000; // 5 minutes

/** Map<cacheKey, { value, expires }> */
const _cache = new Map();

/** Keys that are currently being fetched (dedupes concurrent calls). */
const _inflight = new Map();

function cacheKey(roleId, lang) {
  return `${roleId}::${lang || "en"}`;
}

/**
 * Get a role, served from cache when fresh.
 * @param {string} roleId
 * @param {string} lang
 * @param {() => Promise<any>} fetcher - the real fetch (from data-center-service)
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<any>}
 */
export async function cachedGetRole(roleId, lang, fetcher, opts = {}) {
  const key = cacheKey(roleId, lang);
  const now = Date.now();

  // 1. Fresh cache hit — return immediately (instant tutorial open).
  const hit = _cache.get(key);
  if (!opts.force && hit && hit.expires > now) {
    return hit.value;
  }

  // 2. Another caller is already fetching this exact role+lang — share it.
  const inflight = _inflight.get(key);
  if (inflight) return inflight;

  // 3. Fetch, cache the result, and share the promise so concurrent
  //    callers don't each open their own network request.
  const promise = (async () => {
    try {
      const value = await fetcher();
      _cache.set(key, { value, expires: Date.now() + TTL_MS });
      return value;
    } finally {
      _inflight.delete(key);
    }
  })();

  _inflight.set(key, promise);
  return promise;
}

/**
 * Invalidate cache entries for one role (any language) or, when
 * roleId is omitted, everything. Called when role content is updated
 * or the language changes.
 * @param {string} [roleId]
 */
export function invalidateRoleCache(roleId) {
  if (!roleId) {
    _cache.clear();
    return;
  }
  for (const key of _cache.keys()) {
    if (key.startsWith(`${roleId}::`)) _cache.delete(key);
  }
}

/** Drop only the entries belonging to a specific language. */
export function invalidateRoleCacheForLang(lang) {
  const suffix = `::${lang || "en"}`;
  for (const key of _cache.keys()) {
    if (key.endsWith(suffix)) _cache.delete(key);
  }
}
