// ============================================================
// Mission Flow
// The locked sequence a volunteer goes through for a role:
//   Tutorials (comic/e-book swipe reader) -> Quiz (tinder swipe yes/no,
//     needs >=70% correct to pass or the quiz restarts) -> [only if the
//     group is "ongoing"] To-do checklist (progress bar) -> Photo upload -> Done
//
// Entered from pages/groups.js. While any screen in here is open, the
// bottom nav is hidden and the hardware/browser back gesture is
// blocked (see lockNavigation) so a stray swipe can't lose progress —
// but every screen also has an explicit "Back to group" button that
// saves exactly where the volunteer left off (see persistProgress /
// services/group-service.js: setFlowProgress) and returns to the
// caller (opts.onExit) on purpose. Reopening the flow later (opts.resume)
// picks back up at that same step instead of starting over.
//
// A status panel is shown on every screen: which role, which stage,
// and overall percent complete — so it's always clear what's left.
// ============================================================
import { completeRoleTraining, completeGroupMission, setTodoProgress, setFlowProgress, clearFlowProgress, hasCompletedRoleTraining } from "../services/group-service.js";
import { uploadMissionPhoto } from "../services/storage-service.js";
import { getRole } from "../services/data-center-service.js";
import { languageService } from "../i18n/languageService.js";

const t = languageService.t.bind(languageService);

const PASS_THRESHOLD = 0.7; // must get at least 70% of quiz questions right to proceed

/**
 * Locks the bottom nav + hardware/browser back gesture. Returns an unlock fn.
 */
// Module-level lock counter — incremented on every lock, decremented on
// every unlock. The navbar is hidden while the counter > 0, and restored
// the moment it drops back to zero. This handles nested/concurrent locks
// correctly regardless of what nav.style.display was before.
let _navLockCount = 0;

// Every active lock's unlock fn, so a hard teardown (e.g. the user
// switches bottom-nav tabs mid-mission, which tears down the page
// without going through finish()/exit()) can release them all and
// restore the navbar instead of leaving it hidden forever.
const _activeUnlocks = new Set();

function _setNavVisible(visible) {
  const nav = document.getElementById("nav-container");
  if (!nav) return;
  nav.style.display = visible ? "" : "none";
}

/**
 * Release every outstanding navigation lock and restore the navbar.
 * Called by the page shell's teardown so leaving a tab mid-mission can
 * never strand the UI with a hidden navbar or leaked popstate handlers.
 */
export function forceUnlockNavigation() {
  for (const unlock of [..._activeUnlocks]) unlock();
  _activeUnlocks.clear();
}

function lockNavigation() {
  _navLockCount++;
  if (_navLockCount === 1) _setNavVisible(false); // first lock — hide

  // Push two sentinel states so even a fast double-back gesture has a
  // buffer before it can leave the mission flow.
  try {
    history.pushState({ missionLock: true }, "");
    history.pushState({ missionLock: true }, "");
  } catch {
    // no-op — history API unavailable, best effort only
  }

  // When the user triggers a back gesture, push the sentinel again so
  // the next gesture still hits it. We use a flag to avoid re-entrancy.
  let blocking = false;
  const blockPop = () => {
    if (blocking) return;
    blocking = true;
    try {
      history.pushState({ missionLock: true }, "");
    } catch {
      // no-op
    }
    setTimeout(() => { blocking = false; }, 50);
  };

  const blockUnload = (e) => {
    e.preventDefault();
    e.returnValue = "";
  };
  window.addEventListener("popstate", blockPop);
  window.addEventListener("beforeunload", blockUnload);

  let unlocked = false;
  const unlock = () => {
    if (unlocked) return; // idempotent — safe to call twice
    unlocked = true;
    _activeUnlocks.delete(unlock);
    window.removeEventListener("popstate", blockPop);
    window.removeEventListener("beforeunload", blockUnload);
    _navLockCount = Math.max(0, _navLockCount - 1);
    if (_navLockCount === 0) _setNavVisible(true); // last unlock — show
  };
  _activeUnlocks.add(unlock);
  return unlock;
}

/**
 * Run a role's training (tutorials then quiz), optionally followed by
 * the locked mission (to-do + photo) if `withMission` is true and the
 * group is ongoing. Calls onDone({ trained, missionCompleted }) once
 * the whole chain is finished (or dismissed, if allowed to be).
 *
 * @param {HTMLElement} container
 * @param {object} opts
 * @param {string} opts.uid
 * @param {object} opts.role - { id, name, description, updatedAt, tutorials, quizzes, todos }
 * @param {object} opts.group - the group this training/mission belongs to (required — training is scoped per group)
 * @param {boolean} [opts.skipTraining] - role training already done for this group, on the current role version
 * @param {boolean} opts.withMission - whether to continue into the to-do + photo mission after training
 * @param {Record<string, boolean>} [opts.todoProgress]
 * @param {{stage: "tutorial"|"quiz"|"todo"|"upload", index?: number, score?: {correct:number,total:number}} | null} [opts.resume] - resume a previously left-off flow at this exact step
 * @param {(result: {trained: boolean, missionCompleted: boolean, exited?: boolean}) => void} onDone
 * @param {() => void} [opts.onExit] - called when the volunteer taps "Back to group" mid-flow; progress is saved first
 */
