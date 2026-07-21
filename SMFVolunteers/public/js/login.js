// ============================================================
// Login Page Controller
// Three ways in, presented as a small step wizard:
//   1. Google popup (already-verified email, one tap)
//   2. Email — sign in (existing account)
//   3. Email — create account, verified by a 6-digit OTP that's
//      generated and emailed entirely client-side via EmailJS, no
//      backend involved (services/auth-service.js + services/otp-service.js).
// ============================================================
import {
  loginWithGoogle,
  loginWithEmail,
  requestSignupOtp,
  confirmSignupOtp,
  resetPassword,
  getAuthErrorMessage,
  onAuthChange,
} from "../services/auth-service.js";
import { languageService } from "../i18n/languageService.js";
import { renderLanguageTrigger, openFirstRunLanguageSheet } from "../i18n/languageSelector.js";
import { hideLoader } from "./page-loader.js";
import { checkForUpdate } from "./version-check.js";

const t = languageService.t.bind(languageService);

// ---- Elements ----
const steps = document.querySelectorAll(".auth-step");
const errorEl = document.getElementById("formError");
const backBtns = document.querySelectorAll("[data-back]");

const googleBtn = document.getElementById("googleLoginBtn");
const emailMethodBtn = document.getElementById("emailMethodBtn");
const chooseSignIn = document.getElementById("chooseSignIn");
const chooseSignUp = document.getElementById("chooseSignUp");

const signinForm = document.getElementById("signinForm");
const signinEmail = document.getElementById("signinEmail");
const signinPassword = document.getElementById("signinPassword");
const signinSubmitBtn = document.getElementById("signinSubmitBtn");
const forgotLink = document.getElementById("forgotLink");

const registerForm = document.getElementById("registerForm");
const registerEmail = document.getElementById("registerEmail");
const sendOtpBtn = document.getElementById("sendOtpBtn");
const otpFields = document.getElementById("otpFields");
const otpCode = document.getElementById("otpCode");
const resendOtpBtn = document.getElementById("resendOtpBtn");
const registerPassword = document.getElementById("registerPassword");
const registerConfirmPassword = document.getElementById("registerConfirmPassword");
const registerPhone = document.getElementById("registerPhone");
const registerSubmitBtn = document.getElementById("registerSubmitBtn");

let resendTimer = null;
let otpSent = false;

// ---- PWA Install Modal ----
let deferredPrompt = null;
const pwaModal = document.getElementById("pwaInstallModal");
const pwaInstallBtn = document.getElementById("pwaInstallBtn");
const pwaDismissBtn = document.getElementById("pwaDismissBtn");
const pwaDismissBackdrop = document.getElementById("pwaDismissBackdrop");
const pwaModalTitle = document.getElementById("pwaModalTitle");
const pwaModalDesc = document.getElementById("pwaModalDesc");

const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;

function showPwaModal() {
  if (pwaModal.hidden === false) return;
  pwaModal.hidden = false;
}

function hidePwaModal() {
  pwaModal.hidden = true;
}

if (!isStandalone) {
  if (isIos) {
    setTimeout(showPwaModal, 3000);
    pwaInstallBtn.addEventListener("click", () => {
      hidePwaModal();
      window.open("https://support.apple.com/en-us/HT201330", "_blank");
    });
  } else {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
      pwaInstallBtn.textContent = t("profile.installApp");
      pwaDismissBtn.textContent = t("common.notNow");
      setTimeout(showPwaModal, 2000);
    });

    pwaInstallBtn.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      hidePwaModal();
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
    });
  }

  pwaDismissBtn.addEventListener("click", hidePwaModal);
  pwaDismissBackdrop.addEventListener("click", hidePwaModal);

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    hidePwaModal();
  });
}

// Initialize language service
(async () => {
  await languageService.init();
  checkForUpdate();
  renderLanguageTrigger(document.getElementById("loginLanguageSelector"), { placement: "floating" });

  // Apply translations to PWA install modal after language service is ready
  pwaModalTitle.textContent = t("profile.installApp");
  pwaModalDesc.textContent = t("profile.installDesc");
  pwaInstallBtn.textContent = t("profile.installApp");
  pwaDismissBtn.textContent = t("common.notNow");

  let _loaderHidden = false;
  let _redirecting = false;
  const unsubscribe = onAuthChange((user) => {
    if (user) {
      if (_redirecting) return;
      _redirecting = true;
      unsubscribe();
      window.location.replace("/");
      return;
    }
    // Not signed in — reveal the login form (once).
    if (!_loaderHidden) {
      _loaderHidden = true;
      hideLoader();

      // First visit: force the user to pick a language before anything else.
      if (languageService.isFirstRun()) {
        openFirstRunLanguageSheet(() => {
          // Sheet closed — login form is already visible underneath, nothing more to do.
        });
      }
    }
  });
})();

