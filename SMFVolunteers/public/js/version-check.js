// ============================================================
// Version Check Module
// Baked-in JS version (bumped by deploy script) vs Firebase RTDB.
// Also triggers when the Service Worker detects a new version.
// ============================================================
import { dataCenterDb, initDataCenterAuth } from "../firebase/firebase-init.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// ═══════════════════════════════════════════════════════════════
// THIS LINE IS UPDATED BY bump-sw-version.ps1 ON EVERY DEPLOY.
// DO NOT EDIT MANUALLY.
const JS_VERSION = "20260721-164005";
// ═══════════════════════════════════════════════════════════════

const VERSION_PATH = "appMeta/volunteerLatestVersion";

/**
 * Fetch the latest deployed version from Firebase.
 * Returns null if the read fails (rules, network, etc.).
 */
async function getRemoteVersion() {
  try {
    await initDataCenterAuth();
    const snap = await get(ref(dataCenterDb, VERSION_PATH));
    return snap.exists() ? snap.val() : null;
  } catch {
    return null;
  }
}

/**
 * Update the SW to the latest version and reload.
 */
async function applyUpdate() {
  // Skip the waiting SW if present
  const reg = await navigator.serviceWorker?.getRegistration?.();
  if (reg?.waiting) {
    reg.waiting.postMessage({ type: "SKIP_WAITING" });
  }
  // Clear every cache
  const names = await caches.keys();
  await Promise.all(names.map((n) => caches.delete(n)));
  // Force reload
  window.location.reload();
}

/**
 * Build and show the "update available" modal.
 */
function showUpdateModal(versionLabel) {
  const overlay = document.createElement("div");
  overlay.id = "versionUpdateModal";
  overlay.innerHTML = `
    <style>
      #versionUpdateModal {
        position: fixed; inset: 0; z-index: 9999;
        display: flex; align-items: center; justify-content: center;
        padding: 24px;
        animation: vu-fade-in 0.25s ease;
      }
      #versionUpdateModal .vu-backdrop {
        position: absolute; inset: 0;
        background: rgba(0,0,0,0.5);
        backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
      }
      #versionUpdateModal .vu-card {
        position: relative; z-index: 1;
        background: var(--color-surface, #fff);
        border-radius: 20px; padding: 32px 24px 28px;
        max-width: 340px; width: 100%; text-align: center;
        box-shadow: 0 12px 40px rgba(0,0,0,0.15);
        animation: vu-slide-in 0.3s cubic-bezier(0.34,1.56,0.64,1);
      }
      #versionUpdateModal .vu-icon {
        width: 56px; height: 56px; margin: 0 auto 16px;
        border-radius: 50%;
        background: linear-gradient(135deg, var(--color-primary, #22c55e), var(--color-secondary, #38bdf8));
        display: flex; align-items: center; justify-content: center;
        color: #fff; font-size: 24px;
      }
      #versionUpdateModal h2 {
        font-family: var(--font-display); font-size: 18px; font-weight: 700;
        color: var(--color-heading, #1e293b); margin: 0 0 8px;
      }
      #versionUpdateModal p {
        font-size: 13px; color: var(--color-caption, #64748b);
        margin: 0 0 24px; line-height: 1.5;
      }
      #versionUpdateModal .vu-btn {
        width: 100%; padding: 14px; border: none; border-radius: 12px;
        font-weight: 700; font-size: 15px; cursor: pointer;
        background: linear-gradient(135deg, var(--color-primary, #22c55e), var(--color-secondary, #38bdf8));
        color: #fff;
        transition: transform 0.15s, box-shadow 0.15s;
      }
      #versionUpdateModal .vu-btn:active { transform: scale(0.97); }
      @keyframes vu-fade-in { from { opacity:0 } to { opacity:1 } }
      @keyframes vu-slide-in { from { opacity:0; transform:scale(0.9) translateY(16px) } to { opacity:1; transform:scale(1) translateY(0) } }
    </style>
    <div class="vu-backdrop"></div>
    <div class="vu-card">
      <div class="vu-icon">&#8635;</div>
      <h2>Update Available</h2>
      <p>${versionLabel ? `A new version (${versionLabel}) is ready.` : "A new version is ready."} Tap below to update.</p>
      <button class="vu-btn" id="vuUpdateBtn">Update Now</button>
    </div>
  `;
  document.body.appendChild(overlay);

  overlay.querySelector("#vuUpdateBtn").addEventListener("click", async () => {
    overlay.querySelector(".vu-btn").disabled = true;
    overlay.querySelector(".vu-btn").textContent = "Updating…";
    await applyUpdate();
  });

  overlay.querySelector(".vu-backdrop").addEventListener("click", () => overlay.remove());
}

/**
 * Compare local JS_VERSION against the remote Firebase version.
 * Shows the update modal if they differ.
 */
export async function checkForUpdate() {
  if (JS_VERSION === "unknown") return;

  const remote = await getRemoteVersion();
  if (!remote || remote === `v${JS_VERSION}` || remote === JS_VERSION) return;

  showUpdateModal(remote);
}

/**
 * Call this when the Service Worker detects an update
 * (new SW installed/activated).
 */
export function notifySwUpdate() {
  showUpdateModal(null);
}
