import Role from "./manageRole.js";
import Group from "./manageGroup.js";
import EventManager from "./event.js";
import BeachSchedule from "./beach.js";
import MonsoonSchedule from "./monsoon.js";
import { getFirebase, getClientFirebase, isClientFirebaseConfigured, isAllowedEmail, setSuperAdmin } from "./appConfig.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import Home from "./home.js";
import Users from "./users.js";
import TranslationDashboard from "./translation/dashboard.js";
import RankManager from "./manageRank.js";
import { checkForUpdate } from "./version-check.js";

const Router = (() => {
    const PAGE_MAP = {
        home: "./pages/home.html",
        group: "./pages/group.html",
        manageRole: "./pages/manageRole.html",
        event: "./pages/manageEvent.html",
        beach: "./pages/beach.html",
        monsoon: "./pages/monsoon.html",
        users: "./pages/users.html",
        translation: "./pages/translationDashboard.html",
        rank: "./pages/manageRank.html"
    };

    const PAGE_INIT = {
        home: async () => { 
            await Home.init();
        },

        manageRole: async () => {
            await Role.init();
        },

        group: async () => {
            await Group.init();
        },

        event: async () => {
            await EventManager.init();
        },

        beach: async () => {
            await BeachSchedule.init();
        },

        monsoon: async () => {
            await MonsoonSchedule.init();
        },

        users: async () => {
            await Users.init();
        },

        translation: async () => {
            await TranslationDashboard.init();
        },

        rank: async () => {
            await RankManager.init();
        }
    };

    const PAGE_DESTROY = {
        event: () => EventManager.destroy?.(),
        manageRole: () => Role.destroy?.(),
        beach: () => BeachSchedule.destroy?.(),
        monsoon: () => MonsoonSchedule.destroy?.(),
        users: () => Users.destroy?.(),
        home: () => Home.destroy?.(),
        translation: () => TranslationDashboard.destroy?.(),
        rank: () => RankManager.destroy?.()
    };

    let currentPage = null;

    const getCanvas = () => document.getElementById("canvasContent");
    const getLoader = () => document.getElementById("canvasLoader");

    function transitionOut() {
        const canvas = getCanvas();
        if (!canvas) return Promise.resolve();

        return new Promise((resolve) => {
            canvas.style.transition = "all 0.35s cubic-bezier(0.4, 0, 0.2, 1)";
            canvas.style.opacity = "0";
            canvas.style.transform = "translateY(20px) scale(0.98)";
            canvas.style.filter = "blur(6px)";

            setTimeout(resolve, 300);
        });
    }

    function transitionIn() {
        const canvas = getCanvas();
        if (!canvas) return;

        canvas.style.transition = "none";
        canvas.style.opacity = "0";
        canvas.style.transform = "translateY(20px) scale(0.98)";
        canvas.style.filter = "blur(6px)";

        requestAnimationFrame(() => {
            canvas.style.transition = "all 0.45s cubic-bezier(0.22, 1, 0.36, 1)";
            canvas.style.opacity = "1";
            canvas.style.transform = "translateY(0) scale(1)";
            canvas.style.filter = "blur(0)";
        });
    }

    async function loadPage(pageName) {
        const url = PAGE_MAP[pageName];
        const response = await fetch(url);

        if (!response.ok) {
            throw new Error(`Failed to load ${url} (${response.status})`);
        }

        return response.text();
    }

    function render(html) {
        const canvas = getCanvas();
        if (canvas) {
            canvas.innerHTML = html;
        }
    }

    function setActiveNav(pageName) {
        document.querySelectorAll(".nav__link").forEach((link) => {
            link.classList.toggle("active", link.dataset.page === pageName);
        });
    }

    function showLoader() {
        const loader = getLoader();
        if (loader) loader.style.display = "flex";
    }

    function hideLoader() {
        const loader = getLoader();
        if (loader) loader.style.display = "none";
    }

    function handleError(error) {
        console.error("[Router]", error);

        const canvas = getCanvas();
        if (!canvas) return;

        canvas.innerHTML = `
      <div style="padding:80px;text-align:center;color:gray">
        <p style="font-size:20px">Error</p>
        <p>Something went wrong while loading this page.</p>
      </div>
    `;
    }

    async function navigate(pageName) {
        if (!PAGE_MAP[pageName]) {
            console.warn(`Page "${pageName}" not found. Redirecting to home.`);
            pageName = "home";
        }

        // ออกจากหน้าเดิม ให้ปิด Firebase listener ของหน้านั้น
        if (currentPage && currentPage !== pageName) {
            PAGE_DESTROY[currentPage]?.();
        }

        setActiveNav(pageName);
        showLoader();

        try {
            await transitionOut();

            const html = await loadPage(pageName);
            render(html);

            transitionIn();

            // รอ init ของหน้าปัจจุบัน เช่น Firebase ของ Manage Role
            await PAGE_INIT[pageName]?.();

            currentPage = pageName;
            window.scrollTo({ top: 0, behavior: "smooth" });

            console.log(`Loaded page: ${pageName}`);
        } catch (error) {
            handleError(error);
        } finally {
            hideLoader();
        }
    }

    function bindLinks() {
        document.addEventListener("click", (event) => {
            const pageLink = event.target.closest("[data-page]");
            if (!pageLink) return;

            event.preventDefault();
            navigate(pageLink.dataset.page);
        });

        document.addEventListener("click", (event) => {
            const externalLink = event.target.closest("[data-link]");
            if (!externalLink) return;

            window.open(
                externalLink.dataset.link,
                "_blank",
                "noopener,noreferrer"
            );
        });
    }

    function init() {
        bindLinks();
        navigate("event");
    }

    return {
        init,
        navigate
    };
})();

