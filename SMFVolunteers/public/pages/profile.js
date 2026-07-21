// ============================================================
// Profile Page
// Shows the data collected on the Complete Profile step, with a link
// to edit it, plus logout and language selector.
// TODO next iteration:
//   - Avatar upload (Supabase Storage)
//   - Current group / role / completed roles
//   - Settings, Contact Us
// ============================================================
import { logout, onAuthChange } from "../services/auth-service.js";
import { getProfile } from "../services/profile-service.js";
import { languageService } from "../i18n/languageService.js";
import { renderLanguageSelector } from "../i18n/languageSelector.js";
import { listenMyJoinedGroups } from "../services/group-service.js";
import { listenGroups, listenRoles } from "../services/data-center-service.js";
import { registerPageCleanup, navigateToTab } from "../js/app.js";
import { getRank, getRankProgress, getRanks, loadRanks } from "../services/rank-service.js";
import { computeBadges, getUnlockedBadgeIds } from "../services/badge-service.js";

const t = languageService.t.bind(languageService);

export function render(container) {
  container.innerHTML = `
    <div class="screen">
      <h2 data-i18n="profile.title">${t("profile.title")}</h2>
      <div class="placeholder-block" id="profileCard" style="padding: 32px 20px;">
        <p data-i18n="common.loading">${t("common.loading")}</p>
      </div>

      <!-- Achievements: completed group missions, with the photo submitted for each -->
      <div class="glass-card" style="margin-top:16px;padding:20px;">
        <div style="font-size:14px;color:var(--color-caption);margin-bottom:12px;" data-i18n="profile.achievements">${t("profile.achievements")}</div>
        <div id="achievementsList"><p style="font-size:13px;color:var(--color-caption);margin:0;" data-i18n="common.loading">${t("common.loading")}</p></div>
      </div>

      <!-- Volunteer Passport -->
      <div class="glass-card passport-card" style="margin-top:16px;padding:20px;">
        <div class="passport-header">
          <div style="font-size:14px;color:var(--color-caption);margin-bottom:4px;" data-i18n="profile.passport">${t("profile.passport")}</div>
          <div style="font-size:12px;color:var(--color-caption);opacity:0.7;margin-bottom:12px;" data-i18n="profile.passportDesc">${t("profile.passportDesc")}</div>
        </div>
        <div class="passport-badges" id="passportBadges">
          <p style="font-size:13px;color:var(--color-caption);margin:0;" data-i18n="common.loading">${t("common.loading")}</p>
        </div>
        <div style="display:flex;gap:8px;margin-top:4px;">
          <button class="passport-share-btn" id="downloadPassportBtn" style="flex:1;">
            <i class="fi fi-sr-download"></i> <span data-i18n="profile.downloadPassport">${t("profile.downloadPassport")}</span>
          </button>
          <button class="passport-share-btn" id="sharePassportBtn" style="flex:1;">
            <i class="fi fi-sr-share"></i> <span data-i18n="profile.sharePassport">${t("profile.sharePassport")}</span>
          </button>
        </div>
      </div>

      <!-- Language Selector -->
      <div class="glass-card" style="margin-top:16px;padding:20px;">
        <div style="font-size:14px;color:var(--color-caption);margin-bottom:12px;" data-i18n="profile.language">${t("profile.language")}</div>
        <div id="languageSelector" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
      </div>
      
      <button class="btn-secondary" id="logoutBtn" style="margin-top: 16px;" data-i18n="profile.logout">${t("profile.logout")}</button>
      <p id="appVersion" style="text-align:center;font-size:11px;color:var(--color-caption);margin-top:16px;opacity:0.6;">v20260721-164005</p>
    </div>
  `;

  const card = container.querySelector("#profileCard");
  const languageSelector = container.querySelector("#languageSelector");

  // Render language selector � after picking, re-navigate to profile so
  // the whole tab re-renders in the new language instead of switching away.
  renderLanguageSelector(languageSelector, {
    onChange: () => navigateToTab("profile"),
  });

  const achievementsState = { joined: {}, groups: [], rolesMap: {}, gotJoined: false, gotGroups: false, gotRoles: false, listeners: [], showAll: false };
  let cachedProfile = null;
  let cachedUser = null;
  let cachedBadgesAndStats = null;

  // Register teardown with the app shell � stops all listeners when leaving tab.
  const teardown = () => {
    achievementsState.listeners.forEach((sub) => sub.unsub?.());
    unsubAuth();
  };
  registerPageCleanup(teardown);

  // Tear down all listeners when this tab's container is replaced.
  const observer = new MutationObserver(() => {
    if (!document.body.contains(container)) {
      teardown();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const unsubAuth = onAuthChange(async (user) => {
    if (!user) return;
    unsubAuth(); // only need the first emission � uid never changes mid-session
    const [profile] = await Promise.all([
      getProfile(user.uid),
      loadRanks(),
    ]);
    cachedProfile = profile;
    cachedUser = user;
    card.classList.remove("glass-card");
    renderProfile(card, profile, user, 0);
    renderAdminLink(container, profile);

    const unsubJoined = listenMyJoinedGroups(user.uid, (joined) => {
      const joinedData = joined || {};
      achievementsState.joined = joinedData;
      achievementsState.gotJoined = true;

      const totalScore = Object.values(joinedData).reduce((sum, info) => {
        if (info && info.missionComplete && typeof info.score === "number") return sum + info.score;
        return sum;
      }, 0);

      // Compute badges from joined data
      const { badges, stats } = computeBadges(joinedData);
      renderPassport(container, badges, stats);
      cachedBadgesAndStats = { badges, stats };

      const rankBadge = card.querySelector("#profileRankBadge");
      if (rankBadge) {
        const r = getRank(totalScore);
        rankBadge.innerHTML = `${r.iconUrl ? `<img src="${r.iconUrl}" alt="" style="width:18px;height:18px;" />` : `<i class="fi fi-sr-star"></i>`}<span>${r.name}</span>`;
        rankBadge.dataset.totalScore = totalScore;
      }

      const rp = getRankProgress(totalScore);
      const fill = card.querySelector(".profile-rank-progress__fill");
      const label = card.querySelector(".profile-rank-progress__label");
      if (fill) fill.style.width = `${rp.progress}%`;
      if (label) label.textContent = rp.next ? `${totalScore}/${rp.next}` : "MAX";

      renderAchievements(container, achievementsState);
    });
    const subGroups = listenGroups(languageService.getCurrentLanguage(), (groups) => {
      achievementsState.groups = groups;
      achievementsState.gotGroups = true;
      renderAchievements(container, achievementsState);
    });
    const subRoles = listenRoles(languageService.getCurrentLanguage(), (roles) => {
      achievementsState.rolesMap = roles || {};
      achievementsState.gotRoles = true;
      renderAchievements(container, achievementsState);
    });
    achievementsState.listeners.push(
      { unsub: unsubJoined },
      subGroups,
      subRoles
    );
  });

  container.querySelector("#logoutBtn").addEventListener("click", async () => {
    await logout();
    window.location.href = "/login";
  });

  async function generatePassportBlob() {
    if (!cachedBadgesAndStats) return null;
    return sharePassportImage(cachedProfile, cachedUser, cachedBadgesAndStats.badges, cachedBadgesAndStats.stats);
  }

  async function setBtnLoading(btn, icon) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fi fi-sr-spinner"></i> <span data-i18n="common.loading">${t("common.loading")}</span>`;
  }

  async function setBtnReady(btn, icon, key) {
    btn.disabled = false;
    btn.innerHTML = `<i class="fi fi-sr-${icon}"></i> <span data-i18n="${key}">${t(key)}</span>`;
  }

  const shareBtn = container.querySelector("#sharePassportBtn");
  if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
      if (!cachedBadgesAndStats) return;
      await setBtnLoading(shareBtn, "share");
      try {
        const blob = await generatePassportBlob();
        if (!blob) return;
        const file = new File([blob], "smf-passport.png", { type: "image/png" });
        if (navigator.share && navigator.canShare({ files: [file] })) {
          await navigator.share({ title: t("profile.passport"), text: t("profile.shareText"), files: [file] });
        }
      } catch (e) {
        if (e.name !== "AbortError") console.warn("Share failed", e);
      }
      await setBtnReady(shareBtn, "share", "profile.sharePassport");
    });
  }

  const downloadBtn = container.querySelector("#downloadPassportBtn");
  if (downloadBtn) {
    downloadBtn.addEventListener("click", async () => {
      if (!cachedBadgesAndStats) return;
      await setBtnLoading(downloadBtn, "download");
      try {
        const blob = await generatePassportBlob();
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "smf-passport.png";
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1000);
      } catch (e) {
        console.warn("Download failed", e);
      }
      await setBtnReady(downloadBtn, "download", "profile.downloadPassport");
    });
  }
}

