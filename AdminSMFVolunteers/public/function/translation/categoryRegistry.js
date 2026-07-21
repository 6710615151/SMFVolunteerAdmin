export const DEFAULT_TRANSLATABLE_FIELDS = [
  "name", "title", "description", "question", "answer", "text",
  "location", "button", "label", "placeholder", "message",
  "warning", "success", "subtitle"
];

export const DEFAULT_CATEGORIES = [
  {
    key: "roles",
    label: "Roles",
    path: "roles",
    fields: ["name", "description"],
    nested: [
      { subPath: "tutorials", category: "tutorials", fields: ["name", "description"] },
      { subPath: "quizzes", category: "quizzes", fields: ["question", "answer"] },
      { subPath: "todos", category: "todos", fields: ["text"] }
    ]
  },
  {
    key: "tutorials",
    label: "Tutorials",
    path: "roles/*/tutorials",
    parentCategory: "roles",
    fields: ["name", "description"]
  },
  {
    key: "quizzes",
    label: "Quiz",
    path: "roles/*/quizzes",
    parentCategory: "roles",
    fields: ["question", "answer"]
  },
  {
    key: "todos",
    label: "Todo",
    path: "roles/*/todos",
    parentCategory: "roles",
    fields: ["text"]
  },
  {
    key: "events",
    label: "Events",
    path: "events",
    fields: ["title", "description", "location"]
  },
  {
    key: "groups",
    label: "Groups",
    path: "groups",
    fields: ["name", "meetingPlace"]
  },
  {
    key: "beachLocations",
    label: "Beach Locations",
    path: "beachLocations",
    fields: ["name"]
  },
  {
    key: "ranks",
    label: "Ranks",
    path: "ranks",
    fields: ["name"]
  },
  {
    key: "ui",
    label: "UI",
    path: "uiStrings",
    fields: ["*"]
  }
];

export function mergeCategories(firebaseConfig = {}) {
  const fromDb = firebaseConfig.categories || {};
  const merged = [...DEFAULT_CATEGORIES];

  Object.entries(fromDb).forEach(([key, cfg]) => {
    if (!merged.find((c) => c.key === key)) {
      merged.push({ key, ...cfg });
    }
  });

  return merged;
}

export function getTranslatableFields(config = {}) {
  return config.translatableFields?.length
    ? config.translatableFields
    : DEFAULT_TRANSLATABLE_FIELDS;
}

export function isTranslatableField(fieldName, allowedFields, value) {
  if (typeof value !== "string" || !value.trim()) return false;
  if (allowedFields.includes("*")) return true;
  return allowedFields.includes(fieldName);
}

export function getCategoryLabel(categories, key) {
  return categories.find((c) => c.key === key)?.label || key;
}
