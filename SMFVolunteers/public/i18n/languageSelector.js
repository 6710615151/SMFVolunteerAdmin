// ============================================================
// Language Selector Module
// One reusable "render a language picker into this container"
// component so login, profile, and any future screen (Translation
// Center included) all share the same markup/behavior instead of
// each re-implementing it.
// ============================================================
import { languageService } from "./languageService.js";

/** Always return a consistent text flag, never emoji. */
const TEXT_FLAGS = { en:"EN", th:"TH", zh:"ZH", ja:"JA", ko:"KO", ru:"RU" };
function textFlag(code) {
  return TEXT_FLAGS[code] || (code || "").toUpperCase();
}

/**
 * Render a language selector into a container. Automatically
 * re-renders itself whenever the language changes elsewhere in the
 * app, and keeps working with any number of admin-added languages
 * with zero code changes.
 * @param {HTMLElement} container
 * @param {Object} [options]
 * @param {"pills"|"flags"} [options.variant="pills"] - "pills" shows flag+name, "flags" shows flag only (compact)
 * @param {function(string):void} [options.onChange] - called with the new language code after it's applied
 */
export function renderLanguageSelector(container, options = {}) {
  const { variant = "pills", onChange } = options;
  if (!container) return () => {};

  const paint = () => {
    const languages = languageService.getAvailableLanguages();
    const currentLang = languageService.getCurrentLanguage();

    container.innerHTML = Object.values(languages)
      .filter((lang) => lang.enabled !== false)
      .map((lang) => {
        const active = lang.code === currentLang;
        if (variant === "flags") {
          return `
            <button
              type="button"
              class="lang-pill${active ? " active" : ""}"
              style="padding:6px 12px;border-radius:8px;border:none;cursor:pointer;background:${active ? "var(--color-primary)" : "white"};color:${active ? "white" : "var(--color-body)"};"
              data-lang="${lang.code}"
              aria-pressed="${active}"
              title="${lang.name}"
            >${textFlag(lang.code)}</button>`;
        }
        return `
          <button
            type="button"
            class="lang-pill${active ? " active" : ""} btn-${active ? "primary" : "secondary"}"
            style="padding:8px 16px;font-size:14px;"
            data-lang="${lang.code}"
            aria-pressed="${active}"
          >${textFlag(lang.code)} ${lang.name}</button>`;
      })
      .join("");

    container.querySelectorAll("button[data-lang]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const lang = btn.dataset.lang;
        await languageService.setLanguage(lang);
        if (typeof onChange === "function") onChange(lang);
      });
    });
  };

  paint();

  // Keep in sync if the language changes from elsewhere (e.g. another
  // selector on the same page, or a profile sync on login).
  const listener = () => paint();
  languageService.addListener(listener);

  // Return an unsubscribe/cleanup function for callers that tear
  // their container down (e.g. SPA tab switches).
  return () => languageService.removeListener(listener);
}

let sheetOpen = false;

/**
 * Render a compact "current language" button into a container. Tapping
 * it opens a scrollable bottom sheet listing every enabled language —
 * this is the variant meant to scale to however many languages an
 * admin has added in Firebase (2 or 20, same UI, no code changes),
 * and is the recommended trigger to drop onto any page/screen.
 * @param {HTMLElement} container
 * @param {Object} [options]
 * @param {"floating"|"inline"} [options.placement="inline"] - "floating" pins it to the top-right corner of the screen
 * @param {function(string):void} [options.onChange]
 */
export function renderLanguageTrigger(container, options = {}) {
  const { placement = "inline", onChange } = options;
  if (!container) return () => {};

  const paintButton = () => {
    const languages = languageService.getAvailableLanguages();
    const current = languages[languageService.getCurrentLanguage()];
    container.innerHTML = `
      <button type="button" class="lang-trigger${placement === "floating" ? " lang-trigger--floating" : ""}" id="langTriggerBtn" aria-haspopup="true">
        <span class="lang-trigger__flag">${textFlag(languageService.getCurrentLanguage())}</span>
        <span>${current?.name || languageService.getCurrentLanguage().toUpperCase()}</span>
        <i class="fi fi-rr-angle-small-down"></i>
      </button>
    `;
    container.querySelector("#langTriggerBtn").addEventListener("click", () => openLanguageSheet({ onChange }));
  };

  paintButton();

  const listener = () => paintButton();
  languageService.addListener(listener);
  return () => languageService.removeListener(listener);
}

/**
 * Open a forced language picker that cannot be dismissed until the user
 * makes an explicit choice. Used on first launch when no language has
 * been saved yet. Calls `onChosen(lang)` after the user picks one.
 * @param {function(string):void} onChosen
 */