/**
 * Achievements: every group whose mission this volunteer has completed,
 * shown with the group's name, status, role, and score earned.
 * Max 2 boxes visible, remaining behind a "more" button.
 */
function renderAchievements(container, state) {
  if (!state.gotJoined || !state.gotGroups || !state.gotRoles) return;
  const list = container.querySelector("#achievementsList");
  if (!list) return;

  const completed = Object.entries(state.joined)
    .filter(([, info]) => info && info.missionComplete)
    .map(([groupId, info]) => ({ groupId, info, group: state.groups.find((g) => g.id === groupId) }))
    .sort((a, b) => (b.info.missionCompletedAt || 0) - (a.info.missionCompletedAt || 0));

  if (completed.length === 0) {
    list.innerHTML = `<p style="font-size:13px;color:var(--color-caption);margin:0;" data-i18n="profile.noAchievements">${t("profile.noAchievements")}</p>`;
    return;
  }

  const limit = 2;
  const showAll = !!state.showAll;
  const displayItems = showAll ? completed : completed.slice(0, limit);
  const hasMore = completed.length > limit;

  const itemsHtml = displayItems.map(({ info, group }) => {
    const groupName = escapeHtml(group?.name || t("profile.defaultGroupName"));
    const groupStatus = group?.status || "completed";
    const statusKey = `groups.status.${groupStatus}`;
    const statusText = t(statusKey);
    const roleName = escapeHtml(state.rolesMap[info.roleId]?.name || info.roleId || "");
    const score = typeof info.score === "number" ? info.score : 0;
    return `
      <div class="achievement-item glass-card">
        <div class="achievement-item__header">
          <span class="achievement-item__name">${groupName}</span>
          <span class="achievement-item__status achievement-item__status--${groupStatus}">${statusText}</span>
        </div>
        <div class="achievement-item__details">
          ${roleName ? `<div class="achievement-item__row"><span class="achievement-item__label">${t("profile.role")}</span><span class="achievement-item__value">${roleName}</span></div>` : ""}
          <div class="achievement-item__row">
            <span class="achievement-item__label">${t("profile.score")}</span>
            <span class="achievement-item__value achievement-item__score-val">${score}</span>
          </div>
        </div>
      </div>
    `;
  }).join("");

  const moreHtml = hasMore && !showAll
    ? `<button class="achievements-show-more" id="achievementsMoreBtn">${t("profile.showMore", { count: completed.length - limit })}</button>`
    : "";

  list.innerHTML = `
    <div class="achievements-list">
      ${itemsHtml}
      ${moreHtml}
    </div>
  `;

  if (hasMore && !showAll) {
    const moreBtn = list.querySelector("#achievementsMoreBtn");
    if (moreBtn) {
      moreBtn.addEventListener("click", () => {
        state.showAll = true;
        renderAchievements(container, state);
      });
    }
  }
}