export function runMissionFlow(container, opts, onDone) {
  // Defend against a role doc that's missing its content arrays (e.g. a
  // role configured in the Data Center with no tutorials/quizzes/todos
  // yet). Every downstream screen reads `.length` on these, so a missing
  // field would throw and leave the volunteer stuck on a blank screen.
  if (opts.role) {
    opts.role.tutorials = Array.isArray(opts.role.tutorials) ? opts.role.tutorials : [];
    opts.role.quizzes = Array.isArray(opts.role.quizzes) ? opts.role.quizzes : [];
    opts.role.todos = Array.isArray(opts.role.todos) ? opts.role.todos : [];
    if (opts.role.name == null) opts.role.name = "";
  }

  const unlock = lockNavigation();

  // Track the current screen so we can re-render it when language changes.
  let currentRenderer = null;

  const state = {
    ...opts,
    unlock,
    finish(result) {
      unlock();
      languageService.removeListener(onLangChange);
      if (state.group) clearFlowProgress(state.uid, state.group.id).catch(() => {});
      onDone(result);
    },
    exit() {
      unlock();
      languageService.removeListener(onLangChange);
      if (opts.onExit) opts.onExit();
      else onDone({ trained: false, missionCompleted: false, exited: true });
    },
  };

  // Re-render the current screen in-place when language changes.
  // currentRenderer is set by each show* function before it renders.
  const onLangChange = () => {
    if (currentRenderer && document.body.contains(container)) {
      currentRenderer();
    }
  };
  languageService.addListener(onLangChange);

  // Expose setter so each show* can register itself as the active renderer.
  state.setRenderer = (fn) => { currentRenderer = fn; };

  const resume = opts.resume;
  if (resume?.stage === "upload" && state.withMission) {
    showPhotoUpload(container, state, true /* skipOnboarding — resuming mid-flow */);
    return;
  }
  if (resume?.stage === "todo" && state.withMission) {
    showChecklist(container, state, true /* skipOnboarding — resuming mid-flow */);
    return;
  }
  if (resume?.stage === "quiz" && state.role.quizzes.length > 0) {
    showQuiz(container, state, resume.index || 0, resume.score || { correct: 0, total: 0 }, true /* skipOnboarding — resuming mid-flow */);
    return;
  }
  if (resume?.stage === "tutorial" && state.role.tutorials.length > 0) {
    showTutorials(container, state, resume.index || 0, true /* skipOnboarding — resuming mid-flow */);
    return;
  }

  if (opts.skipTraining === true) {
    afterTraining(container, state);
  } else if (opts.skipTraining === false) {
    startTrainingScreens(container, state);
  } else {
    // skipTraining left undefined — resolve it without blocking paint.
    // Show the onboarding/tutorial immediately; if training was already
    // completed we let the flow fast-forward once the check resolves.
    startTrainingScreens(container, state);
    if (state.group && state.uid && state.role?.id != null) {
      hasCompletedRoleTraining(
        state.uid,
        state.group.id,
        state.role.id,
        state.role.updatedAt || 0
      ).then((done) => {
        state.trainingDone = done;
        if (done && document.body.contains(container) && currentRenderer) {
          // Already trained: jump straight past training. Guard against
          // the volunteer having already navigated away in the meantime.
          afterTraining(container, state);
        }
      }).catch(() => { /* non-fatal — keep showing training */ });
    }
  }
}

/** Render the first training screen (tutorial or quiz) for the role. */
function startTrainingScreens(container, state) {
  if (state.role.tutorials.length > 0) {
    showTutorials(container, state, 0);
  } else if (state.role.quizzes.length > 0) {
    showQuiz(container, state, 0);
  } else {
    finishTraining(container, state);
  }
}

/** Save exactly where the volunteer is inside the flow, for resuming later. */
function persistProgress(state, progress) {
  if (!state.group) return;
  setFlowProgress(state.uid, state.group.id, progress).catch((err) => console.warn("saving mission progress failed:", err));
}

async function finishTraining(container, state) {
  try {
    await completeRoleTraining(state.uid, state.group.id, state.role.id, state.role.updatedAt || 0);
  } catch (err) {
    // Write failed — log it but don't block the volunteer from continuing.
    // The training completion will be re-attempted next time they enter the group.
    console.warn("completeRoleTraining failed (non-fatal):", err);
  }
  afterTraining(container, state);
}

function afterTraining(container, state) {
  if (state.withMission) {
    showChecklist(container, state, false /* show onboarding */);
  } else {
    state.finish({ trained: true, missionCompleted: false });
  }
}

// ------------------------------------------------------------
// Shared topbar + always-visible status panel: which role, which
// stage, overall percent complete, and the "Back to group" exit button
// that saves progress before leaving.
// ------------------------------------------------------------
const STAGE_LABEL = {
  get tutorial() { return `<i class="fi fi-sr-book-open-reader"></i> ${t("missionFlow.stages.tutorial")}`; },
  get quiz()     { return `<i class="fi fi-sr-brain"></i> ${t("missionFlow.stages.quiz")}`; },
  get todo()     { return `<i class="fi fi-sr-list-check"></i> ${t("missionFlow.stages.todo")}`; },
  get upload()   { return `<i class="fi fi-sr-camera"></i> ${t("missionFlow.stages.upload")}`; },
};

function stageList(state) {
  const stages = [];
  if (state.role.tutorials.length > 0) stages.push("tutorial");
  if (state.role.quizzes.length > 0) stages.push("quiz");
  if (state.withMission) {
    if ((state.role.todos || []).length > 0) stages.push("todo");
    stages.push("upload");
  }
  return stages;
}

function overallPercent(state, stage, fraction = 0) {
  const stages = stageList(state);
  const idx = stages.indexOf(stage);
  if (idx === -1 || stages.length === 0) return 0;
  const clampedFraction = Math.max(0, Math.min(1, fraction));
  return Math.round(((idx + clampedFraction) / stages.length) * 100);
}

function missionTopbar(state, { stage, fraction = 0, extraDots = "" } = {}) {
  const pct = overallPercent(state, stage, fraction);
  const nearDone = pct >= 75 && pct < 100;
  const stageHtml = STAGE_LABEL[stage] || "";
  const stageTextPlain = t(`missionFlow.stages.${stage}`) || stage || "";
  const stageStatusHtml = pct >= 100
    ? `<i class="fi fi-sr-party-horn"></i> ${t("missionFlow.allDone")}`
    : nearDone
    ? `<i class="fi fi-sr-star"></i> ${t("missionFlow.almostDone")}`
    : stageHtml;
  return `
    <div class="mission-topbar">
      <div class="mission-topbar__row">
        <button class="mission-exit-btn" id="missionExitBtn" type="button"><i class="fi fi-sr-angle-small-left"></i> ${t("missionFlow.backToGroup")}</button>
        <span class="mission-topbar__label">${escapeHtml(state.role.name)} · ${escapeHtml(stageTextPlain)}</span>
      </div>
      ${extraDots}
      <div class="mission-status-panel glass-card">
        <div class="mission-status-panel__row">
          <span class="mission-status-panel__role"><i class="fi fi-sr-user"></i> ${t("missionFlow.roleLabel")} <strong>${escapeHtml(state.role.name)}</strong></span>
          <span class="mission-status-panel__stage" id="missionTopbarStage">${stageStatusHtml}</span>
        </div>
        <div class="mission-progress-bar mission-progress-bar--slim"><div class="mission-progress-bar__fill" id="missionTopbarFill" style="width:${pct}%"></div></div>
      </div>
    </div>
  `;
}

function wireExitButton(container, state) {
  const btn = container.querySelector("#missionExitBtn");
  if (btn) btn.addEventListener("click", () => state.exit());
}

