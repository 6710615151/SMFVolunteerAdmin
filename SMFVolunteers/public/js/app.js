// ============================================================
// App Shell Controller
// Responsibilities:
//   1. Guard the app behind Firebase Auth (redirect to login.html if signed out)
//   2. Guard behind profile completeness (redirect to complete-profile.html
//      if the user has never filled in username/name/newsletter choice)
//   3. Show splash screen briefly while auth state resolves
//   4. Route between the 4 bottom-nav tabs (no full page reloads)
// ============================================================
import { onAuthChange } from "../services/auth-service.js";
import { getProfile } from "../services/profile-service.js";
import { renderBottomNav } from "../components/bottom-nav.js";
import { languageService } from "../i18n/languageService.js";
import { checkForUpdate, notifySwUpdate } from "./version-check.js";

const splash = document.getElementById("splash");
const pageContent = document.getElementById("page-content");
const navContainer = document.getElementById("nav-container");

const PAGES = {
  home:     () => import("../pages/home.js"),
  groups:   () => import("../pages/groups.js"),
  cleanups: () => import("../pages/daily-cleanups.js"),
  events:   () => import("../pages/events.js"),
  profile:  () => import("../pages/profile.js"),
};

let currentTab = "home";
let navigating  = false;

// Each page module may export an optional `cleanup()` function that
// app.js calls before swapping it out. Pages that hold Firebase
// listeners or language-change listeners should register their
// teardown here via registerPageCleanup().
let _pageCleanup = null;

/**
 * Called by a page's render() to register a cleanup function that
 * app.js will invoke the next time navigateTo() is called, just before
 * the new page renders. This is the primary way to stop Firebase
 * listeners and language listeners when leaving a tab.
 */
export function registerPageCleanup(fn) {
  _pageCleanup = fn;
}

/**
 * Exposed so pages (e.g. profile) can request a tab switch from inside
 * the app shell (e.g. after a language change).
 */
export function navigateToTab(tabId) {
  navigateTo(tabId);
}

const MIN_SPLASH_MS = 700;
const splashStartedAt = Date.now();

let _authUnsub  = () => {};
let _shellMounted = false;

(async () => {
  await languageService.init();

  // Check for version update on load (compares JS_VERSION vs Firebase)
  checkForUpdate();

  // Listen for Service Worker updates (e.g. new deploy)
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      // SW took over — page will reload, ignore.
    });
    const swReg = await navigator.serviceWorker.getRegistration();
    if (swReg) {
      swReg.addEventListener("updatefound", () => {
        const newWorker = swReg.installing;
        if (!newWorker) return;
        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            // New SW installed but waiting — notify user
            notifySwUpdate();
          }
        });
      });
    }
  }

  _authUnsub = onAuthChange(async (user) => {
    // ── Signed out → go to login immediately, no splash delay ──
    if (!user) {
      window.location.replace("/login");
      return;
    }

    // ── Signed in → only mount the shell once ──
    if (_shellMounted) return;

    const elapsed   = Date.now() - splashStartedAt;
    const remaining = Math.max(0, MIN_SPLASH_MS - elapsed);
    await new Promise((r) => setTimeout(r, remaining));

    const profile = await getProfile(user.uid);
    if (profile?.language && profile.language !== languageService.getCurrentLanguage()) {
      await languageService.setLanguage(profile.language);
    }

    if (!profile?.profileComplete) {
      window.location.replace("/complete-profile");
      return;
    }

    _shellMounted = true;
    hideSplash();
    mountShell();
  });
})();

function hideSplash() {
  splash.style.transition = "opacity 0.3s ease";
  splash.style.opacity = "0";
  setTimeout(() => splash.remove(), 300);
}

function mountShell() {
  renderBottomNav(navContainer, currentTab, navigateTo);
  navigateTo(currentTab);
}

async function navigateTo(tabId) {
  if (!PAGES[tabId]) return;
  if (navigating && tabId === currentTab) return;

  navigating = true;
  currentTab = tabId;

  // ── Tear down the previous page before touching the DOM ──
  // This ensures Firebase listeners and language listeners registered
  // by the outgoing page are stopped before the new page starts.
  if (typeof _pageCleanup === "function") {
    try { _pageCleanup(); } catch (e) { console.warn("page cleanup error:", e); }
    _pageCleanup = null;
  }

  // Restore navbar visibility (safety net for mission-flow leaving it hidden).
  navContainer.style.display = "";

  // Update active tab indicator without re-rendering the whole navbar.
  navContainer.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });

  const module = await PAGES[tabId]();
  module.render(pageContent);
  navigating = false;
}

window.addEventListener("beforeunload", () => _authUnsub());
