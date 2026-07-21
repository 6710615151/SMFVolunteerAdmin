import { onAuthChange } from "../services/auth-service.js";
import { getProfile } from "../services/profile-service.js";
import { listenMyJoinedGroups } from "../services/group-service.js";
import { listenGroups } from "../services/data-center-service.js";
import { languageService } from "../i18n/languageService.js";
import { openLanguageSheet } from "../i18n/languageSelector.js";
import { registerPageCleanup, navigateToTab } from "../js/app.js";
import { getRank, loadRanks } from "../services/rank-service.js";

const t = languageService.t.bind(languageService);

function getGreetingKey() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "home.greeting.morning";
  if (hour >= 12 && hour < 17) return "home.greeting.afternoon";
  if (hour >= 17 && hour < 21) return "home.greeting.evening";
  return "home.greeting.night";
}

export function render(container) {
  const state = { uid: null, name: "", username: "", avatarUrl: "", joinedCount: 0, ongoingCount: 0, totalScore: 0, listeners: [], heroTimer: null, heroIndex: 0 };

  container.innerHTML = `
    <div class="screen" style="padding-top: 24px;">
      <div class="glass-card placeholder-block" id="homeCard">
        <p>${t("common.loading")}</p>
      </div>
    </div>
  `;

  const teardown = () => {
    clearInterval(state.heroTimer);
    state.heroTimer = null;
    state.listeners.forEach((sub) => sub.unsub?.());
    state.listeners.length = 0;
    languageService.removeListener(onLangChange);
    unsubAuth();
  };
  registerPageCleanup(teardown);

  const onLangChange = () => {
    renderDashboard(container, state);
  };
  languageService.addListener(onLangChange);

  const unsubAuth = onAuthChange((user) => {
    if (!user) return;
    unsubAuth();
    state.uid = user.uid;

    getProfile(user.uid).then(async (profile) => {
      state.name = profile?.name || profile?.username || "";
      state.username = profile?.username || "";
      state.avatarUrl = profile?.avatarUrl || "";
      await loadRanks();

      const unsubJoined = listenMyJoinedGroups(state.uid, (joined) => {
        const joinedIds = Object.keys(joined || {});
        state.joinedCount = 0;

        // Calculate total score from completed missions
        state.totalScore = Object.values(joined || {}).reduce((sum, info) => {
          if (info && info.missionComplete && typeof info.score === "number") {
            return sum + info.score;
          }
          return sum;
        }, 0);

        const subGroups = listenGroups(languageService.getCurrentLanguage(), (groups) => {
          const active = groups.filter((g) => {
            const status = g.status || "upcoming";
            return (status === "ongoing" || status === "upcoming") && !!joined[g.id];
          });
          state.ongoingCount = active.length;
          state.joinedCount = active.length;
          renderDashboard(container, state);
        });
        state.listeners.push(subGroups);
      });
      state.listeners.push({ unsub: unsubJoined });

      renderDashboard(container, state);
    });
  });
}

