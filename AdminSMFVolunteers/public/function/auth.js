import {
    getFirebase,
    getClientFirebase,
    isAllowedEmail,
    ALLOWED_EMAIL_DOMAINS,
    setSuperAdmin,
    setClientSuperAdmin,
    isClientFirebaseConfigured
} from "./appConfig.js";
import { onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { checkForUpdate } from "./version-check.js";

document.addEventListener("DOMContentLoaded", async () => {

    // Remove the initial hiding style so the login UI is visible
    document.querySelector('style[data-hide-body]')?.remove();

    const domainList = ALLOWED_EMAIL_DOMAINS
        .map(d => `@${d}`)
        .join(", ");

    const msg = document.getElementById("login-msg");

    const { auth } = await getFirebase();

    if (!auth) {
        console.error("[auth.js] Firebase auth ไม่พร้อมใช้งาน — ตรวจสอบ firebase config ใน env.js");
        return;
    }

    let isSigningIn = false;

    onAuthStateChanged(auth, async (user) => {

        if (!user || isSigningIn) return;

        const allowed = await isAllowedEmail(user.email);
        if (!allowed) {

            signOut(auth);

            if (msg) {
                msg.textContent =
                    `only foundation eamil address (${domainList})`;
            }

            return;
        }

        window.location.replace("./dashboard.html");

    });

    const googleBtn = document.getElementById("googleLoginBtn");

    googleBtn.addEventListener("click", async () => {

        isSigningIn = true;
        msg.textContent = "";

        try {

            const provider = new GoogleAuthProvider();

            provider.setCustomParameters({
                prompt: "select_account"
            });

            const result = await signInWithPopup(
                auth,
                provider
            );

            const allowed = await isAllowedEmail(result.user.email);
            if (!allowed) {

                await signOut(auth);

                msg.textContent =
                    `only foundation eamil address (${domainList})`;

                return;
            }

            // ตั้งสิทธิ์ super admin ลงทั้ง admin และ tutorial project
            try {
                await setSuperAdmin(result.user.uid);
            } catch (e) {
                console.warn("[auth.js] setSuperAdmin failed:", e);
            }

            // Sign in to the Client project too, so reads to email-allow/ users/ etc.
            // are authorised there as well.
            // NOTE: a Google credential from one Firebase project cannot be reused
            // on a different Firebase project (different OAuth client) — that always
            // fails. We do a real, separate popup sign-in against the client project
            // instead.
            if (isClientFirebaseConfigured()) {
                try {
                    const { auth: clientAuth } = await getClientFirebase(false);
                    const clientProvider = new GoogleAuthProvider();
                    clientProvider.setCustomParameters({
                        login_hint: result.user.email,
                        prompt: "select_account"
                    });
                    const clientResult = await signInWithPopup(clientAuth, clientProvider);
                    const clientUid = clientResult.user.uid;
                    await setClientSuperAdmin(clientUid).catch((e) =>
                        console.warn("[auth.js] Client project setSuperAdmin failed:", e)
                    );
                } catch (e) {
                    // Popup can get blocked if the browser no longer treats this as a
                    // user gesture, or the admin just closes the second popup — that's
                    // fine, event.js/home.js will fall back to anonymous auth on the
                    // client project (make sure Anonymous sign-in is enabled in the
                    // smfvolunteers-th Firebase console).
                    console.warn("[auth.js] Client project sign-in failed, will rely on anonymous fallback:", e);
                }
            }

            window.location.replace("./dashboard.html");

        } catch (error) {

            console.error(error);

            msg.textContent =
                error.message || "Google Sign In Failed";

        } finally {
            isSigningIn = false;
        }

    });

    // Set version display
    const versionEl = document.getElementById("appVersion");
    if (versionEl) {
        const meta = document.querySelector('meta[name="app-version"]');
        if (meta) versionEl.textContent = meta.content;
    }

    // Check for updates (non-blocking)
    checkForUpdate();

});