/**
 * Show a link to the Translation Center, but only for admins
 * (`users/{uid}/isAdmin === true`). Everyone else never sees it.
 */
function renderAdminLink(container, profile) {
  if (!profile?.isAdmin) return;
  const btn = container.querySelector("#logoutBtn");
  const link = document.createElement("a");
  link.href = "translation-center.html";
  link.className = "btn-secondary";
  link.style.cssText = "display:block;text-align:center;text-decoration:none;margin-top:12px;";
  link.setAttribute("data-i18n", "profile.translationCenter");
  link.textContent = t("profile.translationCenter");
  btn.insertAdjacentElement("beforebegin", link);
}

/**
 * Render the badge grid inside the Volunteer Passport card.
 */
function renderPassport(container, badges, stats) {
  const list = container.querySelector("#passportBadges");
  if (!list) return;

  const itemsHtml = Object.values(badges).map((b) => `
    <div class="passport-badge ${b.unlocked ? "passport-badge--unlocked" : "passport-badge--locked"}">
      <div class="passport-badge__icon">${b.unlocked ? b.icon : '<i class="fi fi-sr-lock"></i>'}</div>
      <div class="passport-badge__name" data-i18n="badges.${b.id}">${t(`badges.${b.id}`)}</div>
    </div>
  `).join("");

  list.innerHTML = `
    <div class="passport-badge-row">
      ${itemsHtml}
    </div>
    <div class="passport-stats-row">
      <span data-i18n="badgeStats.completed" class="passport-stat">${t("badgeStats.completed", { count: stats.completedCount })}</span>
      <span class="passport-stat-sep">·</span>
      <span data-i18n="badgeStats.score" class="passport-stat">${t("badgeStats.score", { score: stats.totalScore })}</span>
    </div>
  `;
}

/**
 * Generate a passport share image via Canvas, trigger native share or download.
 * Premium social-media card layout: 1080x1350 (IG 4:5).
 */
const BG_IMAGES = ["https://res.cloudinary.com/a4mxuj2w/image/upload/v1784620729/4_aqxicm.png", "https://res.cloudinary.com/a4mxuj2w/image/upload/v1784620728/2_kyki6i.png", "https://res.cloudinary.com/a4mxuj2w/image/upload/v1784620728/1_pzeqtg.png", "https://res.cloudinary.com/a4mxuj2w/image/upload/v1784620727/6_u6heww.png" , "https://res.cloudinary.com/a4mxuj2w/image/upload/v1784620727/3_rv6kru.png","https://res.cloudinary.com/a4mxuj2w/image/upload/v1784620726/5_uzzocx.png"];
const LOGO_URL = "https://res.cloudinary.com/liq2wtib/image/upload/v1784619111/%E0%B8%94%E0%B8%B5%E0%B9%84%E0%B8%8B%E0%B8%99%E0%B9%8C%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B8%A2%E0%B8%B1%E0%B8%87%E0%B9%84%E0%B8%A1%E0%B9%88%E0%B9%84%E0%B8%94%E0%B9%89%E0%B8%95%E0%B8%B1%E0%B9%89%E0%B8%87%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD_nworv6.png";

async function loadImage(url) {
  if (!url) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function drawGlassCard(ctx, x, y, w, h, r) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.06)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  drawRoundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 1.5;
  drawRoundRect(ctx, x, y, w, h, r);
  ctx.stroke();
}