// ------------------------------------------------------------
// Tutorials — Comic/e-book style reader. Every page sits side-by-side
// in one horizontally-scrolling, scroll-snapping strip (its own
// dedicated onboarding screen, kept separate from the stacked
// tinder-swipe cards used for the quiz below) — swipe right with a
// finger, drag, or tap "Next page" to keep reading. Native scrolling
// drives it, so it can never get stuck the way a custom
// pointer-drag-only gesture could.
// ------------------------------------------------------------
function showTutorials(container, state, currentIndex, skipOnboarding = false) {
  // Register renderer so language change re-renders at the same page.
  state.setRenderer?.(() => showTutorials(container, state, currentIndex, true));

  // Show onboarding overlay before the very first tutorial (never on resume)
  if (currentIndex === 0 && !skipOnboarding) {
    showTutorialOnboarding(container, state);
    return;
  }

  const tutorials = state.role.tutorials;
  persistProgress(state, { stage: "tutorial", index: currentIndex });

  const dots = `<div class="mission-dots">${tutorials
    .map((_, i) => `<span class="mission-dot${i <= currentIndex ? " mission-dot--active" : ""}" data-dot="${i}"></span>`)
    .join("")}</div>`;

  container.innerHTML = `
    <div class="screen mission-screen">
      ${missionTopbar(state, { stage: "tutorial", fraction: currentIndex / tutorials.length, extraDots: dots })}
      <div class="tutorial-reader-wrap">
        <div class="tutorial-reader" id="tutorialReader">
      ${tutorials
        .map(
          (tut, i) => `
          <div class="tutorial-page" data-index="${i}">
            <div class="tutorial-page__card glass-card">
              ${
                tut.imageUrl
                  ? `<div class="tutorial-page__media loading"><div class="mission-media-spinner"></div><img src="${tut.imageUrl}" alt="" draggable="false" class="tutorial-page__image" loading="lazy" decoding="async" /></div>`
                  : ""
              }
                  <div class="tutorial-page__text">
                    <h2 class="tutorial-page__title">${escapeHtml(tut.name || "")}</h2>
                    <p class="tutorial-page__desc">${escapeHtml(tut.description || "")}</p>
                  </div>
                </div>
              </div>
            `
            )
            .join("")}
        </div>
        <div class="tutorial-reader-hint" id="tutHint"><i class="fi fi-sr-angle-double-small-right"></i> ${t("missionFlow.tutorials.swipeHint")}</div>
      </div>
      <button class="btn-primary tutorial-next-btn" id="tutNextBtn" type="button">${t("missionFlow.tutorials.nextPage")}</button>
    </div>
  `;
  wireExitButton(container, state);

  // Load all page images up front
  container.querySelectorAll(".tutorial-page__media.loading").forEach((media) => {
    const img = media.querySelector("img");
    const clear = () => media.classList.remove("loading");
    if (img.complete) clear();
    else {
      img.addEventListener("load", clear, { once: true });
      img.addEventListener("error", clear, { once: true });
    }
  });

  const reader = container.querySelector("#tutorialReader");
  const nextBtn = container.querySelector("#tutNextBtn");
  const hint = container.querySelector("#tutHint");
  const dotEls = [...container.querySelectorAll(".mission-dot")];
  const total = tutorials.length;
  const pageWidth = () => reader.clientWidth;

  let liveIndex = currentIndex;
  const setLive = (i) => {
    liveIndex = Math.max(0, Math.min(total - 1, i));
    state.setRenderer?.(() => showTutorials(container, state, liveIndex, true));
    dotEls.forEach((d, idx) => d.classList.toggle("mission-dot--active", idx <= liveIndex));
    nextBtn.textContent = liveIndex === total - 1 ? t("missionFlow.tutorials.goToQuiz") : t("missionFlow.tutorials.nextPage");
    if (liveIndex > 0 && hint) hint.style.display = "none";
  };
  setLive(currentIndex);

  // Jump straight to the resumed page — no animation on first paint.
  // Wait one rAF so the browser has laid out the reader and clientWidth
  // is non-zero before we set scrollLeft or wire the scroll listener.
  requestAnimationFrame(() => {
    reader.scrollLeft = currentIndex * pageWidth();

    const goTo = (i, smooth = true) => {
      reader.scrollTo({ left: i * pageWidth(), behavior: smooth ? "smooth" : "auto" });
    };

    // Use passive scroll listener so the browser never treats it as a
    // blocking gesture and can't mistake it for a swipe-back action.
    // Guard against pageWidth() === 0 (layout not ready yet).
    let scrollTimer = null;
    let hasTriggeredNext = false;
    reader.addEventListener("scroll", () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        const w = pageWidth();
        if (w === 0) return; // layout not ready — ignore
        
        const currentScroll = reader.scrollLeft;
        const maxScroll = (total - 1) * w;
        
        // If we're on the last page and scroll past the threshold
        if (liveIndex === total - 1 && currentScroll > maxScroll + 30 && !hasTriggeredNext) {
          hasTriggeredNext = true;
          if (state.role.quizzes.length > 0) {
            showQuiz(container, state, 0);
          } else {
            finishTraining(container, state);
          }
          return;
        }
        
        const i = Math.round(reader.scrollLeft / w);
        if (i !== liveIndex) {
          setLive(i);
          hasTriggeredNext = false;
        }
        persistProgress(state, { stage: "tutorial", index: liveIndex });
      }, 120);
    }, { passive: true });

    // Cleanup resize listener when the container is replaced so it
    // doesn't accumulate across re-renders.
    const onResize = () => goTo(liveIndex, false);
    window.addEventListener("resize", onResize, { passive: true });
    const cleanupResize = new MutationObserver(() => {
      if (!document.body.contains(reader)) {
        window.removeEventListener("resize", onResize);
        cleanupResize.disconnect();
      }
    });
    cleanupResize.observe(document.body, { childList: true, subtree: true });

    dotEls.forEach((d) => d.addEventListener("click", () => goTo(Number(d.dataset.dot))));

    nextBtn.addEventListener("click", () => {
      if (liveIndex < total - 1) {
        goTo(liveIndex + 1);
        return;
      }
      if (state.role.quizzes.length > 0) {
        showQuiz(container, state, 0);
      } else {
        finishTraining(container, state);
      }
    });
  });
}