/* ── Auth guard: บล็อกไม่ให้เข้า dashboard ถ้ายังไม่ login
      หรือ email ไม่อยู่ใน domain บริษัทที่อนุญาต ─────────────── */
async function waitForAuth() {
    let user;

    // 1. Initialize Firebase App + Auth (no DB yet)
    const { auth } = await getFirebase(false);

    if (!auth) {
        console.error("[waitForAuth] Firebase auth not available");
        window.location.replace("./auth.html");
        return;
    }

    // 2. Resolve auth state (either from cache or onAuthStateChanged)
    const cached = auth.currentUser;
    if (cached) {
        await cached.getIdToken();
        user = cached;
    } else {
        await new Promise((resolve) => {
            const timer = setTimeout(() => {
                const fallback = auth.currentUser;
                if (fallback) {
                    resolve(fallback);
                } else {
                    window.location.replace("./auth.html");
                    resolve();
                }
            }, 3000);
            const unsubscribe = onAuthStateChanged(auth, (u) => {
                if (!u) return;
                clearTimeout(timer);
                unsubscribe();
                resolve(u);
            });
        });
        user = auth.currentUser;
        if (!user) return;
        await user.getIdToken();
    }

    // 3. Verify email domain
    const allowed = await isAllowedEmail(user.email);
    if (!allowed) {
        await signOut(auth);
        window.location.replace("./auth.html");
        return;
    }

    // 4. Eagerly initialize both databases so the DB SDK has the auth token
    await getFirebase();
    if (isClientFirebaseConfigured()) {
        try { await getClientFirebase(); } catch (_) {}
    }

    // 5. Ensure this admin user is set as super admin in the admin DB
    try {
        await setSuperAdmin(user.uid);
    } catch (e) {
        console.warn("[waitForAuth] setSuperAdmin failed:", e);
    }

    return user;
}

async function guardAndStart() {
    try {
        const user = await waitForAuth();
        if (!user) return;
        const { auth } = await getFirebase(false);
        Router.init();

        const emailEl = document.getElementById("navUserEmail");
        const avatarEl = document.getElementById("navUserAvatar");
        if (emailEl) emailEl.textContent = user.displayName || user.email;
        if (avatarEl) avatarEl.textContent = (user.displayName || user.email || "A").charAt(0).toUpperCase();

        const logoutLink = document.getElementById("logoutLink");
        if (logoutLink && !logoutLink.dataset.bound) {
            logoutLink.dataset.bound = "1";
            logoutLink.addEventListener("click", async (event) => {
                event.preventDefault();
                await signOut(auth);
                window.location.replace("./auth.html");
            });
        }

        // Set version display
        const versionEl = document.getElementById("appVersion");
        if (versionEl) {
            const meta = document.querySelector('meta[name="app-version"]');
            if (meta) versionEl.textContent = meta.content;
        }

        // Check for updates (non-blocking)
        checkForUpdate();
    } catch (error) {
        console.error("[guardAndStart]", error);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    // Remove the initial hiding style so the dashboard UI is visible
    document.querySelector('style[data-hide-body]')?.remove();
    guardAndStart();
});

window.Router = Router;