function renderDashboard(container, state) {
  const welcomeName = state.name || t("home.defaultWelcomeName");
  const hasJoined = state.joinedCount > 0;
  const greetingText = t(getGreetingKey());

  container.innerHTML = `
    <div class="screen" style="padding-top: 24px;">
      <div class="home-top-bar" data-animate="greeting">
        <div class="home-top-bar__left">
          ${state.avatarUrl
            ? `<img class="home-top-bar__avatar" src="${escapeHtml(state.avatarUrl)}" alt=""
                 onerror="this.replaceWith(Object.assign(document.createElement('div'), {
                   style:'width:44px;height:44px;border-radius:50%;background:var(--color-secondary);display:flex;align-items:center;justify-content:center;color:#fff;font-family:var(--font-display);font-weight:700;font-size:17px;flex-shrink:0;border:2px solid var(--color-border);box-shadow:0 2px 8px rgba(15,23,42,0.06);',
                   textContent:'${(welcomeName).trim().charAt(0).toUpperCase()}'
                 }))" />`
            : `<div class="home-top-bar__avatar-fallback">${(welcomeName).trim().charAt(0).toUpperCase()}</div>`
          }
          <div class="home-top-bar__greeting">
            <div class="home-top-bar__greeting-time">${greetingText}</div>
            <div class="home-top-bar__greeting-name">${escapeHtml(welcomeName)}</div>
          </div>
        </div>
        <div class="home-top-bar__actions">
          <button class="home-top-bar__btn" id="homeLangBtn"><i class="fi fi-sr-globe"></i></button>
        </div>
      </div>

      <div class="home-hero-carousel" data-animate="hero">
        <div class="home-hero-carousel__track" id="heroTrack">
          <div class="home-hero-slide" data-hero="0">
            <img class="home-hero-slide__bg" src="https://res.cloudinary.com/liq2wtib/image/upload/v1784563714/%E0%B8%94%E0%B8%B5%E0%B9%84%E0%B8%8B%E0%B8%99%E0%B9%8C%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B8%A2%E0%B8%B1%E0%B8%87%E0%B9%84%E0%B8%A1%E0%B9%88%E0%B9%84%E0%B8%94%E0%B9%89%E0%B8%95%E0%B8%B1%E0%B9%89%E0%B8%87%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD_6_iuopwl.png" alt="" loading="lazy" />
            <div class="home-hero-slide__overlay"></div>
            <div class="home-hero-slide__content">
              <h1 class="home-hero-slide__title">${t("home.heroTitle")}</h1>
              <p class="home-hero-slide__desc">${t("home.heroSub")}</p>
            </div>
          </div>
          <div class="home-hero-slide" data-hero="1">
            <img class="home-hero-slide__bg" src="https://res.cloudinary.com/a4mxuj2w/image/upload/v1784527491/%E0%B8%94%E0%B8%B5%E0%B9%84%E0%B8%8B%E0%B8%99%E0%B9%8C%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B8%A2%E0%B8%B1%E0%B8%87%E0%B9%84%E0%B8%A1%E0%B9%88%E0%B9%84%E0%B8%94%E0%B9%89%E0%B8%95%E0%B8%B1%E0%B9%89%E0%B8%87%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD_6_lzjgzq.png" alt="" loading="lazy" />
            <div class="home-hero-slide__overlay"></div>
            <div class="home-hero-slide__content">
              <h1 class="home-hero-slide__title">${t("home.heroSlide2Title")}</h1>
              <p class="home-hero-slide__desc">${t("home.heroSlide2Sub")}</p>
              <div class="home-hero-slide__action">
                <button class="home-hero-slide__btn" data-hero-nav="groups">
                  <i class="fi fi-sr-users"></i> ${t("home.heroSlide2Cta")}
                </button>
              </div>
            </div>
          </div>
          <div class="home-hero-slide" data-hero="2">
            <img class="home-hero-slide__bg" src="https://res.cloudinary.com/a4mxuj2w/image/upload/v1784527484/%E0%B8%94%E0%B8%B5%E0%B9%84%E0%B8%8B%E0%B8%99%E0%B9%8C%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B8%A2%E0%B8%B1%E0%B8%87%E0%B9%84%E0%B8%A1%E0%B9%88%E0%B9%84%E0%B8%94%E0%B9%89%E0%B8%95%E0%B8%B1%E0%B9%89%E0%B8%87%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD_7_atvzyk.png" alt="" loading="lazy" />
            <div class="home-hero-slide__overlay"></div>
            <div class="home-hero-slide__content">
              <h1 class="home-hero-slide__title">${t("home.heroSlide3Title")}</h1>
              <p class="home-hero-slide__desc">${t("home.heroSlide3Sub")}</p>
              <div class="home-hero-slide__action">
                <button class="home-hero-slide__btn" data-hero-nav="cleanups">
                  <i class="fi fi-sr-users"></i> ${t("home.heroSlide3Cta")}
                </button>
              </div>
            </div>
          </div>
          <div class="home-hero-slide" data-hero="3">
            <img class="home-hero-slide__bg" src="https://res.cloudinary.com/a4mxuj2w/image/upload/v1784527477/%E0%B8%94%E0%B8%B5%E0%B9%84%E0%B8%8B%E0%B8%99%E0%B9%8C%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B8%A2%E0%B8%B1%E0%B8%87%E0%B9%84%E0%B8%A1%E0%B9%88%E0%B9%84%E0%B8%94%E0%B9%89%E0%B8%95%E0%B8%B1%E0%B9%89%E0%B8%87%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD_9_aj2bev.png" alt="" loading="lazy" />
            <div class="home-hero-slide__overlay"></div>
            <div class="home-hero-slide__content">
              <h1 class="home-hero-slide__title">${t("home.heroSlide4Title")}</h1>
              <p class="home-hero-slide__desc">${t("home.heroSlide4Sub")}</p>
              <div class="home-hero-slide__action">
                <button class="home-hero-slide__btn" data-hero-nav="events">
                  <i class="fi fi-sr-sparkles"></i> ${t("home.heroSlide4Cta")}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div class="home-hero-carousel__dots" id="heroDots">
          <button class="home-hero-dot active" data-dot="0" aria-label="Slide 1"></button>
          <button class="home-hero-dot" data-dot="1" aria-label="Slide 2"></button>
          <button class="home-hero-dot" data-dot="2" aria-label="Slide 3"></button>
          <button class="home-hero-dot" data-dot="3" aria-label="Slide 4"></button>
        </div>
      </div>

      <div class="home-stats" data-animate="stats">
        <div class="home-stat-card" data-animate="stat" style="--i:0">
          <div class="home-stat-card__value">${state.joinedCount}</div>
          <div class="home-stat-card__label">${t("home.groupsTitle")}</div>
        </div>
        <div class="home-stat-card" data-animate="stat" style="--i:1">
          <div class="home-stat-card__value">${state.ongoingCount}</div>
          <div class="home-stat-card__label">${t("home.missions")}</div>
        </div>
        <div class="home-stat-card home-stat-card--rank" data-animate="stat" style="--i:2">
          ${(() => { const r = getRank(state.totalScore); return `
            <div class="home-stat-card__rank-icon" style="color:${r.color}">${r.iconUrl ? `<img src="${r.iconUrl}" alt="" />` : `<i class="fi fi-sr-star"></i>`}</div>
            <div class="home-stat-card__rank-name" style="color:${r.color}">${r.name}</div>
          `; })()}
          <div class="home-stat-card__label">${t("home.rank")}</div>
        </div>
      </div>

      <div class="home-quick-links" data-animate="cards">
        <button class="home-quick-link" id="goGroups" data-animate="card" style="--i:0">
          <span class="home-quick-link__icon home-quick-link__icon--groups"><i class="fi fi-sr-users"></i></span>
          <div class="home-quick-link__body">
            <div class="home-quick-link__title">${t("home.groupsTitle")}</div>
            <div class="home-quick-link__desc">${hasJoined ? t("home.joinedGroups", { count: state.joinedCount }) : t("home.noGroups")}</div>
          </div>
          <span class="home-quick-link__arrow">›</span>
        </button>

        <button class="home-quick-link" id="goCleanups" data-animate="card" style="--i:1">
          <span class="home-quick-link__icon home-quick-link__icon--cleanups"><i class="fi fi-sr-users"></i></span>
          <div class="home-quick-link__body">
            <div class="home-quick-link__title">${t("home.cleanupsTitle")}</div>
            <div class="home-quick-link__desc">${t("home.cleanupsDesc")}</div>
          </div>
          <span class="home-quick-link__arrow">›</span>
        </button>

        <button class="home-quick-link" id="goEvents" data-animate="card" style="--i:2">
          <span class="home-quick-link__icon home-quick-link__icon--events"><i class="fi fi-sr-sparkles"></i></span>
          <div class="home-quick-link__body">
            <div class="home-quick-link__title">${t("home.eventsTitle")}</div>
            <div class="home-quick-link__desc">${t("home.eventsDesc")}</div>
          </div>
          <span class="home-quick-link__arrow">›</span>
        </button>

        <button class="home-quick-link" id="goProfile" data-animate="card" style="--i:3">
          <span class="home-quick-link__icon home-quick-link__icon--profile"><i class="fi fi-sr-circle-user"></i></span>
          <div class="home-quick-link__body">
            <div class="home-quick-link__title">${t("home.profileTitle")}</div>
            <div class="home-quick-link__desc">${t("home.profileDesc")}</div>
          </div>
          <span class="home-quick-link__arrow">›</span>
        </button>
      </div>
    </div>
  `;

  container.querySelector("#goGroups").addEventListener("click", () => navigateToTab("groups"));
  container.querySelector("#goCleanups").addEventListener("click", () => navigateToTab("cleanups"));
  container.querySelector("#goEvents").addEventListener("click", () => navigateToTab("events"));
  container.querySelector("#goProfile").addEventListener("click", () => navigateToTab("profile"));
  container.querySelector("#homeLangBtn")?.addEventListener("click", () => openLanguageSheet());

  container.querySelectorAll("[data-hero-nav]").forEach((btn) => {
    btn.addEventListener("click", () => navigateToTab(btn.dataset.heroNav));
  });

  const track = container.querySelector("#heroTrack");
  const dots = container.querySelectorAll(".home-hero-dot");
  const totalSlides = 4;

  function goToSlide(index) {
    state.heroIndex = index;
    track.style.transform = `translateX(-${index * 100}%)`;
    dots.forEach((d, i) => d.classList.toggle("active", i === index));
  }

  dots.forEach((dot) => {
    dot.addEventListener("click", () => {
      clearInterval(state.heroTimer);
      goToSlide(Number(dot.dataset.dot));
      startHeroTimer();
    });
  });

  let touchStartX = 0;
  track.addEventListener("touchstart", (e) => {
    touchStartX = e.touches[0].clientX;
    clearInterval(state.heroTimer);
  }, { passive: true });
  track.addEventListener("touchend", (e) => {
    const diff = touchStartX - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 40) {
      const next = diff > 0
        ? (state.heroIndex + 1) % totalSlides
        : (state.heroIndex - 1 + totalSlides) % totalSlides;
      goToSlide(next);
    }
    startHeroTimer();
  }, { passive: true });

  function startHeroTimer() {
    clearInterval(state.heroTimer);
    state.heroTimer = setInterval(() => {
      goToSlide((state.heroIndex + 1) % totalSlides);
    }, 5000);
  }
  startHeroTimer();
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}