// ------------------------------------------------------------
// Tutorial Onboarding — shown before the comic/e-book reader starts.
// Same full-screen overlay pattern as the quiz onboarding.
// Hero uses a teal/blue palette; steps explain swipe, dots, and pace.
// ------------------------------------------------------------
function showTutorialOnboarding(container, state) {
  state.setRenderer?.(() => showTutorialOnboarding(container, state));

  const total = state.role.tutorials.length;

  const overlay = document.createElement("div");
  overlay.className = "mission-onboarding tutorial-onboarding";
  overlay.innerHTML = `
    <!-- ── Hero ── -->
    <div class="mission-onboarding__hero tutorial-onboarding__hero">
      <div class="mission-onboarding__blob mission-onboarding__blob--1"></div>
      <div class="mission-onboarding__blob mission-onboarding__blob--2"></div>

      <div class="tutorial-onboarding__demo-wrap">
        <!-- Simulated e-book pages stacked behind each other -->
        <div class="tutorial-onboarding__page tutorial-onboarding__page--back2"></div>
        <div class="tutorial-onboarding__page tutorial-onboarding__page--back1"></div>
        <div class="tutorial-onboarding__page tutorial-onboarding__page--front">
          <div class="tutorial-onboarding__page-lines">
            <span></span><span></span><span></span><span></span>
          </div>
          <div class="tutorial-onboarding__page-icon">
            <i class="fi fi-sr-book-open-reader"></i>
          </div>
        </div>
        <!-- Animated swipe arrow -->
        <div class="tutorial-onboarding__swipe-arrow">
          <i class="fi fi-sr-angle-double-small-right"></i>
        </div>
      </div>

      <svg class="mission-onboarding__wave" xmlns="http://www.w3.org/2000/svg"
           viewBox="0 0 1440 48" preserveAspectRatio="none">
        <path fill="var(--color-bg)"
              d="M0,32 C360,56 1080,8 1440,32 L1440,48 L0,48 Z"/>
      </svg>
    </div>

    <!-- ── Content ── -->
    <div class="mission-onboarding__content">
      <h2 class="mission-onboarding__title">${escapeHtml(t("missionFlow.tutorials.onboarding.title"))}</h2>
      <p class="mission-onboarding__subtitle">${escapeHtml(t("missionFlow.tutorials.onboarding.subtitle", { total }))}</p>

      <div class="mission-onboarding__steps">
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--swipe">
            <i class="fi fi-sr-angle-double-small-right" style="color:var(--color-primary);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.tutorials.onboarding.stepSwipeTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.tutorials.onboarding.stepSwipeDesc"))}</span>
          </div>
        </div>
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--dots">
            <i class="fi fi-sr-circle-small" style="color:var(--color-accent);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.tutorials.onboarding.stepDotsTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.tutorials.onboarding.stepDotsDesc"))}</span>
          </div>
        </div>
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--pace">
            <i class="fi fi-sr-leaf" style="color:var(--color-accent-dark);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.tutorials.onboarding.stepPaceTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.tutorials.onboarding.stepPaceDesc"))}</span>
          </div>
        </div>
      </div>

      <button class="mission-onboarding__start-btn" id="tutOnboardingStartBtn" type="button">
        ${escapeHtml(t("missionFlow.tutorials.onboarding.startBtn"))}
      </button>
    </div>
  `;

  container.appendChild(overlay);

  overlay.querySelector("#tutOnboardingStartBtn").addEventListener("click", () => {
    overlay.style.transition = "opacity 0.35s ease";
    overlay.style.opacity = "0";
    setTimeout(() => {
      overlay.remove();
      showTutorials(container, state, 0, true /* skipOnboarding */);
    }, 320);
  });
}

// ------------------------------------------------------------
// Checklist Onboarding — shown before the to-do list opens.
// Hero uses a warm green palette. Steps explain tick, save, unlock.
// ------------------------------------------------------------
function showChecklistOnboarding(container, state) {
  state.setRenderer?.(() => showChecklistOnboarding(container, state));

  const total = (state.role.todos || []).length;

  const overlay = document.createElement("div");
  overlay.className = "mission-onboarding checklist-onboarding";
  overlay.innerHTML = `
    <!-- ── Hero ── -->
    <div class="mission-onboarding__hero checklist-onboarding__hero">
      <div class="mission-onboarding__blob mission-onboarding__blob--1"></div>
      <div class="mission-onboarding__blob mission-onboarding__blob--2"></div>

      <div class="checklist-onboarding__demo-wrap">
        <div class="checklist-onboarding__demo-card">
          ${[0, 1, 2].map((i) => `
            <div class="checklist-onboarding__demo-row checklist-onboarding__demo-row--${i}">
              <span class="checklist-onboarding__demo-check${i === 0 ? " checked" : ""}">
                ${i === 0 ? '<i class="fi fi-sr-check"></i>' : ""}
              </span>
              <span class="checklist-onboarding__demo-line"></span>
            </div>
          `).join("")}
        </div>
      </div>

      <svg class="mission-onboarding__wave" xmlns="http://www.w3.org/2000/svg"
           viewBox="0 0 1440 48" preserveAspectRatio="none">
        <path fill="var(--color-bg)"
              d="M0,32 C360,56 1080,8 1440,32 L1440,48 L0,48 Z"/>
      </svg>
    </div>

    <!-- ── Content ── -->
    <div class="mission-onboarding__content">
      <h2 class="mission-onboarding__title">${escapeHtml(t("missionFlow.checklist.onboarding.title"))}</h2>
      <p class="mission-onboarding__subtitle">${escapeHtml(t("missionFlow.checklist.onboarding.subtitle", { total }))}</p>

      <div class="mission-onboarding__steps">
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--check">
            <i class="fi fi-sr-check" style="color:var(--color-accent);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.checklist.onboarding.stepCheckTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.checklist.onboarding.stepCheckDesc"))}</span>
          </div>
        </div>
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--save">
            <i class="fi fi-sr-cloud-check" style="color:var(--color-primary);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.checklist.onboarding.stepSaveTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.checklist.onboarding.stepSaveDesc"))}</span>
          </div>
        </div>
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--unlock">
            <i class="fi fi-sr-unlock" style="color:var(--color-accent-dark);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.checklist.onboarding.stepUnlockTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.checklist.onboarding.stepUnlockDesc"))}</span>
          </div>
        </div>
      </div>

      <button class="mission-onboarding__start-btn checklist-onboarding__start-btn" id="checkOnboardingStartBtn" type="button">
        ${escapeHtml(t("missionFlow.checklist.onboarding.startBtn"))}
      </button>
    </div>
  `;

  container.appendChild(overlay);

  overlay.querySelector("#checkOnboardingStartBtn").addEventListener("click", () => {
    overlay.style.transition = "opacity 0.35s ease";
    overlay.style.opacity = "0";
    setTimeout(() => {
      overlay.remove();
      showChecklist(container, state, true /* skipOnboarding */);
    }, 320);
  });
}