// ---- Step navigation ----
function goToStep(name) {
  clearMessage();
  steps.forEach((el) => el.classList.toggle("active", el.dataset.step === name));
}

backBtns.forEach((btn) => btn.addEventListener("click", () => goToStep(btn.dataset.back)));
emailMethodBtn.addEventListener("click", () => goToStep("choice"));
chooseSignIn.addEventListener("click", () => goToStep("signin"));
chooseSignUp.addEventListener("click", () => goToStep("register"));

// ---- Google ----
googleBtn.addEventListener("click", async () => {
  clearMessage();
  try {
    await loginWithGoogle();
    window.location.href = "/";
  } catch (err) {
    showError(err);
  }
});

// ---- Sign in ----
signinForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessage();
  setLoading(signinSubmitBtn, true);
  try {
    await loginWithEmail(signinEmail.value.trim(), signinPassword.value);
    window.location.href = "/";
  } catch (err) {
    showError(err);
  } finally {
    setLoading(signinSubmitBtn, false);
  }
});

forgotLink.addEventListener("click", async (e) => {
  e.preventDefault();
  const email = signinEmail.value.trim();
  if (!email) {
    showError({ code: "auth/invalid-email" });
    return;
  }
  try {
    await resetPassword(email);
    showSuccess(t("login.resetSent"));
  } catch (err) {
    showError(err);
  }
});

// ---- Create account: send OTP ----
sendOtpBtn.addEventListener("click", requestOtp);

async function requestOtp() {
  clearMessage();
  const email = registerEmail.value.trim();
  if (!email || !email.includes("@")) {
    showError({ code: "auth/invalid-email" });
    return;
  }

  sendOtpBtn.disabled = true;
  try {
    await requestSignupOtp(email);
    otpSent = true;
    otpFields.hidden = false;
    otpCode.focus();
    registerEmail.readOnly = true;
    sendOtpBtn.textContent = t("login.otpSentBtn");
    showSuccess(t("login.otpSent"));
    startResendCooldown(60);
  } catch (err) {
    showError(err);
    sendOtpBtn.disabled = false;
  }
}

resendOtpBtn.addEventListener("click", async () => {
  clearMessage();
  resendOtpBtn.disabled = true;
  try {
    await requestSignupOtp(registerEmail.value.trim());
    showSuccess(t("login.otpResent"));
    startResendCooldown(60);
  } catch (err) {
    showError(err);
    resendOtpBtn.disabled = false;
  }
});

function startResendCooldown(seconds) {
  clearInterval(resendTimer);
  let remaining = seconds;
  resendOtpBtn.disabled = true;
  resendOtpBtn.textContent = t("login.otpResendCooldown").replace("{remaining}", remaining);
  resendTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(resendTimer);
      resendOtpBtn.disabled = false;
      resendOtpBtn.textContent = t("login.otpResend");
    } else {
      resendOtpBtn.textContent = t("login.otpResendCooldown").replace("{remaining}", remaining);
    }
  }, 1000);
}

// ---- Create account: submit ----
registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessage();

  if (!otpSent) {
    showError({ code: "auth/otp-required" });
    return;
  }

  const email = registerEmail.value.trim();
  const code = otpCode.value.trim();
  const password = registerPassword.value;
  const confirmPassword = registerConfirmPassword.value;
  const phone = registerPhone.value.trim();

  if (!/^\d{6}$/.test(code)) {
    showError({ code: "auth/otp-invalid" });
    return;
  }
  if (password.length < 6) {
    showError({ code: "auth/weak-password" });
    return;
  }
  if (password !== confirmPassword) {
    showError({ code: "auth/passwords-not-match" });
    return;
  }
  if (phone.replace(/\D/g, "").length < 9) {
    showError({ code: "auth/invalid-phone" });
    return;
  }

  setLoading(registerSubmitBtn, true);
  try {
    await confirmSignupOtp({ email, code, password, phone });
    showSuccess(t("login.signingIn"));
    // The onAuthChange listener registered above fires as soon as the
    // custom-token sign-in resolves and takes care of the redirect.
  } catch (err) {
    showError(err);
    setLoading(registerSubmitBtn, false);
  }
});

// ---- Helpers ----
function clearMessage() {
  errorEl.textContent = "";
  errorEl.style.color = "";
}

function showError(err) {
  errorEl.style.color = "var(--color-danger)";
  errorEl.textContent = getAuthErrorMessage(err);
}

function showSuccess(message) {
  errorEl.style.color = "var(--color-accent-dark)";
  errorEl.textContent = message;
}

function setLoading(btn, isLoading) {
  btn.disabled = isLoading;
  btn.style.opacity = isLoading ? "0.6" : "1";
}

// const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// if (!isMobile || window.innerWidth > 768) {
//     window.location.href = "/maikhao-app/not-phone.html";
// }