import { getFirebase } from "./appConfig.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const VERSION_PATH = "appMeta/adminLatestVersion";

function getLocalVersion() {
  const meta = document.querySelector('meta[name="app-version"]');
  return meta?.content || "unknown";
}

async function getRemoteVersion() {
  try {
    const { db } = await getFirebase();
    const snap = await get(ref(db, VERSION_PATH));
    return snap.exists() ? snap.val() : null;
  } catch {
    return null;
  }
}

function showUpdateModal(remoteVersion) {
  return new Promise((resolve) => {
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
        <p>A new version (${remoteVersion}) is ready. Tap below to update.</p>
        <button class="vu-btn" id="vuUpdateBtn">Update Now</button>
      </div>
    `;

    document.body.appendChild(overlay);

    overlay.querySelector("#vuUpdateBtn").addEventListener("click", async () => {
      const names = await caches.keys();
      await Promise.all(names.map((n) => caches.delete(n)));
      const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
      await Promise.all(regs.map((r) => r.unregister()));
      window.location.reload();
    });

    overlay.querySelector(".vu-backdrop").addEventListener("click", () => {
      overlay.remove();
      resolve();
    });
  });
}

export async function checkForUpdate() {
  const local = getLocalVersion();
  if (local === "unknown") return;
  const remote = await getRemoteVersion();
  if (!remote || remote === local) return;
  await showUpdateModal(remote);
}