// ------------------------------------------------------------
// Photo Onboarding — shown before the upload screen.
// Hero uses a purple/teal palette. Steps explain take, orient, submit.
// ------------------------------------------------------------
function showPhotoOnboarding(container, state) {
  state.setRenderer?.(() => showPhotoOnboarding(container, state));

  const overlay = document.createElement("div");
  overlay.className = "mission-onboarding photo-onboarding";
  overlay.innerHTML = `
    <!-- ── Hero ── -->
    <div class="mission-onboarding__hero photo-onboarding__hero">
      <div class="mission-onboarding__blob mission-onboarding__blob--1"></div>
      <div class="mission-onboarding__blob mission-onboarding__blob--2"></div>

      <div class="photo-onboarding__demo-wrap">
        <div class="photo-onboarding__demo-phone">
          <div class="photo-onboarding__demo-screen">
            <i class="fi fi-sr-camera"></i>
          </div>
          <div class="photo-onboarding__demo-shutter"></div>
        </div>
        <div class="photo-onboarding__demo-flash"></div>
      </div>

      <svg class="mission-onboarding__wave" xmlns="http://www.w3.org/2000/svg"
           viewBox="0 0 1440 48" preserveAspectRatio="none">
        <path fill="var(--color-bg)"
              d="M0,32 C360,56 1080,8 1440,32 L1440,48 L0,48 Z"/>
      </svg>
    </div>

    <!-- ── Content ── -->
    <div class="mission-onboarding__content">
      <h2 class="mission-onboarding__title">${escapeHtml(t("missionFlow.photo.onboarding.title"))}</h2>
      <p class="mission-onboarding__subtitle">${escapeHtml(t("missionFlow.photo.onboarding.subtitle"))}</p>

      <div class="mission-onboarding__steps">
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--camera">
            <i class="fi fi-sr-camera" style="color:var(--color-primary);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.photo.onboarding.stepPhotoTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.photo.onboarding.stepPhotoDesc"))}</span>
          </div>
        </div>
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--portrait">
            <i class="fi fi-sr-portrait" style="color:var(--color-accent);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.photo.onboarding.stepPortraitTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.photo.onboarding.stepPortraitDesc"))}</span>
          </div>
        </div>
        <div class="mission-onboarding__step">
          <div class="mission-onboarding__step-icon mission-onboarding__step-icon--submit">
            <i class="fi fi-sr-check" style="color:var(--color-accent-dark);"></i>
          </div>
          <div class="mission-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.photo.onboarding.stepSubmitTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.photo.onboarding.stepSubmitDesc"))}</span>
          </div>
        </div>
      </div>

      <button class="mission-onboarding__start-btn photo-onboarding__start-btn" id="photoOnboardingStartBtn" type="button">
        ${escapeHtml(t("missionFlow.photo.onboarding.startBtn"))}
      </button>
    </div>
  `;

  container.appendChild(overlay);

  overlay.querySelector("#photoOnboardingStartBtn").addEventListener("click", () => {
    overlay.style.transition = "opacity 0.35s ease";
    overlay.style.opacity = "0";
    setTimeout(() => {
      overlay.remove();
      showPhotoUpload(container, state, true /* skipOnboarding */);
    }, 320);
  });
}

// ------------------------------------------------------------
// Quiz Onboarding — shown before the first quiz question.
// Full-screen overlay, scrollable, uses the app's design system.
// Hero section (teal gradient + animated demo cards) sits at top;
// instruction steps + start button scroll below it.
// ------------------------------------------------------------
function showQuizOnboarding(container, state) {
  state.setRenderer?.(() => showQuizOnboarding(container, state));

  const threshold = Math.round(PASS_THRESHOLD * 100);
  const total = state.role.quizzes.length;

  const overlay = document.createElement("div");
  overlay.className = "quiz-onboarding";
  overlay.innerHTML = `
    <!-- ── Hero (gradient header with animated demo cards) ── -->
    <div class="quiz-onboarding__hero">
      <div class="quiz-onboarding__blob quiz-onboarding__blob--1"></div>
      <div class="quiz-onboarding__blob quiz-onboarding__blob--2"></div>

      <div class="quiz-onboarding__demo-wrap">
        <div class="quiz-onboarding__demo-card quiz-onboarding__demo-card--back"></div>
        <div class="quiz-onboarding__demo-card quiz-onboarding__demo-card--front">
          <div class="demo-label-yes">${escapeHtml(t("missionFlow.quiz.yes"))}</div>
          <div class="demo-label-no">${escapeHtml(t("missionFlow.quiz.no"))}</div>
          <div class="demo-card-body">
            <i class="fi fi-sr-turtle"></i>
          </div>
          <div class="quiz-onboarding__demo-card-footer">
            <p class="quiz-onboarding__demo-card-question">${escapeHtml(t("missionFlow.quiz.onboarding.demoQuestion"))}</p>
          </div>
        </div>
      </div>

      <!-- Wave SVG divider -->
      <svg class="quiz-onboarding__wave" xmlns="http://www.w3.org/2000/svg"
           viewBox="0 0 1440 48" preserveAspectRatio="none">
        <path fill="var(--color-bg)"
              d="M0,32 C360,56 1080,8 1440,32 L1440,48 L0,48 Z"/>
      </svg>
    </div>

    <!-- ── Scrollable instruction content ── -->
    <div class="quiz-onboarding__content">
      <h2 class="quiz-onboarding__title">${escapeHtml(t("missionFlow.quiz.onboarding.title"))}</h2>
      <p class="quiz-onboarding__subtitle">${escapeHtml(t("missionFlow.quiz.onboarding.subtitle", { total, threshold }))}</p>

      <div class="quiz-onboarding__steps">
        <div class="quiz-onboarding__step">
          <div class="quiz-onboarding__step-icon quiz-onboarding__step-icon--yes">
            <i class="fi fi-sr-check" style="color:var(--color-accent);"></i>
          </div>
          <div class="quiz-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.quiz.onboarding.stepYesTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.quiz.onboarding.stepYesDesc"))}</span>
          </div>
        </div>
        <div class="quiz-onboarding__step">
          <div class="quiz-onboarding__step-icon quiz-onboarding__step-icon--no">
            <i class="fi fi-sr-cross" style="color:var(--color-danger);"></i>
          </div>
          <div class="quiz-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.quiz.onboarding.stepNoTitle"))}</strong>
            <span>${escapeHtml(t("missionFlow.quiz.onboarding.stepNoDesc"))}</span>
          </div>
        </div>
        <div class="quiz-onboarding__step">
          <div class="quiz-onboarding__step-icon quiz-onboarding__step-icon--pass">
            <i class="fi fi-sr-star" style="color:var(--color-primary);"></i>
          </div>
          <div class="quiz-onboarding__step-text">
            <strong>${escapeHtml(t("missionFlow.quiz.onboarding.stepPassTitle", { threshold }))}</strong>
            <span>${escapeHtml(t("missionFlow.quiz.onboarding.stepPassDesc"))}</span>
          </div>
        </div>
      </div>

      <button class="quiz-onboarding__start-btn" id="quizOnboardingStartBtn" type="button">
        ${escapeHtml(t("missionFlow.quiz.onboarding.startBtn"))}
      </button>
    </div>
  `;

  container.appendChild(overlay);

  overlay.querySelector("#quizOnboardingStartBtn").addEventListener("click", () => {
    overlay.style.transition = "opacity 0.35s ease";
    overlay.style.opacity = "0";
    setTimeout(() => {
      overlay.remove();
      showQuiz(container, state, 0, { correct: 0, total: 0 }, true /* skipOnboarding */);
    }, 320);
  });
}

