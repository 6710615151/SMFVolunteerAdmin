const BADGE_DEFS = [
  {
    id: "beachGuardian",
    icon: "🌊",
    check: (stats) => stats.completedCount >= 1,
  },
  {
    id: "sortingMaster",
    icon: "♻️",
    check: (stats) => stats.sortedRoleCompleted,
  },
  {
    id: "tenCleanups",
    icon: "🏆",
    check: (stats) => stats.completedCount >= 10,
  },
  {
    id: "hundredKgImpact",
    icon: "💪",
    check: (stats) => stats.totalScore >= 100,
  },
];

export function getBadgeDefs() {
  return BADGE_DEFS;
}

export function computeBadges(joined) {
  const entries = Object.values(joined || {}).filter((info) => info && info.missionComplete);
  const completedCount = entries.length;
  const totalScore = entries.reduce((sum, info) => {
    if (typeof info.score === "number") return sum + info.score;
    return sum;
  }, 0);

  // Detect if any completed mission involved a sorting-related role
  const sortedRoleCompleted = entries.some((info) => {
    if (!info.roleId) return false;
    const rid = info.roleId.toLowerCase();
    return rid.includes("sort") || rid.includes("คัด") || rid.includes("แยก");
  });

  const stats = { completedCount, totalScore, sortedRoleCompleted };

  const result = {};
  for (const badge of BADGE_DEFS) {
    result[badge.id] = {
      ...badge,
      unlocked: badge.check(stats),
    };
  }
  return { badges: result, stats };
}

export function getUnlockedBadgeIds(badges) {
  return Object.entries(badges)
    .filter(([, b]) => b.unlocked)
    .map(([id]) => id);
}

export function getBadgeCount(badges) {
  return getUnlockedBadgeIds(badges).length;
}
