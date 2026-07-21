// ============================================================
// DOM Renderer Module
// Updates the DOM with translated content using data attributes
// ============================================================

/**
 * Update all DOM elements with translation data attributes
 * @param {function} t - Translation function
 * @param {HTMLElement} [container=document] - Container to update (default: document)
 */
export function renderDOM(t, container = document) {
  // data-i18n: innerText
  const i18nElements = container.querySelectorAll("[data-i18n]");
  i18nElements.forEach(el => {
    const key = el.getAttribute("data-i18n");
    el.textContent = t(key);
  });

  // data-placeholder: placeholder attribute
  const placeholderElements = container.querySelectorAll("[data-placeholder]");
  placeholderElements.forEach(el => {
    const key = el.getAttribute("data-placeholder");
    el.placeholder = t(key);
  });

  // data-title: title attribute
  const titleElements = container.querySelectorAll("[data-title]");
  titleElements.forEach(el => {
    const key = el.getAttribute("data-title");
    el.title = t(key);
  });

  // data-tooltip: tooltip content
  const tooltipElements = container.querySelectorAll("[data-tooltip]");
  tooltipElements.forEach(el => {
    const key = el.getAttribute("data-tooltip");
    el.setAttribute("data-tooltip-text", t(key));
  });

  // data-confirm: confirm dialog text
  const confirmElements = container.querySelectorAll("[data-confirm]");
  confirmElements.forEach(el => {
    const key = el.getAttribute("data-confirm");
    el.setAttribute("data-confirm-text", t(key));
  });

  // data-empty: empty state text
  const emptyElements = container.querySelectorAll("[data-empty]");
  emptyElements.forEach(el => {
    const key = el.getAttribute("data-empty");
    el.textContent = t(key);
  });

  // data-loading: loading state text
  const loadingElements = container.querySelectorAll("[data-loading]");
  loadingElements.forEach(el => {
    const key = el.getAttribute("data-loading");
    el.textContent = t(key);
  });
}
