// ============================================================
// Page Loader
// Injects the same splash animation used on index.html into any
// other page (login, complete-profile, reset-password…).
//
// Usage:
//   import { showLoader, hideLoader } from "./page-loader.js";
//
//   showLoader();           // call immediately at top of module
//   await somethingAsync();
//   hideLoader();           // call when the page is ready to show
//
// The overlay appends itself to document.body and removes itself
// on hideLoader(). Multiple showLoader() calls are safe — only one
// overlay is ever present at a time. hideLoader() is idempotent.
// ============================================================

const OVERLAY_ID = "smf-page-loader";

/**
 * Inject the loader overlay into the current page and show it.
 * Does nothing if the overlay is already present.
 */
export function showLoader() {
  if (document.getElementById(OVERLAY_ID)) return;

  const el = document.createElement("div");
  el.id = OVERLAY_ID;
  el.className = "smf-splash";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = `
    <div class="smf-splash__inner">
      <img
        class="smf-splash__logo"
        src="${_assetPath("assets/logo.png")}"
        alt="Sustainable Maikhao Foundation"
      />
      <div class="smf-splash__creatures">
        <span class="smf-splash__creature smf-splash__creature--1"><i class="fi fi-sr-fish"></i></span>
           <span class="smf-splash__creature smf-splash__creature--2"><i class="fi fi-sr-turtle"></i></span>
          <span class="smf-splash__creature smf-splash__creature--3"><i class="fi fi-sr-shell"></i></span>
        </div>
        </span>
      </div>
    </div>
  `;

  // Mount before any other content so it covers the blank page immediately.
  document.body.prepend(el);
}

/**
 * Fade out and remove the loader overlay.
 * Safe to call even if showLoader() was never called.
 */
export function hideLoader() {
  const el = document.getElementById(OVERLAY_ID);
  if (!el) return;

  el.style.transition = "opacity 0.35s ease";
  el.style.opacity = "0";
  setTimeout(() => el.remove(), 360);
}

// ---- Internal helpers ----

/**
 * Resolve an asset path relative to the HTML file that loaded this
 * script. Works whether the page lives at the root or in a sub-folder.
 */
function _assetPath(relative) {
  // Import.meta.url points to this JS file (js/page-loader.js).
  // Go one level up to reach the project root, then append the asset path.
  const base = new URL("..", import.meta.url).href;
  return base + relative;
}