// ------------------------------------------------------------
// Quiz — Full Tinder-style stacked swipe cards.
// Question text lives inside the card (bottom overlay).
// Counter badge + progress dots show position in the deck.
// Big YES (green heart) and NO (red X) buttons below.
// ------------------------------------------------------------
function showQuiz(container, state, currentIndex, score = { correct: 0, total: 0 }, skipOnboarding = false) {
  // Register renderer so language change re-renders at the same question.
  state.setRenderer?.(() => showQuiz(container, state, currentIndex, score, true));

  persistProgress(state, { stage: "quiz", index: currentIndex, score });
  const quizzes = state.role.quizzes;

  // Track per-question correctness for the dots
  if (!state._quizDots) state._quizDots = [];

  // Build progress dots HTML
  const dotsHtml = quizzes.map((_, i) => {
    let cls = "quiz-progress-dot";
    if (i < currentIndex) {
      cls += state._quizDots[i] ? " quiz-progress-dot--done-correct" : " quiz-progress-dot--done-wrong";
    } else if (i === currentIndex) {
      cls += " quiz-progress-dot--current";
    }
    return `<span class="${cls}"></span>`;
  }).join("");

  container.innerHTML = `
    <div class="screen mission-screen quiz-tinder-screen">
      ${missionTopbar(state, { stage: "quiz", fraction: currentIndex / quizzes.length })}

      <div class="quiz-counter">
        <span class="quiz-counter__badge">${currentIndex + 1} / ${quizzes.length}</span>
      </div>
      <div class="quiz-progress-dots">${dotsHtml}</div>

      <div class="quiz-stage">
        <div class="quiz-cards-stack" id="quizCardsStack">
          ${quizzes.map((quiz, actualIndex) => {
            const rel = actualIndex - currentIndex;
            // Cards already swiped away are hidden off-screen left
            if (rel < 0) return `
              <div class="quiz-card quiz-stack-card"
                   data-index="${actualIndex}"
                   style="z-index:${quizzes.length - actualIndex};
                          transform:translateX(-700px) rotate(-25deg);
                          opacity:0;pointer-events:none;">
              </div>
            `;
            // Only render up to 3 cards deep so DOM stays light
            if (rel > 3) return "";
            const scale = 1 - rel * 0.04;
            const yOff  = rel * 10;
            const opacity = rel === 0 ? 1 : Math.max(0.5, 1 - rel * 0.18);
            return `
              <div class="quiz-card quiz-stack-card${rel === 0 ? " quiz-stack-card--top" : ""}"
                   data-index="${actualIndex}"
                   style="z-index:${quizzes.length - actualIndex};
                          transform:translateY(${yOff}px) scale(${scale});
                          opacity:${opacity};">
                ${quiz.imageUrl
                  ? `<div class="quiz-card__media">
                     <img src="${quiz.imageUrl}" alt="" draggable="false" class="quiz-card__image" loading="lazy" decoding="async" />
                   </div>`
                  : `<div class="quiz-card__blank"><i class="fi fi-sr-leaf"></i></div>`
                }
                <div class="quiz-card__overlay"></div>
                <div class="quiz-card__footer">
                  <p class="quiz-card__question">${escapeHtml(quiz.question || "")}</p>
                </div>
                <div class="quiz-flag quiz-flag--yes">${t("missionFlow.quiz.yes")}</div>
                <div class="quiz-flag quiz-flag--no">${t("missionFlow.quiz.no")}</div>
              </div>
            `;
          }).join("")}
        </div>
      </div>

      <div class="quiz-btn-row">
        <button class="quiz-btn quiz-btn--no" id="quizNoBtn" type="button" aria-label="${t("missionFlow.quiz.no")}">
          <i class="fi fi-sr-cross"></i>
        </button>
        <button class="quiz-btn quiz-btn--yes" id="quizYesBtn" type="button" aria-label="${t("missionFlow.quiz.yes")}">
          <i class="fi fi-sr-check"></i>
        </button>
      </div>
    </div>
  `;
  wireExitButton(container, state);

  // Pre-load images
  container.querySelectorAll(".quiz-card__image").forEach(img => {
    const media = img.closest(".quiz-card__media");
    if (!media) return;
    const clear = () => media.classList.remove("loading");
    if (img.complete) clear();
    else {
      img.addEventListener("load", clear, { once: true });
      img.addEventListener("error", clear, { once: true });
    }
  });

  const topCard = container.querySelector(`[data-index="${currentIndex}"]`);
  let answered = false;

  const answer = (choice) => {
    if (answered) return;
    answered = true;
    const quiz = quizzes[currentIndex];
    const correct = String(quiz.answer).toLowerCase() === choice;
    // Record correctness for dot colouring on next render
    state._quizDots[currentIndex] = correct;
    const nextScore = { correct: score.correct + (correct ? 1 : 0), total: score.total + 1 };
    flyOff(topCard, choice, () => {
      if (currentIndex + 1 < quizzes.length) {
        showQuiz(container, state, currentIndex + 1, nextScore, true);
      } else {
        state._quizDots = []; // reset for possible retake
        showQuizResults(container, state, nextScore);
      }
    });
  };

  function enableInteraction() {
    attachSwipeCard(topCard, {
      onDrag: (dx) => {
        topCard.classList.toggle("quiz-card--tilt-right", dx > 40);
        topCard.classList.toggle("quiz-card--tilt-left", dx < -40);
      },
      onRelease: (choice) => {
        if (choice) answer(choice);
        else topCard.classList.remove("quiz-card--tilt-right", "quiz-card--tilt-left");
      },
    });
  }

  enableInteraction();

  container.querySelector("#quizYesBtn").addEventListener("click", () => answer("yes"));
  container.querySelector("#quizNoBtn").addEventListener("click", () => answer("no"));

  // Show onboarding overlay the very first time (question 0, not from a resume)
  if (currentIndex === 0 && !skipOnboarding) {
    showQuizOnboarding(container, state);
  }
}

