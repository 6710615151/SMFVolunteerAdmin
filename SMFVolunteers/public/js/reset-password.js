// ============================================================
// Reset Password — Action Page Controller
// Reads mode/oobCode from the URL (put there by the link our Cloud
// Function generated and emailed), verifies it, then shows a form to
// set a new password. This page is what Firebase Auth Templates →
// "Password reset" → Action URL must be set to (see README).
// ============================================================
import {
  verifyPasswordResetCode,
  confirmPasswordReset,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth } from "../firebase/firebase-init.js";
import { languageService } from "../i18n/languageService.js";
import { renderLanguageTrigger } from "../i18n/languageSelector.js";
import { hideLoader } from "./page-loader.js";

const t = languageService.t.bind(languageService);

languageService.init().then(() => {
  renderLanguageTrigger(document.getElementById("langTrigger"), { placement: "floating" });
});

const card = document.getElementById("actionCard");

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode");
const oobCode = params.get("oobCode");

run();

async function run() {
  if (mode !== "resetPassword" || !oobCode) {
    hideLoader();
    renderError(t("resetPassword.invalidLink"));
    return;
  }

  try {
    const email = await verifyPasswordResetCode(auth, oobCode);
    hideLoader();
    renderForm(email);
  } catch (err) {
    hideLoader();
    renderError(mapError(err));
  }
}

function renderForm(email) {
  card.innerHTML = `
    <div class="action-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2">
        <rect x="5" y="10" width="14" height="10" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </svg>
    </div>
    <h1>${t("resetPassword.formTitle")}</h1>
    <p>${t("resetPassword.formSubtitle").replace("{email}", escapeHtml(email))}</p>
    <p class="form-error" id="formError" style="margin-bottom:12px;"></p>
    <form id="resetForm">
      <div class="input-group">
        <label for="newPassword">${t("resetPassword.labelNewPassword")}</label>
        <input type="password" id="newPassword" placeholder="${t("resetPassword.placeholderNewPassword")}" autocomplete="new-password" required minlength="6" />
      </div>
      <div class="input-group">
        <label for="confirmPassword">${t("resetPassword.labelConfirmPassword")}</label>
        <input type="password" id="confirmPassword" placeholder="${t("resetPassword.placeholderConfirmPassword")}" autocomplete="new-password" required minlength="6" />
      </div>
      <button type="submit" class="btn-primary" id="resetSubmitBtn">${t("resetPassword.submitBtn")}</button>
    </form>
  `;

  const form = document.getElementById("resetForm");
  const errorEl = document.getElementById("formError");
  const submitBtn = document.getElementById("resetSubmitBtn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw1 = document.getElementById("newPassword").value;
    const pw2 = document.getElementById("confirmPassword").value;
    errorEl.textContent = "";

    if (pw1.length < 6) {
      errorEl.textContent = t("resetPassword.errorShortPassword");
      return;
    }
    if (pw1 !== pw2) {
      errorEl.textContent = t("resetPassword.errorPasswordMismatch");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.style.opacity = "0.6";
    try {
      await confirmPasswordReset(auth, oobCode, pw1);
      renderSuccess();
    } catch (err) {
      errorEl.textContent = mapError(err);
      submitBtn.disabled = false;
      submitBtn.style.opacity = "1";
    }
  });
}

function renderSuccess() {
  card.innerHTML = `
    <div class="action-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4">
        <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </div>
    <h1>${t("resetPassword.successTitle")}</h1>
    <p>${t("resetPassword.successBody")}</p>
    <a class="btn-primary" href="/login" style="display:block;text-decoration:none;">${t("resetPassword.successBtn")}</a>
  `;
}

function renderError(message) {
  card.innerHTML = `
    <div class="action-icon state-error">
      <svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4">
        <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
      </svg>
    </div>
    <h1>${t("resetPassword.errorTitle")}</h1>
    <p>${message}</p>
    <a class="action-back-link" href="/login">${t("resetPassword.errorBack")}</a>
  `;
}

function mapError(err) {
  const map = {
    "auth/invalid-action-code": t("resetPassword.errorInvalidCode"),
    "auth/expired-action-code": t("resetPassword.errorExpiredCode"),
    "auth/weak-password":       t("resetPassword.errorWeakPassword"),
    "auth/user-disabled":       t("resetPassword.errorUserDisabled"),
  };
  return map[err?.code] || t("resetPassword.errorGeneric");
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
