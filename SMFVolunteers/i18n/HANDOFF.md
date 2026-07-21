# i18n Handoff — Maikhao App

Context for whoever (human or AI) continues this work. Everything below
was verified against a real Data Center database export
(`datacenter__2_.json`), not assumed from the code alone — if you change
anything Firebase-path-related, re-check against a fresh export first.

## ✅ Already fixed

### Core translation pipeline
- **`i18n/dynamicLoader.js`** — was reading `translation/languages` and
  `translation/translations/{lang}` (wrong root — that path doesn't
  exist). Real paths are `translationMeta/languages` and
  `translations/{lang}`. Also added `unwrapApprovedRecords()` so the
  raw `{status, value, updatedAt, updatedBy}` records get reshaped into
  a nested `{category: {entityId: {field: "text"}}}` object — only
  `status === "approved"` entries surface, so an unreviewed edit can't
  leak into the UI.
- **`i18n/staticLoader.js`** — maps language codes to their actual
  on-disk filenames (`ja` → `jp.json`, `zh` → `cn.json`) and caches
  fetched files in `localStorage` (versioned key, bump `CACHE_VERSION`
  to invalidate).
- **`i18n/fallback.js`** — `getWithFallback()` now only accepts
  non-empty strings; anything else (an object, `undefined`) is treated
  as "not translated" instead of rendering as `[object Object]`.
- **`i18n/languageService.js`** — language selection now writes to
  `users/{uid}/language` (flat), matching what `profile-service.js`
  actually reads. It previously wrote to `users/{uid}/profile/language`
  (nested), which nothing ever read back — **this was the direct cause
  of "pick Thai, navigate away, come back and it's English again."**
- **`services/profile-service.js`** — `saveProfile()` does a full
  `set()` overwrite of `users/{uid}`. It now carries forward
  `existing.language` so completing/editing your profile doesn't wipe
  out your language choice.

### Translation Center (admin)
- **`services/translation-service.js`** — fully rewritten against the
  real schema (see below). Public function signatures are unchanged
  (`listenLanguages`, `upsertLanguage`, `setLanguageEnabled`,
  `listenCategoryTranslations`, `saveTranslation`,
  `getMemorySuggestion`, `getRecentHistory`), so `js/translation-center.js`
  needed **no changes**. Admin saves are written as `status: "approved"`
  immediately (no separate approve step exists in this UI).

### Pages wired to the translation system
- **`pages/home.js`** — fully wired (list screen, password prompt,
  role picker, role hub). ~35 new keys under `home.*` in
  `i18n/static/en.json` and `i18n/static/th.json`.
- **`pages/events.js`** — fully wired. New keys under `events.*`.
- **`pages/daily-cleanups.js`** — fully wired. New keys under
  `dailyCleanups.*`, including `dailyCleanups.days.{mon..sun}` (used
  instead of the old hardcoded `WEEK_DAY_LABELS` import from
  `data-center-service.js`, which is no longer imported here).
- **`pages/mission-flow.js`** — fully wired (tutorials, quiz, quiz
  results, checklist, photo upload, done screen, shared topbar). New
  keys under `missionFlow.*`. `STAGE_LABEL` was converted from a
  plain object to one with getters so `t()` re-evaluates on every
  access rather than being cached at module-load time (before any
  language is loaded).

All three validated: `node --check` passes on all three files, and
every `t("...")` key used across them resolves in both
`i18n/static/en.json` and `i18n/static/th.json` (checked
programmatically, not just spot-checked).

**Known trade-off:** in `mission-flow.js`'s quiz-results screen, the
score line (`"You got X out of Y right"`) lost its `<strong>` bold
around the numbers — the original had `<strong>` wrapping only the
numbers mid-sentence, which doesn't survive a placeholder-based
translated string cleanly. Cosmetic only, not a functional bug; flagging
in case someone wants to restore the emphasis with a different
placeholder split (e.g. separate before/after keys).

## ❌ Not done yet

Nothing outstanding from the original "not done" list — all three
pages above are wired. Anything found after this point is new scope,
not a leftover from this handoff.

If picking up further i18n work elsewhere in the app,
**follow the `pages/home.js` pattern exactly:**
1. `import { languageService } from "../i18n/languageService.js";` then
   `const t = languageService.t.bind(languageService);`
2. Replace every hardcoded UI string with `t("pagename.keyName")`.
   Use `{placeholder}` syntax for interpolation (see
   `i18n/placeholder.js`) — e.g. `t("home.spotsLeft", { remaining, total })`.
3. Add every new key to **both** `i18n/static/en.json` and
   `i18n/static/th.json` (Thai must be a real translation, not a
   placeholder). Do **not** add the keys to `jp.json`/`cn.json` unless
   you're actually translating them — the fallback chain in
   `fallback.js` already falls through to English automatically for any
   language missing a key, which is the desired behavior per the
   original bug report.
4. Grep the finished file for stray hardcoded strings before calling it
   done: `grep -n '"[A-Z][a-z].*"' pages/X.js | grep -v 't("'`
5. `node --check pages/X.js` and validate the JSON files with
   `python3 -c "import json; json.load(open('i18n/static/en.json'))"`
   before considering it finished.

### Known limitation to flag, not necessarily fix
Language switching on `pages/home.js` (and any page following this
pattern) only re-renders on next navigation, not live mid-screen —
these pages build raw HTML strings (`container.innerHTML = ...`)
rather than going through `domRenderer.js`'s `data-i18n` attribute
system that `bottom-nav.js`/`profile.js` use. That's consistent with
how the app already behaved before any of these fixes, but worth
knowing if "language doesn't update instantly on this screen" comes up
again as a bug report.

## Real Data Center schema (verified against export)

```
translationMeta/
  languages/{code}     -> { code, name, flag, enabled, isSource, updatedAt }
  registry/{flatKey}   -> { category, objectId, field, registryKey,
                            sourcePath, sourceText, sourceUpdatedAt, context }
translations/
  {lang}/{flatKey}      -> { value, status, updatedAt, updatedBy }
translationHistory/
  {lang}/{flatKey}/entries/{pushId} -> { action, editor, oldValue, newValue, time }
translationMemory/
  {sourceHash}/{lang}   -> { value, sourceText, lastUsed }
```

`flatKey` = `` `${category}__${objectId}__${field}` `` (double
underscore joined, e.g. `roles__-OxWGboTIn5CDiW63Zrw__description`) —
it's a literal Firebase key, not a nested path. `status` seen in the
real data so far: `"approved"` only (no `"pending"` example existed in
the export, but the field exists and admin code should keep treating
anything non-`"approved"` as not-yet-visible).

`users/{uid}` is flat — `{ username, name, email, facebook, instagram,
phone, avatarUrl, newsletterOptIn, profileComplete, createdAt,
updatedAt, language }`. There is no `users/{uid}/profile/...` nesting
anywhere in the real schema — if you see code writing/reading a nested
`profile` object under `users/{uid}`, that's the same class of bug
already fixed once in `languageService.js`.