function flyOff(card, direction, onDone) {
  card.style.transition = "transform 0.45s ease, opacity 0.45s ease";
  card.style.transform = `translateX(${direction === "yes" ? 600 : -600}px) rotate(${direction === "yes" ? 30 : -30}deg)`;
  card.style.opacity = "0";
  setTimeout(onDone, 420);
}

// ------------------------------------------------------------
// Quiz results — always shows correct/wrong count. Below 70% correct,
// the volunteer must retake the quiz from question 1 before continuing.
// ------------------------------------------------------------
function showQuizResults(container, state, score) {
  // Register renderer so language change re-renders the results screen.
  state.setRenderer?.(() => showQuizResults(container, state, score));

  const pct = score.total > 0 ? Math.round((score.correct / score.total) * 100) : 0;
  const passed = score.total === 0 || score.correct / score.total >= PASS_THRESHOLD;
  const wrong = score.total - score.correct;

  container.innerHTML = `
    <div class="screen mission-screen mission-quiz-results">
      ${missionTopbar(state, { stage: "quiz", fraction: 1 })}
      <div class="glass-card quiz-results-card${passed ? " quiz-results-card--pass" : " quiz-results-card--fail"}">
        <div class="quiz-results-icon"><i class="fi ${passed ? "fi-sr-check" : "fi-sr-cross"}"></i></div>
        <h2>${passed ? t("missionFlow.results.passedTitle") : t("missionFlow.results.notYetTitle")}</h2>
        <p class="quiz-results-score">${t("missionFlow.results.score", { correct: score.correct, total: score.total, pct })}</p>
        <div class="quiz-results-breakdown">
          <span class="quiz-results-breakdown__item quiz-results-breakdown__item--correct"><i class="fi fi-sr-check"></i> ${t("missionFlow.results.correctCount", { correct: score.correct })}</span>
          <span class="quiz-results-breakdown__item quiz-results-breakdown__item--wrong"><i class="fi fi-sr-cross"></i> ${t("missionFlow.results.wrongCount", { wrong })}</span>
        </div>
        ${
          passed
            ? `<p class="quiz-results-note">${t("missionFlow.results.passNote", { threshold: Math.round(PASS_THRESHOLD * 100) })}</p>`
            : `<p class="quiz-results-note quiz-results-note--fail">${t("missionFlow.results.failNote", { threshold: Math.round(PASS_THRESHOLD * 100) })}</p>`
        }
        <button class="btn-primary" id="quizResultsBtn" type="button">${passed ? t("missionFlow.results.continueBtn") : t("missionFlow.results.retakeBtn")}</button>
      </div>
    </div>
  `;
  wireExitButton(container, state);

  container.querySelector("#quizResultsBtn").addEventListener("click", async () => {
    const btn = container.querySelector("#quizResultsBtn");
    if (passed) {
      btn.disabled = true;
      btn.textContent = t("missionFlow.results.continuing");
      try {
        await finishTraining(container, state);
      } catch (err) {
        console.error("finishTraining error:", err);
        btn.disabled = false;
        btn.textContent = t("missionFlow.results.continueBtn");
      }
    } else {
      state._quizDots = [];
      showQuiz(container, state, 0, { correct: 0, total: 0 }, false);
    }
  });
}

// ------------------------------------------------------------
// To-do checklist — locked, progress bar must reach 100% to continue.
// Each toggle disables the checkbox and shows a small saving spinner
// until the write is confirmed, so nothing looks "half updated".
// ------------------------------------------------------------
function showChecklist(container, state, skipOnboarding = false) {
  const todos = state.role.todos || [];
  const progress = { ...(state.todoProgress || {}) };

  if (todos.length === 0) {
    showPhotoUpload(container, state, false);
    return;
  }

  // Show onboarding overlay the first time (not on resume, not after returning from it)
  if (!skipOnboarding) {
    showChecklistOnboarding(container, state);
    return;
  }

  persistProgress(state, { stage: "todo" });

  const renderChecklist = () => {
    const doneCount = todos.filter((_, i) => progress[i]).length;
    const pct = Math.round((doneCount / todos.length) * 100);

    container.innerHTML = `
      <div class="screen mission-screen">
        ${missionTopbar(state, { stage: "todo", fraction: doneCount / todos.length })}
        <p class="mission-lock-note"><i class="fi fi-sr-lock"></i> ${t("missionFlow.checklist.lockNote")}</p>
        <div class="mission-progress-bar"><div class="mission-progress-bar__fill mission-progress-bar__fill--todo" style="width:${pct}%"></div></div>
        <p class="mission-todo-count">${t("missionFlow.checklist.itemsCount", { done: doneCount, total: todos.length, pct })}</p>
        <div class="group-todo-list">
          ${todos
            .map(
              (text, i) => `
              <label class="group-todo-item glass-card${progress[i] ? " group-todo-item--done" : ""}" data-i="${i}">
                <input type="checkbox" data-i="${i}" ${progress[i] ? "checked" : ""} />
                <span>${escapeHtml(text)}</span>
                <span class="group-todo-item__spinner" hidden></span>
              </label>`
            )
            .join("")}
        </div>
      </div>
    `;
    wireExitButton(container, state);

    container.querySelectorAll("input[data-i]").forEach((box) => {
      box.addEventListener("change", async () => {
        const i = box.dataset.i;
        const label = box.closest(".group-todo-item");
        const spinner = label.querySelector(".group-todo-item__spinner");
        const checked = box.checked;
        box.disabled = true;
        if (spinner) spinner.hidden = false;
        try {
          await setTodoProgress(state.uid, state.group.id, i, checked);
          progress[i] = checked;
          label.classList.toggle("group-todo-item--done", checked);
          const doneNow = todos.filter((_, j) => progress[j]).length;
          const pctNow = Math.round((doneNow / todos.length) * 100);

          // Update the checklist's own bar...
          const todoFill = container.querySelector(".mission-progress-bar__fill--todo");
          if (todoFill) todoFill.style.width = pctNow + "%";
          const countEl = container.querySelector(".mission-todo-count");
          if (countEl) countEl.textContent = t("missionFlow.checklist.itemsCount", { done: doneNow, total: todos.length, pct: pctNow });

          // ...and separately the topbar's overall-mission bar, which
          // tracks a different fraction (this stage is only one part
          // of the whole mission).
          const overallPct = overallPercent(state, "todo", doneNow / todos.length);
          const topbarFill = container.querySelector("#missionTopbarFill");
          if (topbarFill) topbarFill.style.width = overallPct + "%";
          const topbarPct = container.querySelector("#missionTopbarPct");
          if (topbarPct) topbarPct.textContent = t("missionFlow.percentOfWhole", { pct: overallPct });
          const topbarStage = container.querySelector("#missionTopbarStage");
          if (topbarStage) {
            const nearDone = overallPct >= 75 && overallPct < 100;
            topbarStage.innerHTML = overallPct >= 100
              ? `<i class="fi fi-sr-party-horn"></i> ${t("missionFlow.allDone")}`
              : nearDone
              ? `<i class="fi fi-sr-star"></i> ${t("missionFlow.almostDone")}`
              : STAGE_LABEL.todo;
          }

          if (doneNow === todos.length) {
            setTimeout(() => showPhotoUpload(container, state, false), 500);
            return;
          }
        } catch (err) {
          console.error(err);
          box.checked = !checked; // revert on failure
        } finally {
          box.disabled = false;
          if (spinner) spinner.hidden = true;
        }
      });
    });
  };

  // Register renderer so language change re-renders the checklist.
  state.setRenderer?.(() => {
    renderChecklist();
  });

  renderChecklist();
}

