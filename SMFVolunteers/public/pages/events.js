// ============================================================
// Events Page
// Instagram-style feed: cover image, date, location, title, short
// description. Tap a card to open the full event detail overlay.
// Data source: Data Center Firebase — `events` (realtime).
// ============================================================
import { listenEvents } from "../services/data-center-service.js";
import { languageService } from "../i18n/languageService.js";
import { formatDate } from "../i18n/formatter.js";

const t = languageService.t.bind(languageService);

export function render(container) {
  // `currentFeed` always points to the live #eventsFeed element.
  // It is updated whenever the shell is rebuilt on language change.
  let currentFeed = null;

  const buildShell = () => {
    container.innerHTML = `
      <div class="screen events-screen">
        <h2>${t("events.title")}</h2>
        <p class="events-subtitle">${t("events.subtitle")}</p>
        <div id="eventsFeed" class="events-feed">
          <div class="glass-card placeholder-block">
            <div class="cleanups-spinner"></div>
            <p><i class="fi fi-sr-spinner"></i> ${t("events.loading")}</p>
          </div>
        </div>
      </div>
    `;
    currentFeed = container.querySelector("#eventsFeed");
  };

  buildShell();

  // listenEvents re-fires automatically when the active language changes
  // (subscribeTranslations inside data-center-service handles that), so
  // event titles/descriptions update without extra work here.
  let lastEvents = null;
  const sub = listenEvents(languageService.getCurrentLanguage(), (events) => {
    lastEvents = events;
    if (currentFeed) renderFeed(currentFeed, events);
  });

  const onLangChange = (newLang) => {
    if (!document.body.contains(container)) return;
    sub.setLang(newLang);
    buildShell();
    if (lastEvents !== null && currentFeed) renderFeed(currentFeed, lastEvents);
  };
  languageService.addListener(onLangChange);

  const observer = new MutationObserver(() => {
    if (!document.body.contains(container)) {
      sub.unsub();
      languageService.removeListener(onLangChange);
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function renderFeed(feed, events) {
  if (!events || events.length === 0) {
    feed.innerHTML = `
      <div class="glass-card placeholder-block">
        <h3>
    <i class="fi fi-sr-calendar-xmark"></i>
    ${t("events.emptyTitle")}
</h3>

<p>
    <i class="fi fi-sr-info"></i>
    ${t("events.emptySubtitle")}
</p>
      </div>
    `;
    return;
  }

  feed.innerHTML = events
    .map(
      (event) => `
      <article class="event-card glass-card" data-event-id="${event.id}">
        <div class="event-card__header">
          <img class="event-card__header-logo" src="https://res.cloudinary.com/a4mxuj2w/image/upload/v1784306568/%E0%B8%94%E0%B8%B5%E0%B9%84%E0%B8%8B%E0%B8%99%E0%B9%8C%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B8%A2%E0%B8%B1%E0%B8%87%E0%B9%84%E0%B8%A1%E0%B9%88%E0%B9%84%E0%B8%94%E0%B9%89%E0%B8%95%E0%B8%B1%E0%B9%89%E0%B8%87%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD_o1srwc.png" alt="" />
          <span class="event-card__header-name">${t("events.foundationName")}</span>
        </div>
        ${event.imageUrl
          ? `<div class="event-card__media"><img src="${event.imageUrl}" alt="${escapeHtml(event.title)}" loading="lazy" /></div>`
          : ""
        }
        <div class="event-card__body">
          <h3 class="event-card__title">${escapeHtml(event.title || t("events.untitledEvent"))}</h3>
          <div class="event-card__meta">
            <span class="event-card__date">${formatEventDate(event.eventDate, event.eventTime)}</span>
            ${event.location ? `<span class="event-card__location">
    <i class="fi fi-sr-marker"></i>
    ${escapeHtml(event.location)}
</span>` : ""}
          </div>
          <button class="event-card__more" type="button"><i class="fi fi-sr-eye"></i>
${t("events.viewDetails")}</button>
        </div>
      </article>
    `
    )
    .join("");

  feed.querySelectorAll(".event-card").forEach((card) => {
    const id = card.dataset.eventId;
    const event = events.find((e) => e.id === id);
    card.addEventListener("click", () => openEventDetail(event));
  });
}

function openEventDetail(event) {
  if (!event) return;

  const overlay = document.createElement("div");
  overlay.className = "event-overlay";
  overlay.innerHTML = `
    <div class="event-overlay__backdrop"></div>
    <div class="event-overlay__card glass-card">
      <button class="event-overlay__close">
    <i class="fi fi-sr-cross"></i>
</button>
      ${event.imageUrl
      ? `<div class="event-overlay__media"><img src="${event.imageUrl}" alt="${escapeHtml(event.title)}" /></div>`
      : ""
    }
      <div class="event-overlay__body">
        <h2 class="event-overlay__title">${escapeHtml(event.title || t("events.untitledEvent"))}</h2>
        <div class="event-card__meta">
         <span class="event-card__date">
    <i class="fi fi-sr-calendar"></i>
    ${formatEventDate(event.eventDate, event.eventTime)}
</span>
          ${event.location ? `<span class="event-card__location"><i class="fi fi-sr-marker"></i> ${escapeHtml(event.location)}</span>` : ""}
        </div>
        ${event.description ? `<p class="event-overlay__desc">${escapeHtml(event.description)}</p>` : `<p class="event-overlay__desc event-overlay__desc--empty">${t("events.noDetails")}</p>`}
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";

  const close = () => {
    overlay.remove();
    document.body.style.overflow = "";
  };

  overlay.querySelector(".event-overlay__backdrop").addEventListener("click", close);
  overlay.querySelector(".event-overlay__close").addEventListener("click", close);
}

function formatEventDate(dateStr, timeStr) {
  if (!dateStr) return "";
  const date = new Date(`${dateStr}T${timeStr || "00:00"}:00`);
  if (isNaN(date.getTime())) return dateStr;

  const datePart = formatDate(date, languageService.getCurrentLanguage(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return timeStr ? `${datePart} · ${timeStr}` : datePart;
}

function truncate(str, maxLen) {
  if (!str) return "";
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen).trim()}…`;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}
