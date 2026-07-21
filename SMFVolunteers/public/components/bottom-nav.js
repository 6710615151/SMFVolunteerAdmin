// ============================================================
// Bottom Navigation Component
// Pure UI component: renders markup + wires click → onNavigate(tabId)
// Reused by app.js — no page-specific logic lives here.
// ============================================================
import { languageService } from "../i18n/languageService.js";

const TABS = [
  {
    id: "home",
    i18nKey: "nav.home",
    icon: `<path d="M3 11.5 12 4l9 7.5" /><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9" />`,
  },
  {
    id: "groups",
    i18nKey: "nav.groups",
    icon: `<path d="M17 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1" /><circle cx="10" cy="7" r="4" /><path d="M23 20v-1a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />`,
  },
  {
    id: "cleanups",
    i18nKey: "nav.cleanups",
    icon: `<path d="M12 3v6" /><path d="M8 6l4-3 4 3" /><rect x="6" y="9" width="12" height="12" rx="2" /><path d="M9 13h6" /><path d="M9 17h6" />`,
  },
  {
    id: "events",
    i18nKey: "nav.events",
    icon: `<rect x="4" y="5" width="16" height="16" rx="2" /><path d="M8 3v4" /><path d="M16 3v4" /><path d="M4 10h16" />`,
  },
  {
    id: "profile",
    i18nKey: "nav.profile",
    icon: `<circle cx="12" cy="8" r="3.2" /><path d="M5 20c1.6-4 4.4-6 7-6s5.4 2 7 6" />`,
  },
];

/**
 * Render the bottom nav into `container`.
 * @param {HTMLElement} container
 * @param {string} activeTab - one of TABS[].id
 * @param {(tabId: string) => void} onNavigate
 */
export function renderBottomNav(container, activeTab, onNavigate) {
  container.innerHTML = `
    <nav class="bottom-nav" aria-label="เมนูหลัก">
      <svg class="bottom-nav__wave" viewBox="0 0 430 18" preserveAspectRatio="none">
        <path d="M0 18 C 80 0, 350 0, 430 18 Z" fill="rgba(255,255,255,0.85)" />
      </svg>
      <div class="bottom-nav__bar">
        ${TABS.map(
          (tab) => `
          <button class="nav-item${tab.id === activeTab ? " active" : ""}" data-tab="${tab.id}" aria-label="${languageService.t(tab.i18nKey)}">
            <span class="nav-item__pill" aria-hidden="true"></span>
            <svg viewBox="0 0 24 24" aria-hidden="true">${tab.icon}</svg>
            <span data-i18n="${tab.i18nKey}">${languageService.t(tab.i18nKey)}</span>
          </button>`
        ).join("")}
      </div>
    </nav>
  `;

  container.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => onNavigate(btn.dataset.tab));
  });
}
