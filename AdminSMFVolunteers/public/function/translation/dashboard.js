import { escapeHtml, showToast, isGroqConfigured, getGroqApiKeys, GROQ_MODEL } from "../appConfig.js";
import { scanDatabase } from "./scanner.js";
import {
  getStats,
  getLanguageProgress,
  getCategoryProgress,
  getRecentActivity,
  getLanguages
} from "./translationService.js";
import { ensureDefaultLanguages } from "./languageService.js";
import { runAutoTranslate } from "./autoTranslate.js";

const TranslationDashboard = (() => {
  let scanning = false;
  const $ = (id) => document.getElementById(id);
  const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };
  const setHidden = (id, val) => { const el = $(id); if (el) el.hidden = val; };
  const setHTML = (id, val) => { const el = $(id); if (el) el.innerHTML = val; };
  const setDisabled = (id, val) => { const el = $(id); if (el) el.disabled = val; };
  const setStyle = (id, prop, val) => { const el = $(id); if (el) el.style[prop] = val; };
  const appendTo = (id, child) => { const el = $(id); if (el) el.appendChild(child); };

  const STAT_CARDS = [
    { key: "totalLanguages", label: "Total Languages", icon: "fi-ts-world" },
    { key: "totalCategories", label: "Total Categories", icon: "fi-ts-folder" },
    { key: "totalStrings", label: "Total Strings", icon: "fi-ts-text" },
    { key: "missing", label: "Missing Translation", icon: "fi-ts-ban", variant: "not-ready" },
    { key: "approved", label: "Approved", icon: "fi-ts-check-circle", variant: "ready" },
    { key: "completionRate", label: "Completion Rate", icon: "fi-ts-chart-pie-alt", suffix: "%" }
  ];

  function animateNumber(el, target, suffix = "") {
    const duration = 600;
    const start = performance.now();
    const from = 0;

    function tick(now) {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(from + (target - from) * eased);
      el.textContent = `${value}${suffix}`;
      if (progress < 1) requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  }

  function renderStats(stats) {
    const container = $("txStats");
    if (!container) return;

    container.innerHTML = STAT_CARDS.map((card) => {
      const val = stats[card.key] ?? 0;
      const suffix = card.suffix || "";
      return `
        <article class="stat ${card.variant || ""} tx-stat-card">
          <span class="fi ${card.icon}"></span>
          <strong class="number" data-target="${val}" data-suffix="${suffix}">0${suffix}</strong>
          <span class="label">${escapeHtml(card.label)}</span>
        </article>
      `;
    }).join("");

    container.querySelectorAll(".number").forEach((el) => {
      animateNumber(el, Number(el.dataset.target), el.dataset.suffix || "");
    });
  }

  function renderLanguageCards(languages, progressMap) {
    const container = $("txLangCards");
    if (!container) return;

    const langs = Object.values(languages).filter((l) => l.enabled);

    if (!langs.length) {
      container.innerHTML = `<div class="empty">No languages configured. <a href="./languages.html">Add one</a></div>`;
      return;
    }

    container.innerHTML = langs.map((lang) => {
      const prog = progressMap[lang.code] || { percent: 0, missing: 0 };
      const isSource = lang.isSource;

      return `
        <article class="tx-lang-card ${isSource ? "tx-lang-card--source" : ""}">
          <div class="tx-lang-card__flag">${lang.flag || "🌐"}</div>
          <div class="tx-lang-card__body">
            <h3>${escapeHtml(lang.name)}</h3>
            ${isSource
              ? `<span class="tx-badge tx-badge--source">Source Language</span>`
              : `
                <div class="tx-lang-card__progress">
                  <strong>${prog.percent}%</strong> Completed
                </div>
                <span class="tx-lang-card__missing">Missing ${prog.missing}</span>
              `}
          </div>
          ${isSource
            ? `<span class="tx-lang-card__code">${escapeHtml(lang.code)}</span>`
            : `<button type="button" class="primary tx-open-btn" data-lang="${escapeHtml(lang.code)}">Open</button>`}
        </article>
      `;
    }).join("") + `
      <a href="./languages.html" class="tx-lang-card tx-lang-card--add">
        <span class="fi fi-ts-plus"></span>
        <span>Add Language</span>
      </a>
    `;

    container.querySelectorAll(".tx-open-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.location.href = `./translation-editor.html?lang=${btn.dataset.lang}`;
      });
    });
  }

  function renderCategoryProgress(categories) {
    const container = $("txCategoryProgress");
    if (!container) return;

    if (!categories.length) {
      container.innerHTML = `<div class="empty">Run a database scan to discover translatable strings.</div>`;
      return;
    }

    container.innerHTML = categories.map((cat) => `
      <div class="tx-cat-row">
        <div class="tx-cat-row__head">
          <span>${escapeHtml(cat.label)}</span>
          <strong>${cat.percent}%</strong>
        </div>
        <div class="tx-progress-bar">
          <div class="tx-progress-bar__fill" style="width: ${cat.percent}%"></div>
        </div>
      </div>
    `).join("");
  }

  function renderActivity(activities) {
    const transEl = $("txRecentTranslations");
    const apprEl = $("txRecentApprovals");
    if (!transEl || !apprEl) return;

    const translations = activities.filter((a) => a.action === "save" && a.newValue);
    const approvals = activities.filter((a) =>
      a.action === "save" && a.newValue && activities.some(() => true)
    );

    const renderList = (items, emptyMsg) => {
      if (!items.length) return `<div class="empty">${emptyMsg}</div>`;
      return items.slice(0, 8).map((item) => `
        <div class="tx-activity-row">
          <div class="tx-activity-row__body">
            <strong>${escapeHtml(item.newValue?.slice(0, 60) || "—")}${(item.newValue?.length || 0) > 60 ? "…" : ""}</strong>
            <span>${escapeHtml(item.registryKey || "")} · ${escapeHtml(item.lang)}</span>
          </div>
          <time>${formatTime(item.time)}</time>
        </div>
      `).join("");
    };

    transEl.innerHTML = renderList(translations, "No recent translations yet.");
    apprEl.innerHTML = renderList(
      activities.filter((a) => a.newValue).slice(0, 8),
      "No recent approvals yet."
    );
  }

  function formatTime(ts) {
    if (!ts) return "";
    return new Date(ts).toLocaleString(undefined, {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
    });
  }

  async function loadProgressLang(langCode) {
    const categories = await getCategoryProgress(langCode);
    renderCategoryProgress(categories);
  }

  async function refresh() {
    const languages = await ensureDefaultLanguages();
    const stats = await getStats();
    renderStats(stats);

    const progressMap = {};
    const targetLangs = Object.values(languages).filter((l) => l.enabled && !l.isSource);

    await Promise.all(targetLangs.map(async (lang) => {
      progressMap[lang.code] = await getLanguageProgress(lang.code);
    }));

    renderLanguageCards(languages, progressMap);

    const select = $("txProgressLang");
    if (select) {
      const prev = select.value;
      select.innerHTML = targetLangs.map((l) =>
        `<option value="${escapeHtml(l.code)}">${l.flag || ""} ${escapeHtml(l.name)}</option>`
      ).join("");

      if (targetLangs.length) {
        select.value = prev && targetLangs.find((l) => l.code === prev) ? prev : targetLangs[0].code;
        await loadProgressLang(select.value);
      } else {
        renderCategoryProgress([]);
      }
    }

    const activity = await getRecentActivity();
    renderActivity(activity);
  }

  async function handleScan() {
    if (scanning) return;
    scanning = true;
    const btn = $("txScanBtn");
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span class="fi fi-ts-loading"></span> Scanning…`;
    }

    try {
      const result = await scanDatabase((msg) => {
        if (btn) btn.innerHTML = `<span class="fi fi-ts-loading"></span> ${msg}`;
      });
      showToast(`Scan complete — ${result.scanned} strings indexed`, "success");
      await refresh();
    } catch (err) {
      console.error(err);
      showToast(err.message || "Scan failed", "error");
    } finally {
      scanning = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span class="fi fi-ts-database"></span> Scan Database`;
      }
    }
  }

  function bindEvents() {
    $("txScanBtn")?.addEventListener("click", handleScan);
    $("txManageLangBtn")?.addEventListener("click", () => {
      window.location.href = "./languages.html";
    });
    $("txProgressLang")?.addEventListener("change", (e) => {
      loadProgressLang(e.target.value);
    });
    $("txAiTranslateBtn")?.addEventListener("click", () => openAiDialog());
  }

  // ── AI Auto-Translate ──────────────────────────────────────────────────────

  let aiRunning = false;

  async function openAiDialog() {
    const dialog = $("txAiDialog");
    if (!dialog) return;

    // Reset state
    const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };
    const setHidden = (id, val) => { const el = $(id); if (el) el.hidden = val; };
    const setHTML = (id, val) => { const el = $(id); if (el) el.innerHTML = val; };
    const setDisabled = (id, val) => { const el = $(id); if (el) el.disabled = val; };
    const setStyle = (id, prop, val) => { const el = $(id); if (el) el.style[prop] = val; };

    setText("txAiError", "");
    setHidden("txAiProgress", true);
    setStyle("txAiProgressBar", "width", "0%");
    setText("txAiProgressMsg", "");
    setHTML("txAiLangResults", "");
    setHidden("txAiFooter", false);
    setDisabled("txAiSubmit", false);
    setHTML("txAiSubmit", `<span class="fi fi-ts-magic-wand"></span> Start Translating`);

    // Show API key status from config
    const keyStatus = $("txAiKeyStatus");
    if (keyStatus) {
      if (!isGroqConfigured()) {
        keyStatus.className = "tx-ai-key-status tx-ai-key-status--error";
        keyStatus.innerHTML = `
          <span>⚠ No API keys configured.</span>
          <span>Add your key(s) to <code>GROQ_API_KEYS</code> in <code>function/appConfig.js</code></span>
        `;
        $("txAiSubmit").disabled = true;
      } else {
        const keys = getGroqApiKeys();
        keyStatus.className = "tx-ai-key-status tx-ai-key-status--ok";
        keyStatus.innerHTML = `
          <span>✓ ${keys.length} Groq key${keys.length > 1 ? "s" : ""} configured · Model: <code>${GROQ_MODEL}</code></span>
          <span class="tx-ai-key-hint">Keys rotate automatically on rate limit. Edit in <code>function/appConfig.js</code></span>
        `;
        $("txAiSubmit").disabled = false;
      }
    }

    // Populate language checkboxes
    const langList = $("txAiLangList");
    langList.innerHTML = `<div class="empty">Loading…</div>`;

    try {
      const languages = await getLanguages();
      const targets = Object.values(languages).filter((l) => !l.isSource && l.enabled);

      if (!targets.length) {
        langList.innerHTML = `<div class="empty">No target languages found. <a href="./languages.html">Add one</a></div>`;
      } else {
        langList.innerHTML = targets.map((lang) => `
          <label class="tx-ai-lang-check">
            <input type="checkbox" name="txAiLang" value="${escapeHtml(lang.code)}"
              data-name="${escapeHtml(lang.name)}"
              data-flag="${escapeHtml(lang.flag || "")}"
              checked />
            <span class="tx-ai-lang-flag">${lang.flag || "🌐"}</span>
            <span>${escapeHtml(lang.name)}</span>
            <span class="tx-ai-lang-code">${escapeHtml(lang.code)}</span>
          </label>
        `).join("");
      }
    } catch (err) {
      langList.innerHTML = `<div class="empty">Failed to load languages.</div>`;
    }

    dialog.showModal();
  }

  function bindAiDialog() {
    const dialog = $("txAiDialog");
    if (!dialog) return;

    // Close buttons
    $("txAiClose")?.addEventListener("click", () => { if (!aiRunning) dialog.close(); });
    $("txAiCancel")?.addEventListener("click", () => { if (!aiRunning) dialog.close(); });

    // Select all / none
    $("txAiSelAll")?.addEventListener("click", () => {
      dialog.querySelectorAll("input[name='txAiLang']").forEach((cb) => { cb.checked = true; });
    });
    $("txAiSelNone")?.addEventListener("click", () => {
      dialog.querySelectorAll("input[name='txAiLang']").forEach((cb) => { cb.checked = false; });
    });

    // Form submit
    $("txAiForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (aiRunning) return;

      const selected = [...dialog.querySelectorAll("input[name='txAiLang']:checked")].map((cb) => ({
        code: cb.value,
        name: cb.dataset.name,
        flag: cb.dataset.flag
      }));

      if (!selected.length) {
        setText("txAiError", "Select at least one target language.");
        return;
      }

      const overwrite = $("txAiOverwrite")?.checked ?? false;

      setText("txAiError", "");
      aiRunning = true;
      setDisabled("txAiSubmit", true);
      setText("txAiSubmit", "Translating…");
      setHidden("txAiFooter", false);
      setHidden("txAiProgress", false);
      setHTML("txAiLangResults", "");

      // Seed per-language status rows
      selected.forEach((lang) => {
        const row = document.createElement("div");
        row.className = "tx-ai-result-row";
        row.id = `txAiRow-${lang.code}`;
        row.innerHTML = `
          <span class="tx-ai-result-flag">${lang.flag || "🌐"}</span>
          <span class="tx-ai-result-name">${escapeHtml(lang.name)}</span>
          <span class="tx-ai-result-status pending" id="txAiStatus-${lang.code}">Waiting…</span>
        `;
        appendTo("txAiLangResults", row);
      });

      let langsDone = 0;

      try {
        const results = await runAutoTranslate({
          languages: selected,
          overwrite,
          onProgress: (msg, detail) => {
            setText("txAiProgressMsg", msg);

            if (detail) {
              const statusEl = $(`txAiStatus-${detail.lang}`);
              if (statusEl) {
                if (detail.total === 0) {
                  statusEl.textContent = "Already done";
                  statusEl.className = "tx-ai-result-status done";
                } else {
                  const pct = detail.total ? Math.round((detail.done / detail.total) * 100) : 0;
                  statusEl.textContent = `${pct}%`;
                  statusEl.className = "tx-ai-result-status running";
                }
              }
              const overallPct = Math.round(
                ((langsDone + (detail.total ? detail.done / detail.total : 0)) / selected.length) * 100
              );
              setStyle("txAiProgressBar", "width", `${Math.min(overallPct, 99)}%`);
            }
          }
        });

        results.forEach((r) => {
          langsDone++;
          const statusEl = $(`txAiStatus-${r.lang}`);
          if (statusEl) {
            if (r.errors.length) {
              statusEl.textContent = `${r.saved} saved, ${r.errors.length} error(s)`;
              statusEl.className = "tx-ai-result-status error";
            } else {
              statusEl.textContent = `${r.saved} saved`;
              statusEl.className = "tx-ai-result-status done";
            }
          }
        });

        setStyle("txAiProgressBar", "width", "100%");
        const totalSaved  = results.reduce((s, r) => s + r.saved, 0);
        const totalErrors = results.reduce((s, r) => s + r.errors.length, 0);
        setText("txAiProgressMsg",
          `Done — ${totalSaved} strings saved across ${results.length} language(s).` +
          (totalErrors ? ` ${totalErrors} batch error(s).` : ""));

        showToast(`AI translation complete — ${totalSaved} strings saved.`, "success");
        await refresh();

      } catch (err) {
        setText("txAiError", err.message);
        setText("txAiProgressMsg", "Translation stopped due to an error.");
      } finally {
        aiRunning = false;
        setDisabled("txAiSubmit", false);
        setHTML("txAiSubmit", `<span class="fi fi-ts-magic-wand"></span> Translate Again`);
      }
    });
  }

  // ── Init ───────────────────────────────────────────────────────────────────

  async function init() {
    bindEvents();
    bindAiDialog();
    try {
      await refresh();
    } catch (err) {
      console.error(err);
      showToast("Failed to load translation dashboard", "error");
    }
  }

  function destroy() {}

  return { init, destroy };
})();

export default TranslationDashboard;