function drawCircularImage(ctx, img, cx, cy, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

function drawProgressBar(ctx, x, y, w, h, progress, gradient) {
  const r = h / 2;
  // Track
  ctx.fillStyle = "rgba(0,0,0,0.05)";
  drawRoundRect(ctx, x, y, w, h, r);
  ctx.fill();
  // Fill
  const fillW = Math.max(r * 2, w * Math.min(1, Math.max(0, progress)));
  ctx.fillStyle = gradient;
  drawRoundRect(ctx, x, y, fillW, h, r);
  ctx.fill();
}

async function sharePassportImage(profile, user, badges, stats) {
  const W = 1080, H = 1920;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const CX = W / 2;

  const canvas = document.createElement("canvas");
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  const ctx = canvas.getContext("2d");
  ctx.scale(DPR, DPR);

  const unlockedIds = getUnlockedBadgeIds(badges);
  const unlockedCount = unlockedIds.length;
  const totalScore = stats?.totalScore || 0;
  const completedCount = stats?.completedCount || 0;
  const totalBadgeCount = 5;

  // ── Load images ──
  const [bgImg, logoImg] = await Promise.all([
    loadImage(BG_IMAGES[Math.floor(Math.random() * BG_IMAGES.length)]),
    loadImage(LOGO_URL),
  ]);
  const avatarUrl = profile?.avatarUrl || "";
  const avatarImg = avatarUrl ? await loadImage(avatarUrl) : null;

  // ── 1. Background ──
  if (bgImg) {
    ctx.drawImage(bgImg, 0, 0, W, H);
  }
  const bgGrad = ctx.createLinearGradient(0, H * 0.5, 0, H);
  bgGrad.addColorStop(0, "rgba(248,250,252,0)");
  bgGrad.addColorStop(1, "rgba(248,250,252,0.3)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, H * 0.5, W, H * 0.5);

  // ── 2. Decorative elements ──
  // Light rays
  ctx.save();
  for (let i = 0; i < 3; i++) {
    const rayGrad = ctx.createLinearGradient(-100 + i * 200, -50, 300 + i * 100, 600);
    rayGrad.addColorStop(0, "rgba(255,255,255,0.12)");
    rayGrad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = rayGrad;
    ctx.save();
    ctx.translate(-100 + i * 150, -50);
    ctx.rotate((Math.PI / 6) * (0.5 + i * 0.3));
    ctx.fillRect(0, 0, 500, 800);
    ctx.restore();
  }
  ctx.restore();

  // Floating organic leaf shapes
  ctx.save();
  const leaves = [
    { x: 70, y: 320, s: 1, rot: -0.3, c: "rgba(16,185,129,0.07)" },
    { x: 1010, y: 520, s: 1.2, rot: 0.5, c: "rgba(56,189,248,0.05)" },
    { x: 45, y: 820, s: 0.8, rot: -0.6, c: "rgba(16,185,129,0.05)" },
    { x: 1030, y: 1050, s: 1.1, rot: 0.8, c: "rgba(56,189,248,0.06)" },
    { x: 85, y: 1450, s: 0.9, rot: -0.2, c: "rgba(16,185,129,0.04)" },
    { x: 995, y: 1650, s: 1.3, rot: 0.4, c: "rgba(56,189,248,0.04)" },
  ];
  for (const l of leaves) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.scale(l.s, l.s);
    ctx.rotate(l.rot);
    ctx.fillStyle = l.c;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(18, -28, 38, -38, 55, 0);
    ctx.bezierCurveTo(38, 10, 18, 18, 0, 0);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Tiny birds
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 2;
  for (const b of [{ x: 830, y: 130 }, { x: 890, y: 100 }, { x: 760, y: 108 }, { x: 870, y: 150 }]) {
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.quadraticCurveTo(b.x + 8, b.y - 8, b.x + 16, b.y);
    ctx.moveTo(b.x + 16, b.y);
    ctx.quadraticCurveTo(b.x + 24, b.y - 8, b.x + 32, b.y);
    ctx.stroke();
  }
  ctx.restore();

  // ── 3. Logo ──
  const LOGO_SIZE = 76;
  const logY = 45;
  if (logoImg) {
    ctx.save();
    ctx.shadowColor = "rgba(255,255,255,0.8)";
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.arc(CX, logY + LOGO_SIZE / 2, LOGO_SIZE / 2 + 4, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, logY + LOGO_SIZE / 2, LOGO_SIZE / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.drawImage(logoImg, CX - LOGO_SIZE / 2, logY, LOGO_SIZE, LOGO_SIZE);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // ── 4. Title PNG (glass pill with gradient text) ──
  const titleY = logY + LOGO_SIZE + 22;
  const titleW = 540, titleH = 46;
  const titleX = CX - titleW / 2;

  ctx.save();
  ctx.shadowColor = "rgba(16,185,129,0.1)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  drawRoundRect(ctx, titleX, titleY, titleW, titleH, 23);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.4)";
  ctx.lineWidth = 1;
  drawRoundRect(ctx, titleX, titleY, titleW, titleH, 23);
  ctx.stroke();

  // Small leaf icon next to title
  ctx.font = "20px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("🌿", CX - 200, titleY + titleH / 2);

  const titleGrad = ctx.createLinearGradient(CX - 180, 0, CX + 180, 0);
  titleGrad.addColorStop(0, "#0EA5E9");
  titleGrad.addColorStop(0.5, "#10B981");
  titleGrad.addColorStop(1, "#22C55E");
  ctx.fillStyle = titleGrad;
  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.fillText("SMF Volunteer Passport", CX, titleY + titleH / 2);

  // ── 5. Username capsule ──
  const uname = "@" + (profile?.username || user?.email?.split("@")[0] || "volunteer");
  const unameY = titleY + titleH + 14;
  const unameW = Math.max(140, ctx.measureText(uname).width + 36);
  const unameX = CX - unameW / 2;

  ctx.fillStyle = "rgba(255,255,255,0.5)";
  drawRoundRect(ctx, unameX, unameY, unameW, 28, 14);
  ctx.fill();
  ctx.fillStyle = "#475569";
  ctx.font = "500 13px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(uname, CX, unameY + 14);

  // ── 6. Glass Card ──
  const cardX = 60, cardY = 278, cardW = 960, cardH = 1070;
  drawGlassCard(ctx, cardX, cardY, cardW, cardH, 32);

  // Floating shine on top of card
  ctx.save();
  const shineGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + 120);
  shineGrad.addColorStop(0, "rgba(255,255,255,0.15)");
  shineGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = shineGrad;
  drawRoundRect(ctx, cardX, cardY, cardW, 120, 32);
  ctx.fill();
  ctx.restore();

  // ── 7. Avatar ──
  const AVATAR_R = 95;
  const avatarCY = cardY + 15;

  ctx.save();
  ctx.shadowColor = "rgba(16,185,129,0.18)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  ctx.arc(CX, avatarCY, AVATAR_R + 5, 0, Math.PI * 2);
  ctx.fillStyle = "#10B981";
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(CX, avatarCY, AVATAR_R + 3, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  if (avatarImg) {
    drawCircularImage(ctx, avatarImg, CX, avatarCY, AVATAR_R);
  } else {
    ctx.beginPath();
    ctx.arc(CX, avatarCY, AVATAR_R, 0, Math.PI * 2);
    ctx.fillStyle = "#E0F2FE";
    ctx.fill();
    ctx.fillStyle = "#0F172A";
    ctx.font = "700 56px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((profile?.name || "?").charAt(0).toUpperCase(), CX, avatarCY);
  }

  // Verified volunteer badge
  const vR = 24;
  const vX = CX + AVATAR_R - 14;
  const vY = avatarCY + AVATAR_R - 14;
  ctx.save();
  ctx.shadowColor = "rgba(16,185,129,0.2)";
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(vX, vY, vR, 0, Math.PI * 2);
  const vGrad = ctx.createRadialGradient(vX - 4, vY - 4, 0, vX, vY, vR);
  vGrad.addColorStop(0, "#22C55E");
  vGrad.addColorStop(1, "#10B981");
  ctx.fillStyle = vGrad;
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("✓", vX + 0.5, vY + 1);

  // ── 8. Name ──
  const nameY = avatarCY + AVATAR_R + 20;
  ctx.fillStyle = "#0F172A";
  ctx.font = "700 30px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(profile?.name || "Volunteer", CX, nameY);

  // ── 9. Tagline ──
  const tagY = nameY + 50;
  const tagGrad = ctx.createLinearGradient(CX - 260, 0, CX + 260, 0);
  tagGrad.addColorStop(0, "#0EA5E9");
  tagGrad.addColorStop(1, "#10B981");
  ctx.fillStyle = tagGrad;
  ctx.font = "600 26px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "top";
  ctx.fillText("Volunteers Make Change Happen", CX, tagY);

  ctx.fillStyle = "#64748B";
  ctx.font = "400 16px system-ui, -apple-system, sans-serif";
  ctx.fillText("Together for Maikhao. Together for Sustainability.", CX, tagY + 40);

  // ── 10. Badges ──
  const displayBadges = [
    { id: "greenStarter", name: "Green Starter", icon: "🌱", unlocked: unlockedCount >= 1 },
    { id: "oceanLover", name: "Ocean Lover", icon: "🌊", unlocked: unlockedCount >= 2 },
    { id: "mangroveGuardian", name: "Mangrove Guardian", icon: "🌿", unlocked: unlockedCount >= 3 },
    { id: "communityBuilder", name: "Community Builder", icon: "🤝", unlocked: unlockedCount >= 4 },
    { id: "sustainabilityChampion", name: "Sustainability Champion", icon: "🏆", unlocked: unlockedCount >= 5 },
  ];

  const BADGE_R = 48;
  const badgeGap = 14;
  const totalBW = displayBadges.length * (BADGE_R * 2) + (displayBadges.length - 1) * badgeGap;
  const badgeStartX = CX - totalBW / 2 + BADGE_R;
  const badgeCY = tagY + 90;

  for (let i = 0; i < displayBadges.length; i++) {
    const b = displayBadges[i];
    const cx = badgeStartX + i * (BADGE_R * 2 + badgeGap);

    if (b.unlocked) {
      ctx.save();
      ctx.shadowColor = "rgba(16,185,129,0.12)";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(cx, badgeCY, BADGE_R + 2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fill();
      ctx.restore();

      const bgGrad = ctx.createRadialGradient(cx - 10, badgeCY - 10, 0, cx, badgeCY, BADGE_R);
      bgGrad.addColorStop(0, "rgba(16,185,129,0.12)");
      bgGrad.addColorStop(1, "rgba(56,189,248,0.06)");
      ctx.beginPath();
      ctx.arc(cx, badgeCY, BADGE_R, 0, Math.PI * 2);
      ctx.fillStyle = bgGrad;
      ctx.fill();
      ctx.strokeStyle = "rgba(16,185,129,0.2)";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(cx, badgeCY, BADGE_R, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0,0,0,0.02)";
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.06)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "28px system-ui, -apple-system, sans-serif";
    ctx.fillText(b.unlocked ? b.icon : "🔒", cx, badgeCY);

    ctx.textBaseline = "top";
    ctx.font = "500 11px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = b.unlocked ? "#475569" : "#CBD5E1";
    ctx.fillText(b.name, cx, badgeCY + BADGE_R + 8);
  }

  // ── 11. Statistics Card ──
  const statY = badgeCY + BADGE_R + 48;
  const statX = 105;
  const statW = 870;
  const statH = 150;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.03)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  drawRoundRect(ctx, statX, statY, statW, statH, 20);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 1;
  drawRoundRect(ctx, statX, statY, statW, statH, 20);
  ctx.stroke();

  const statCols = [
    { value: completedCount, label: "Completed Events", icon: "📋" },
    { value: totalScore, label: "Volunteer Score", icon: "⭐" },
    { value: unlockedCount, label: "Unlocked Badges", icon: "🏅" },
  ];
  const colW = statW / 3;
  statCols.forEach((col, i) => {
    const colCx = statX + colW * i + colW / 2;
    ctx.font = "24px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(col.icon, colCx, statY + 34);
    ctx.fillStyle = "#0F172A";
    ctx.font = "700 34px system-ui, -apple-system, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText(String(col.value), colCx, statY + 58);
    ctx.fillStyle = "#64748B";
    ctx.font = "400 13px system-ui, -apple-system, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText(col.label, colCx, statY + 102);
    if (i < statCols.length - 1) {
      ctx.strokeStyle = "rgba(0,0,0,0.04)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(statX + colW * (i + 1), statY + 20);
      ctx.lineTo(statX + colW * (i + 1), statY + statH - 20);
      ctx.stroke();
    }
  });

  // ── 12. Progress Section ──
  const progY = statY + statH + 40;
  const ringCx = CX - 170;
  const ringR = 52;
  const progFrac = totalBadgeCount > 0 ? unlockedCount / totalBadgeCount : 0;

  // Ring track
  ctx.beginPath();
  ctx.arc(ringCx, progY + ringR, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(0,0,0,0.05)";
  ctx.lineWidth = 8;
  ctx.stroke();

  // Ring fill
  ctx.beginPath();
  ctx.arc(ringCx, progY + ringR, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progFrac);
  const ringGrad = ctx.createConicGradient(-Math.PI / 2, ringCx, progY + ringR);
  ringGrad.addColorStop(0, "#10B981");
  ringGrad.addColorStop(0.5, "#38BDF8");
  ringGrad.addColorStop(1, "#10B981");
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.lineCap = "butt";

  // Ring center text
  ctx.fillStyle = "#0F172A";
  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${unlockedCount}/${totalBadgeCount}`, ringCx, progY + ringR - 4);
  ctx.fillStyle = "#64748B";
  ctx.font = "400 11px system-ui, -apple-system, sans-serif";
  ctx.fillText("Unlocked", ringCx, progY + ringR + 20);

  // Keep Going text
  const rightX = ringCx + ringR + 38;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const kgGrad = ctx.createLinearGradient(rightX, 0, rightX + 240, 0);
  kgGrad.addColorStop(0, "#0EA5E9");
  kgGrad.addColorStop(1, "#10B981");
  ctx.fillStyle = kgGrad;
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.fillText("KEEP GOING!", rightX, progY + ringR - 28);

  ctx.fillStyle = "#64748B";
  ctx.font = "400 14px system-ui, -apple-system, sans-serif";
  ctx.fillText("Complete more missions to", rightX, progY + ringR);
  ctx.fillText("unlock all badges", rightX, progY + ringR + 20);

  // Progress bar
  const barW = 300, barH = 8;
  const barY = progY + ringR + 50;
  ctx.fillStyle = "rgba(0,0,0,0.04)";
  drawRoundRect(ctx, rightX, barY, barW, barH, 4);
  ctx.fill();

  const fillW = Math.max(8, barW * progFrac);
  const barGrad = ctx.createLinearGradient(rightX, 0, rightX + barW, 0);
  barGrad.addColorStop(0, "#10B981");
  barGrad.addColorStop(1, "#38BDF8");
  ctx.fillStyle = barGrad;
  drawRoundRect(ctx, rightX, barY, fillW, barH, 4);
  ctx.fill();

  // ── 13. Divider ──
  const divY = cardY + cardH + 32;
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W * 0.18, divY);
  ctx.lineTo(W * 0.82, divY);
  ctx.stroke();

  // ── 14. QR Code ──
  const qrY = divY + 38;
  const qrSize = 82;
  const qrX = CX - qrSize / 2;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.03)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#FFFFFF";
  drawRoundRect(ctx, qrX - 10, qrY - 10, qrSize + 20, qrSize + 20, 14);
  ctx.fill();
  ctx.restore();

  const qrCells = 7;
  const cellS = qrSize / qrCells;
  ctx.fillStyle = "#0F172A";
  const qrPattern = [
    [1,1,1,1,1,0,1],
    [1,0,0,0,1,0,0],
    [1,0,1,0,1,0,1],
    [1,0,0,0,1,0,1],
    [1,1,1,1,1,0,1],
    [0,0,0,0,0,1,0],
    [1,0,1,0,1,0,1],
  ];
  for (let r = 0; r < qrCells; r++) {
    for (let c = 0; c < qrCells; c++) {
      if (qrPattern[r][c]) {
        ctx.fillRect(qrX + c * cellS, qrY + r * cellS, cellS, cellS);
      }
    }
  }

  if (logoImg) {
    const smR = 11;
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, qrY + qrSize / 2, smR, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImg, CX - smR, qrY + qrSize / 2 - smR, smR * 2, smR * 2);
    ctx.restore();
  }

  // ── 15. Footer Text ──
  const footY = qrY + qrSize + 34;
  ctx.fillStyle = "rgba(15,23,42,0.6)";
  ctx.font = "500 16px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("smfvolunteers-th.web.app", CX, footY);
  ctx.fillStyle = "rgba(15,23,42,0.45)";
  ctx.font = "400 14px system-ui, -apple-system, sans-serif";
  ctx.fillText(t("events.foundationName") || "Sustainable Maikhao Foundation", CX, footY + 30);
  ctx.fillStyle = "rgba(15,23,42,0.3)";
  ctx.font = "400 12px system-ui, -apple-system, sans-serif";
  ctx.fillText("Together We Create Sustainable Communities", CX, footY + 56);

  // Wave decoration at bottom
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath();
  ctx.moveTo(0, H - 28);
  for (let x = 0; x <= W; x += 10) {
    ctx.lineTo(x, H - 28 - Math.sin(x * 0.025) * 8 - Math.sin(x * 0.06) * 4);
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function renderProfile(card, profile, user, totalScore) {
  if (!profile) {
    card.innerHTML = `<p data-i18n="profile.loadError">${t("profile.loadError")}</p>`;
    return;
  }

  card.classList.remove("placeholder-block");
  card.style.padding = "22px 20px";
  card.style.textAlign = "left";

  const r = getRank(totalScore || 0);
  const rp = getRankProgress(totalScore || 0);

  card.innerHTML = `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:14px;">
      ${profile.avatarUrl
      ? `<img src="${escapeHtml(profile.avatarUrl)}" alt="" style="background:var(--color-secondary); width:56px;height:56px;border-radius:50%;object-fit:cover;flex-shrink:0;" onerror="this.replaceWith(Object.assign(document.createElement('div'), {style:'width:56px;height:56px;border-radius:50%;background:var(--color-secondary);display:flex;align-items:center;justify-content:center;color:#fff;font-family:var(--font-display);font-weight:700;font-size:20px;flex-shrink:0;', textContent:'${(profile.name || profile.username || "?").trim().charAt(0).toUpperCase()}'}))" />`
      : `<div style="width:56px;height:56px;border-radius:50%;background:var(--color-secondary);display:flex;align-items:center;justify-content:center;color:#fff;font-family:var(--font-display);font-weight:700;font-size:20px;flex-shrink:0;">
              ${(profile.name || profile.username || "?").trim().charAt(0).toUpperCase()}
            </div>`
    }
      <div style="display:flex;flex-direction:column;gap:2px;flex:1;">
        <div style="font-family:var(--font-display);font-weight:700;font-size:17px;color:var(--color-body);">${escapeHtml(profile.name)}</div>
        <div style="font-size:13px;color:var(--color-caption);">@${escapeHtml(profile.username)}</div>
        <div id="profileRankBadge" class="profile-rank-badge">
          ${r.iconUrl ? `<img src="${r.iconUrl}" alt="" style="width:18px;height:18px;" />` : `<i class="fi fi-sr-star"></i>`}
          <span>${r.name}</span>
          <span class="profile-rank-arrow">›</span>
        </div>
        <div class="profile-rank-progress">
          <div class="profile-rank-progress__bar">
            <div class="profile-rank-progress__fill" style="width:${rp.progress}%"></div>
          </div>
          <span class="profile-rank-progress__label">${rp.next ? `${totalScore || 0}/${rp.next}` : "MAX"}</span>
        </div>
      </div>
    </div>

    <div style="display:flex;flex-direction:column;gap:10px;font-size:14px;">
      <div style="display:flex;justify-content:space-between;">
        <span style="color:var(--color-caption);" data-i18n="profile.fieldEmail">${t("profile.fieldEmail")}</span>
        <span>${escapeHtml(user.email || "")}</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span style="color:var(--color-caption);" data-i18n="profile.fieldFacebook">${t("profile.fieldFacebook")}</span>
        <span>${profile.facebook ? escapeHtml(profile.facebook) : "�"}</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span style="color:var(--color-caption);" data-i18n="profile.fieldInstagram">${t("profile.fieldInstagram")}</span>
        <span>${profile.instagram ? escapeHtml(profile.instagram) : "�"}</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span style="color:var(--color-caption);" data-i18n="profile.fieldNewsletter">${t("profile.fieldNewsletter")}</span>
        <span data-i18n="${profile.newsletterOptIn ? "profile.newsletterAllowed" : "profile.newsletterDenied"}">${profile.newsletterOptIn ? t("profile.newsletterAllowed") : t("profile.newsletterDenied")}</span>
      </div>
    </div>

    <a href="complete-profile.html?edit=1" class="btn-secondary" style="display:block;text-align:center;text-decoration:none;margin-top:18px;" data-i18n="profile.editProfile">${t("profile.editProfile")}</a>

    <button id="installPwaBtn" class="btn-secondary" style="display:flex;text-align:center;margin-top:10px;cursor:pointer;width:100%;align-items:center;justify-content:center;gap:8px;" data-i18n="profile.installApp">${t("profile.installApp")}</button>
    <p id="installDesc" style="display:flex;font-size:12px;color:var(--color-caption);margin:6px 0 0;text-align:center;" data-i18n="profile.installDesc">${t("profile.installDesc")}</p>
  `;

  const installBtn = card.querySelector("#installPwaBtn");
  const installDesc = card.querySelector("#installDesc");
  let deferredPrompt = null;

  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;

  function hideInstallUi() {
    installBtn.style.display = "none";
    installDesc.style.display = "none";
  }

  if (isStandalone) {
    hideInstallUi();
  } else if (isIos) {
    installBtn.style.display = "flex";
    installDesc.style.display = "block";
    installBtn.addEventListener("click", () => {
      const overlay = document.createElement("div");
      overlay.id = "installIosModal";
      overlay.style.cssText = "position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;padding:24px;animation:vu-fade-in 0.2s ease";
      overlay.innerHTML = `
        <style>
          #installIosModal .ii-backdrop{position:absolute;inset:0;background:rgba(0,0,0,0.45);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
          #installIosModal .ii-card{position:relative;z-index:1;background:#fff;border-radius:20px;padding:32px 24px 28px;max-width:340px;width:100%;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,0.15);animation:vu-slide-in 0.3s cubic-bezier(0.34,1.56,0.64,1)}
          #installIosModal .ii-icon{width:56px;height:56px;margin:0 auto 16px;border-radius:50%;background:linear-gradient(135deg,var(--color-primary),var(--color-secondary));display:flex;align-items:center;justify-content:center;color:#fff;font-size:24px}
          #installIosModal h2{font-family:var(--font-display);font-size:18px;font-weight:700;color:var(--color-heading);margin:0 0 8px}
          #installIosModal p{font-size:13px;color:var(--color-caption);margin:0 0 24px;line-height:1.5}
          #installIosModal .ii-btn{width:100%;padding:14px;border:none;border-radius:12px;font-weight:700;font-size:15px;cursor:pointer;background:linear-gradient(135deg,var(--color-primary),var(--color-secondary));color:#fff}
          #installIosModal .ii-btn:active{transform:scale(0.97)}
          #installIosModal .ii-btn-secondary{width:100%;padding:14px;border:none;border-radius:12px;margin-top:10px;font-weight:600;font-size:14px;cursor:pointer;background:var(--color-bg);color:var(--color-caption)}
        </style>
        <div class="ii-backdrop"></div>
        <div class="ii-card">
          <div class="ii-icon"><i class="fi fi-sr-arrow-up-from-bracket" style="font-size:26px"></i></div>
          <h2>${t("profile.installHowTo")}</h2>
          <p>${t("profile.installIosGuide")}</p>
          <button class="ii-btn" id="iiGotIt">${t("common.gotIt")}</button>
          <button class="ii-btn-secondary" id="iiDismiss">${t("common.cancel")}</button>
        </div>
      `;
      document.body.appendChild(overlay);
      overlay.querySelector("#iiGotIt").addEventListener("click", () => overlay.remove());
      overlay.querySelector("#iiDismiss").addEventListener("click", () => overlay.remove());
      overlay.querySelector(".ii-backdrop").addEventListener("click", () => overlay.remove());
    });
  } else {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
      installBtn.style.display = "flex";
      installDesc.style.display = "block";
    });

    installBtn.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        hideInstallUi();
      }
      deferredPrompt = null;
    });

    window.addEventListener("appinstalled", hideInstallUi);
  }

  const badge = card.querySelector("#profileRankBadge");
  if (badge) {
    badge.dataset.totalScore = totalScore || 0;
    badge.addEventListener("click", function () {
      showRankModal(card, parseInt(this.dataset.totalScore) || 0);
    });
  }
}

function showRankModal(container, totalScore) {
  const existing = container.querySelector(".rank-detail-overlay");
  if (existing) existing.remove();

  const ranks = getRanks();

  const overlay = document.createElement("div");
  overlay.className = "rank-detail-overlay";
  overlay.innerHTML = `
    <div class="rank-detail-modal">
      <button class="rank-detail-close" id="rankDetailClose"><i class="fi fi-sr-cross"></i></button>
      <h3 class="rank-detail-title">${t("rank.title")}</h3>
      <div class="rank-detail-list">
        ${ranks.map((tier, i) => {
    const unlocked = totalScore >= (tier.minScore ?? 0);
    const isLast = i === ranks.length - 1;
    const nextRank = !isLast ? ranks[i + 1] : null;
    const scoreLabel = tier.minScore === 0
      ? t("rank.start")
      : isLast
        ? t("rank.max")
        : `${tier.minScore}+ ${t("rank.points")}`;
    return `
            <div class="rank-detail-item ${unlocked ? "rank-detail-item--unlocked" : ""}">
              <div class="rank-detail-item__icon">${tier.iconUrl ? `<img src="${tier.iconUrl}" alt="" style="width:28px;height:28px;" />` : `<span class="fi fi-sr-star" style="color:${unlocked ? "var(--color-primary)" : "var(--color-caption)"}"></span>`}</div>
              <div class="rank-detail-item__info">
                <div class="rank-detail-item__name">${tier.name}</div>
                <div class="rank-detail-item__score">${scoreLabel}</div>
              </div>
              ${unlocked ? `<div class="rank-detail-item__check"><i class="fi fi-sr-check"></i></div>` : `<div class="rank-detail-item__lock"><i class="fi fi-sr-lock"></i></div>`}
            </div>
          `;
  }).join("")}
      </div>
      <div class="rank-detail-footer">
        ${t("rank.currentLabel")} <strong>${totalScore}</strong> ${t("rank.points")}
      </div>
    </div>
  `;

  container.appendChild(overlay);

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("#rankDetailClose")) {
      overlay.remove();
    }
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}
