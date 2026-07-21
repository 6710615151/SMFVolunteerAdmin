// ============================================================
// Device Guard
// Redirects non-mobile visitors to not-phone.html.
//
// "Mobile" = touch device with a narrow viewport (≤ 768 px).
// The UA check catches most bots and old browsers that don't
// expose touch APIs; the width check handles tablets that lie
// in their UA string.
//
// Import this as the FIRST script on every entry-point HTML
// (index.html, login.html, complete-profile.html, etc.) so the
// redirect fires before any other JS loads.
//
// Usage (inside a <script type="module"> tag):
//   import "./js/device-guard.js";
// ============================================================

import { isEnabled } from "./feature-flags.js";

(function guardDevice() {
  // Feature flag off — skip the guard entirely.
  if (!isEnabled("NO_PHONE")) return;

  // Already on the not-phone page — do nothing.
  if (window.location.pathname.endsWith("/not-phone")) return;

  // Allow forcing the app on desktop for testing: append ?desktop=1
  // (e.g. https://smfvolunteers-th.web.app/?desktop=1).
  if (/[?&]desktop=1\b/.test(window.location.search)) return;

  const ua = navigator.userAgent || "";

  // True if the UA string contains a known mobile/tablet keyword.
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua);

  // True if the viewport is narrow enough to be a phone or small tablet.
  const narrowViewport = window.innerWidth <= 768;

  // True if the device supports touch (rules out desktop browsers even
  // when emulating mobile via DevTools).
  const hasTouch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;

  // Allow access only when at least two of the three signals agree.
  // This avoids false-positives (e.g. a touch-screen laptop) and
  // false-negatives (e.g. a tablet with a wide viewport).
  const mobileScore = (mobileUA ? 1 : 0) + (narrowViewport ? 1 : 0) + (hasTouch ? 1 : 0);

  if (mobileScore < 2) {
    // Redirect to the not-phone page served from the site root.
    // Use origin + a single "/not-phone" so we never produce a
    // double-slash path like "//not-phone" on pages such as /login.
    window.location.replace(window.location.origin + "/not-phone");
  }
})();