// ------------------------------------------------------------
// Photo upload — one portrait photo, gallery or camera capture,
// uploaded to Cloudinary (with automatic fallback — see
// services/storage-service.js). The returned url is always what gets
// persisted via completeGroupMission.
// ------------------------------------------------------------
function showPhotoUpload(container, state, skipOnboarding = false) {
  // Register renderer so language change re-renders the upload screen.
  state.setRenderer?.(() => showPhotoUpload(container, state, true));

  // Show onboarding overlay the first time (not on resume)
  if (!skipOnboarding) {
    showPhotoOnboarding(container, state);
    return;
  }

  persistProgress(state, { stage: "upload" });

  container.innerHTML = `
    <div class="screen mission-screen">
      ${missionTopbar(state, { stage: "upload", fraction: 0.5 })}
      <div class="photo-upload-card glass-card">
        <div class="photo-upload-preview" id="photoPreview">
          <i class="fi fi-sr-camera"></i>
          <p>${t("missionFlow.photo.prompt")}</p>
        </div>
        <input type="file" accept="image/*" id="photoGalleryInput" hidden />
        <input type="file" accept="image/*" capture="environment" id="photoCameraInput" hidden />
        <div class="photo-upload-btn-row">
          <button class="btn-secondary" id="photoGalleryBtn" type="button"><i class="fi fi-sr-picture"></i> ${t("missionFlow.photo.choosePhoto")}</button>
          <button class="btn-secondary" id="photoCameraBtn" type="button"><i class="fi fi-sr-camera"></i> ${t("missionFlow.photo.openCamera")}</button>
        </div>
        <button class="btn-primary" id="photoSubmitBtn" type="button" disabled>${t("missionFlow.photo.submit")}</button>
        <p class="photo-upload-error" id="photoError"></p>
      </div>
    </div>
  `;
  wireExitButton(container, state);

  let selectedFile = null;
  const preview = container.querySelector("#photoPreview");
  const submitBtn = container.querySelector("#photoSubmitBtn");
  const errorEl = container.querySelector("#photoError");

  const handleFile = (file) => {
    if (!file) return;
    selectedFile = file;
    const url = URL.createObjectURL(file);
    preview.innerHTML = `<img src="${url}" alt="" />`;
    submitBtn.disabled = false;
  };

  container.querySelector("#photoGalleryBtn").addEventListener("click", () => container.querySelector("#photoGalleryInput").click());
  container.querySelector("#photoCameraBtn").addEventListener("click", () => container.querySelector("#photoCameraInput").click());
  container.querySelector("#photoGalleryInput").addEventListener("change", (e) => handleFile(e.target.files[0]));
  container.querySelector("#photoCameraInput").addEventListener("change", (e) => handleFile(e.target.files[0]));

  submitBtn.addEventListener("click", async () => {
    if (!selectedFile) return;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="btn-spinner"></span> ${t("missionFlow.photo.submitting")}`;
    container.querySelector("#photoGalleryBtn").disabled = true;
    container.querySelector("#photoCameraBtn").disabled = true;
    errorEl.textContent = "";
    try {
      const { url } = await uploadMissionPhoto(state.uid, state.group.id, selectedFile);
      await completeGroupMission(state.uid, state.group.id, { photoUrl: url, score: state.role.points || 0 });
      showDone(container, state, url);
    } catch (err) {
      console.error(err);
      errorEl.textContent = t("missionFlow.photo.error");
      submitBtn.disabled = false;
      submitBtn.textContent = t("missionFlow.photo.submit");
      container.querySelector("#photoGalleryBtn").disabled = false;
      container.querySelector("#photoCameraBtn").disabled = false;
    }
  });
}

function showDone(container, state, photoUrl) {
  // Register renderer so language change re-renders the done screen.
  state.setRenderer?.(() => showDone(container, state, photoUrl));

  const earnedPoints = state.role.points || 0;
  container.innerHTML = `
    <div class="screen mission-screen mission-done">
      <div class="mission-done__icon"><i class="fi fi-sr-check"></i></div>
      <h2>${t("missionFlow.done.title")}</h2>
      <p>${t("missionFlow.done.subtitle")}</p>
      <div class="mission-done__points">+${earnedPoints} ${t("missionFlow.done.points")}</div>
      <button class="btn-primary" id="missionDoneBtn" type="button">${t("missionFlow.backToGroup")}</button>
    </div>
  `;
  container.querySelector("#missionDoneBtn").addEventListener("click", () => {
    state.finish({ trained: true, missionCompleted: true, photoUrl });
  });
}

// ------------------------------------------------------------
// Gesture helpers
// ------------------------------------------------------------
function attachSwipeCard(el, { onDrag, onRelease, threshold = 90 }) {
  let startX = null;
  let dx = 0;

  const start = (x) => {
    startX = x;
    dx = 0;
    el.style.transition = "none";
  };
  const move = (x) => {
    if (startX === null) return;
    dx = x - startX;
    el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    el.classList.toggle("quiz-flag-show-yes", dx > 40);
    el.classList.toggle("quiz-flag-show-no", dx < -40);
    onDrag(dx);
  };
  const end = () => {
    if (startX === null) return;
    el.style.transition = "transform 0.35s ease";
    el.classList.remove("quiz-flag-show-yes", "quiz-flag-show-no");
    if (Math.abs(dx) > threshold) {
      onRelease(dx > 0 ? "yes" : "no");
    } else {
      el.style.transform = "translateX(0) rotate(0)";
      onRelease(null);
    }
    startX = null;
  };

  el.addEventListener("pointerdown", (e) => start(e.clientX));
  el.addEventListener("pointermove", (e) => move(e.clientX));
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}