export function openFirstRunLanguageSheet(onChosen) {
  // Prevent stacking on top of the normal sheet.
  if (sheetOpen) return;
  sheetOpen = true;

  const sheet = document.createElement("div");
  sheet.className = "lang-sheet lang-sheet--first-run";

  // Build initial markup — title/subtitle will re-render on lang change.
  const rebuild = () => {
    const languages = languageService.getAvailableLanguages();
    const currentLang = languageService.getCurrentLanguage();
    const enabled = Object.values(languages).filter((l) => l.enabled !== false);

    const rows = enabled
      .map(
        (lang) => `
        <button type="button" class="lang-sheet__row${lang.code === currentLang ? " active" : ""}" data-lang="${lang.code}">
          <span class="flag">${textFlag(lang.code)}</span>
          <span class="name">${lang.name}</span>
          <i class="fi fi-rr-check check"></i>
        </button>`
      )
      .join("");

    sheet.innerHTML = `
      <div class="lang-sheet__card lang-sheet__card--first-run">
        <div class="lang-sheet__handle"></div>
        <div class="lang-sheet__header lang-sheet__header--first-run">
          <span class="lang-sheet__title">${languageService.t("language.firstRun.title")}</span>
        </div>
        <p class="lang-sheet__first-run-subtitle">${languageService.t("language.firstRun.subtitle")}</p>
        <div class="lang-sheet__list" id="langSheetList">${rows}</div>
        <div class="lang-sheet__first-run-footer">
          <button type="button" class="btn-primary" id="langFirstRunConfirm">
            ${languageService.t("language.firstRun.confirm")}
          </button>
        </div>
      </div>
    `;

    // Re-wire click handlers after innerHTML replace.
    sheet.querySelectorAll("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const lang = btn.dataset.lang;
        await languageService.setLanguage(lang);
        // Re-render the sheet content in the new language.
        languageService.removeListener(listener);
        rebuild();
        languageService.addListener(listener);
      });
    });

    sheet.querySelector("#langFirstRunConfirm").addEventListener("click", () => {
      languageService.markLanguageChosen();
      languageService.removeListener(listener);
      sheet.style.transition = "opacity 0.28s ease";
      sheet.style.opacity = "0";
      setTimeout(() => {
        sheet.remove();
        sheetOpen = false;
      }, 280);
      onChosen(languageService.getCurrentLanguage());
    });
  };

  const listener = () => rebuild();
  rebuild();
  languageService.addListener(listener);

  document.body.appendChild(sheet);
}

/**
 * Open the shared bottom-sheet language picker. Renders straight onto
 * `document.body` so it works the same regardless of which page/tab
 * called it and is never clipped by a parent container.
 * @param {Object} [options]
 * @param {function(string):void} [options.onChange]
 */
export function openLanguageSheet(options = {}) {
  if (sheetOpen) return;
  sheetOpen = true;

  const { onChange } = options;
  const sheet = document.createElement("div");
  sheet.className = "lang-sheet";
  sheet.innerHTML = `
    <div class="lang-sheet__backdrop" data-close></div>
    <div class="lang-sheet__card">
      <div class="lang-sheet__handle"></div>
      <div class="lang-sheet__header">
        <span class="lang-sheet__title">${languageService.t("language.select")}</span>
        <button type="button" class="lang-sheet__close" data-close aria-label="Close"><i class="fi fi-rr-cross-small"></i></button>
      </div>
      <div class="lang-sheet__list" id="langSheetList"></div>
    </div>
  `;
  document.body.appendChild(sheet);

  const close = () => {
    languageService.removeListener(listener);
    sheet.remove();
    sheetOpen = false;
  };
  sheet.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", close));

  const listEl = sheet.querySelector("#langSheetList");
  const paintList = () => {
    const languages = languageService.getAvailableLanguages();
    const currentLang = languageService.getCurrentLanguage();
    const enabled = Object.values(languages).filter((l) => l.enabled !== false);

    if (!enabled.length) {
      listEl.innerHTML = `<div class="lang-sheet__empty">No languages available.</div>`;
      return;
    }

    listEl.innerHTML = enabled
      .map(
        (lang) => `
        <button type="button" class="lang-sheet__row${lang.code === currentLang ? " active" : ""}" data-lang="${lang.code}">
          <span class="flag">${textFlag(lang.code)}</span>
          <span class="name">${lang.name}</span>
          <i class="fi fi-rr-check check"></i>
        </button>
      `
      )
      .join("");

    listEl.querySelectorAll("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const lang = btn.dataset.lang;
        await languageService.setLanguage(lang);
        if (typeof onChange === "function") onChange(lang);
        close();
      });
    });
  };

  const listener = () => paintList();
  paintList();
  languageService.addListener(listener);
}
