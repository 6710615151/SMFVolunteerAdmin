// ============================================================
// Complete Profile Page Controller
// Shown once, right after first sign-in (see js/app.js auth guard),
// before the user reaches the main app shell.
// ============================================================
import { onAuthChange, logout } from "../services/auth-service.js";
import { getProfile, saveProfile, isUsernameTaken, reserveUsername } from "../services/profile-service.js";
import { languageService } from "../i18n/languageService.js";
import { renderLanguageTrigger } from "../i18n/languageSelector.js";
import { hideLoader } from "./page-loader.js";

const t = languageService.t.bind(languageService);

const form = document.getElementById("profileForm");
const emailField = document.getElementById("emailField");
const usernameInput = document.getElementById("username");
const nameInput = document.getElementById("fullName");
const facebookInput = document.getElementById("facebook");
const instagramInput = document.getElementById("instagram");
const avatarUrlInput = document.getElementById("avatarUrl");
const avatarGallery = document.getElementById("avatarGallery");
const avatarShuffleBtn = document.getElementById("avatarShuffleBtn");
const avatarPreview = document.getElementById("avatarPreview");
const avatarPreviewImg = document.getElementById("avatarPreviewImg");
const avatarPreviewError = document.getElementById("avatarPreviewError");
const newsletterInput = document.getElementById("newsletterOptIn");
const errorEl = document.getElementById("formError");
const submitBtn = document.getElementById("submitProfileBtn");

const isEditMode = new URLSearchParams(window.location.search).get("edit") === "1";

languageService.init().then(() => {
  renderLanguageTrigger(document.getElementById("langTrigger"), { placement: "floating" });
  // Set initial button label now that translations are loaded.
  // The HTML default is the EN fallback; this updates it to the active language.
  submitBtn.querySelector("span[data-i18n]")?.removeAttribute("data-i18n");
  submitBtn.lastElementChild.textContent = t(isEditMode ? "completeProfile.saveBtn" : "completeProfile.startBtn");
});
// Avatar gallery — generated on the fly from DiceBear's free HTTP API
// (https://api.dicebear.com). Nothing is uploaded or stored by us;
// each option is just a plain image URL, same as pasting one manually.
// ------------------------------------------------------------
const AVATAR_STYLES = ["adventurer", "avataaars", "bottts", "fun-emoji", "lorelei", "notionists", "pixel-art", "icons"];

function avatarUrlFor(style, seed) {
  return `https://api.dicebear.com/9.x/${style}/svg?seed=${encodeURIComponent(seed)}`;
}

function renderAvatarGallery() {
  const options = AVATAR_STYLES.map((style) => avatarUrlFor(style, `${Math.random().toString(36).slice(2)}`));
  const current = avatarUrlInput.value.trim();

  avatarGallery.innerHTML = options
    .map(
      (url) => `
      <button type="button" class="avatar-gallery__item${url === current ? " avatar-gallery__item--selected" : ""}" data-url="${url}">
        <img src="${url}" alt="" loading="lazy" />
      </button>
    `
    )
    .join("");

  avatarGallery.querySelectorAll(".avatar-gallery__item").forEach((btn) => {
    btn.addEventListener("click", () => {
      avatarGallery.querySelectorAll(".avatar-gallery__item").forEach((b) => b.classList.remove("avatar-gallery__item--selected"));
      btn.classList.add("avatar-gallery__item--selected");
      avatarUrlInput.value = btn.dataset.url;
      updateAvatarPreview();
    });
  });
}

avatarShuffleBtn.addEventListener("click", renderAvatarGallery);
renderAvatarGallery();

function updateAvatarPreview() {
  const url = avatarUrlInput.value.trim();
  if (!url) {
    avatarPreview.style.display = "none";
    return;
  }
  avatarPreview.style.display = "flex";
  avatarPreviewImg.style.display = "block";
  avatarPreviewError.style.display = "none";
  avatarPreviewImg.src = url;
}

avatarUrlInput.addEventListener("input", updateAvatarPreview);
avatarPreviewImg.addEventListener("error", () => {
  avatarPreviewImg.style.display = "none";
  avatarPreviewError.style.display = "inline";
});
avatarPreviewImg.addEventListener("load", () => {
  avatarPreviewImg.style.display = "block";
  avatarPreviewError.style.display = "none";
});

let currentUser = null;

const unsubscribe = onAuthChange(async (user) => {
  if (!user) {
    window.location.href = "/login";
    return;
  }
  unsubscribe();
  currentUser = user;
  emailField.value = user.email || "";

  const existing = await getProfile(user.uid);

  if (existing?.profileComplete && !isEditMode) {
    // Already set up and not explicitly editing — nothing to do here.
    window.location.href = "/";
    return;
  }

  if (existing) {
    usernameInput.value = existing.username || "";
    nameInput.value = existing.name || "";
    facebookInput.value = existing.facebook || "";
    instagramInput.value = existing.instagram || "";
    avatarUrlInput.value = existing.avatarUrl || "";
    newsletterInput.checked = !!existing.newsletterOptIn;
    submitBtn.lastElementChild.textContent = t("completeProfile.saveBtn");
    updateAvatarPreview();
  }

  // Profile data is ready — reveal the form.
  hideLoader();
});

let errorTimer = null;

function showError(msg) {
  clearTimeout(errorTimer);
  errorEl.textContent = msg;
  errorTimer = setTimeout(() => { errorEl.textContent = ""; }, 4000);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("");

  const username = usernameInput.value.trim();
  const name = nameInput.value.trim();

  if (username.length < 3) {
    showError(t("completeProfile.errorUsernameShort"));
    return;
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    showError(t("completeProfile.errorUsernameInvalid"));
    return;
  }
  if (!name) {
    showError(t("completeProfile.errorNameRequired"));
    return;
  }

  setLoading(true);
  try {
    // Re-check uniqueness right before saving (someone may have taken it).
    const taken = await isUsernameTaken(username, currentUser.uid);
    if (taken) {
      showError(t("completeProfile.errorUsernameTaken"));
      setLoading(false);
      return;
    }
    await saveProfile(currentUser.uid, {
      username,
      name,
      email: currentUser.email,
      facebook: facebookInput.value,
      instagram: instagramInput.value,
      avatarUrl: avatarUrlInput.value,
      newsletterOptIn: newsletterInput.checked,
    });
    await reserveUsername(username, currentUser.uid);
    window.location.href = "/";
  } catch (err) {
    showError(t("completeProfile.errorSaveFailed"));
    setLoading(false);
  }
});

function setLoading(isLoading) {
  submitBtn.disabled = isLoading;
  const idleKey = isEditMode ? "completeProfile.saveBtn" : "completeProfile.startBtn";
  submitBtn.lastElementChild.textContent = isLoading ? t("completeProfile.savingBtn") : t(idleKey);
  submitBtn.style.opacity = isLoading ? "0.6" : "1";
}

// Safety valve: if someone gets stuck here without wanting to finish signup right now.
window.addEventListener("beforeunload", () => {
  // no-op placeholder — profile is only required, not blocking browser close.
});
