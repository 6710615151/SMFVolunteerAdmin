import { ref, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { dataCenterDb } from "../firebase/firebase-init.js";
import { translationCache } from "../i18n/cache.js";
import { languageService } from "../i18n/languageService.js";

let _ranks = [];
let _loaded = false;
let _loadPromise = null;

const FALLBACK_RANKS = [
  { name: "Baby Turtle", minScore: 0,  iconUrl: "" },
  { name: "Turtle",      minScore: 20, iconUrl: "" },
  { name: "String Ray",  minScore: 40, iconUrl: "" },
  { name: "Shark",       minScore: 80, iconUrl: "" },
  { name: "Whale",       minScore: 120,iconUrl: "" },
];

function sortRanks(ranks) {
  return [...ranks].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

export async function loadRanks() {
  if (_loaded) return;
  if (_loadPromise) return _loadPromise;
  _loadPromise = (async () => {
    try {
      const snap = await get(ref(dataCenterDb, "ranks"));
      if (snap.exists()) {
        const val = snap.val();
        _ranks = sortRanks(Object.entries(val).map(([id, v]) => ({ id, ...v })));
      } else {
        _ranks = FALLBACK_RANKS;
      }
    } catch (e) {
      console.warn("[rank-service] Failed to load ranks from DB, using fallback:", e);
      _ranks = FALLBACK_RANKS;
    }
    _loaded = true;
  })();
  return _loadPromise;
}

function applyTranslations(ranks) {
  if (!ranks.length) return ranks;
  const lang = languageService.getCurrentLanguage();
  if (lang === "en") return ranks;
  const dynamic = translationCache.getDynamic(lang);
  const rankTrans = dynamic?.ranks;
  if (!rankTrans) return ranks;
  return ranks.map((rank) => {
    if (!rank.id) return rank;
    const t = rankTrans[rank.id];
    if (t?.name) return { ...rank, name: t.name };
    return rank;
  });
}

export function getRanks() {
  return applyTranslations(_ranks.length ? _ranks : FALLBACK_RANKS);
}

export function getRank(totalScore) {
  const ranks = getRanks();
  for (let i = ranks.length - 1; i >= 0; i--) {
    if (totalScore >= (ranks[i].minScore ?? 0)) {
      const rank = { ...ranks[i], tier: i + 1, totalTiers: ranks.length };
      if (i === 0) rank.color = "var(--color-caption)";
      else if (i === 1) rank.color = "var(--color-accent-dark)";
      else if (i === 2) rank.color = "var(--color-accent)";
      else if (i === 3) rank.color = "var(--color-primary)";
      else rank.color = "var(--color-accent-dark)";
      return rank;
    }
  }
  const first = ranks[0] || FALLBACK_RANKS[0];
  return { ...first, color: "var(--color-caption)", tier: 1, totalTiers: ranks.length };
}

export function getRankProgress(totalScore) {
  const rank = getRank(totalScore);
  const ranks = getRanks();
  const currentIdx = ranks.findIndex((r) => r.name === rank.name);
  const nextRank = currentIdx >= 0 && currentIdx < ranks.length - 1 ? ranks[currentIdx + 1] : null;
  if (!nextRank) return { progress: 100, current: totalScore, next: null, remaining: 0 };
  const prevThreshold = rank.minScore ?? 0;
  const nextThreshold = nextRank.minScore ?? 0;
  const range = nextThreshold - prevThreshold;
  const progress = range > 0 ? ((totalScore - prevThreshold) / range) * 100 : 100;
  return { progress: Math.min(100, Math.max(0, progress)), current: totalScore, next: nextThreshold, remaining: Math.max(0, nextThreshold - totalScore) };
}