import {
  getFirebase,
  escapeHtml,
  showToast,
  uploadImageToCloudinary,
  enableDropzone
} from "./appConfig.js";

const RankManager = (() => {
  let db = null;
  let fb = null;
  let unsubscribe = null;
  let ranks = [];
  let editingId = null;
  let iconFile = null;

  async function connectFirebase() {
    if (db) return;
    const { db: database, dbSdk } = await getFirebase();
    db = database;
    fb = dbSdk;
  }

  function $(sel) {
    const el = document.querySelector(sel);
    if (!el) console.warn("[RankManager] querySelector('" + sel + "') returned null");
    return el;
  }

  function render() {
    const box = $("#ranks");
    if (!box) return;
    $("#allCount") && ($("#allCount").textContent = ranks.length);
    const sorted = [...ranks].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    box.innerHTML = sorted.length
      ? sorted.map((rank, i) => {
          const next = sorted[i + 1];
          const range = next ? `${rank.minScore}+` : `${rank.minScore}+ (max)`;
          return `
            <article class="role" data-id="${rank.id}">
              <div class="role-header">
                <div style="display:flex;align-items:center;gap:14px;">
                  ${rank.iconUrl ? `<img src="${rank.iconUrl}" alt="" style="width:38px;height:38px;object-fit:contain;border-radius:8px;background:var(--c-surface-alt);padding:4px;" />` : `<span class="fi fi-ts-star" style="font-size:26px;color:var(--c-green-600);"></span>`}
                  <div>
                    <h2 class="role-title">${escapeHtml(rank.name || "")}</h2>
                    <span style="font-size:12px;color:var(--c-text-muted);font-weight:600;">${range} pts</span>
                  </div>
                </div>
                <span class="badge ready"><span class="fi fi-ts-flag"></span> Order ${i + 1}</span>
              </div>
              <div class="role-body">
                <p>${escapeHtml(rank.description || "No description yet.")}</p>
              </div>
              <div class="role-footer">
                <div class="role-actions">
                  <button type="button" class="edit" data-id="${rank.id}">Edit</button>
                  <button type="button" class="edit danger-text" data-delete-rank="${rank.id}">Delete</button>
                </div>
              </div>
            </article>`;
        }).join("")
      : `<p class="loading" style="padding:40px;text-align:center;color:var(--c-text-muted);">No ranks yet. Click "CREATE RANK" to add one.</p>`;
  }

  function openDialog(rank) {
    const dialog = document.getElementById("rankDialog");
    if (!dialog) { console.error("[RankManager] #rankDialog not found"); showToast("Dialog not found", "error"); return; }
    editingId = rank?.id ?? null;
    iconFile = null;
    document.getElementById("dialogTitle").textContent = editingId ? "Edit rank" : "Create rank";
    document.getElementById("rankName").value = rank?.name || "";
    document.getElementById("rankMinScore").value = rank?.minScore ?? "";
    document.getElementById("rankDescription").value = rank?.description ?? "";
    document.getElementById("rankError").textContent = "";
    const preview = document.getElementById("rankPreview");
    if (rank?.iconUrl) { preview.src = rank.iconUrl; preview.hidden = false; }
    else { preview.src = ""; preview.hidden = true; }
    console.log("[RankManager] opening dialog");
    dialog.showModal();
  }

  function closeDialog() {
    const dialog = document.getElementById("rankDialog");
    if (dialog) dialog.close();
    editingId = null; iconFile = null;
  }

  async function deleteRank(id) {
    if (!confirm("Delete this rank tier?")) return;
    try { await fb.remove(fb.ref(db, `ranks/${id}`)); showToast("Rank deleted", "success"); }
    catch (e) { showToast("Delete failed: " + e.message, "error"); }
  }

  async function saveRank(data) {
    try {
      if (editingId) {
        await fb.update(fb.ref(db, `ranks/${editingId}`), { ...data, updatedAt: Date.now() });
        showToast("Rank updated", "success");
      } else {
        const newRef = fb.push(fb.ref(db, "ranks"));
        await fb.set(newRef, { ...data, order: ranks.length, createdAt: Date.now(), updatedAt: Date.now() });
        showToast("Rank created", "success");
      }
      closeDialog();
    } catch (e) { showToast("Save failed: " + e.message, "error"); }
  }

  function init() {
    connectFirebase().then(() => {
      console.log("[RankManager] Firebase connected, binding events...");

      const createBtn = document.getElementById("createRankBtn");
      if (createBtn) {
        createBtn.addEventListener("click", function() {
          console.log("[RankManager] CREATE RANK clicked");
          openDialog(null);
        });
      } else {
        console.error("[RankManager] #createRankBtn not found!");
      }

      const cancelBtn = document.getElementById("rankCancel");
      if (cancelBtn) cancelBtn.addEventListener("click", closeDialog);

      const closeBtn = document.getElementById("rankCloseBtn");
      if (closeBtn) closeBtn.addEventListener("click", closeDialog);

      const dialog = document.getElementById("rankDialog");
      if (dialog) dialog.addEventListener("close", function() { editingId = null; iconFile = null; });

      const form = document.getElementById("rankForm");
      if (form) {
        form.addEventListener("submit", async function(e) {
          e.preventDefault();
          const name = document.getElementById("rankName").value.trim();
          const minScore = parseInt(document.getElementById("rankMinScore").value, 10);
          const description = document.getElementById("rankDescription").value.trim();
          if (!name || isNaN(minScore)) return;
          const saveBtn = form.querySelector(".save");
          if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = "Saving…"; }
          try {
            let iconUrl = editingId ? (ranks.find(function(r) { return r.id === editingId; })?.iconUrl || "") : "";
            if (iconFile) {
              const result = await uploadImageToCloudinary(iconFile, "rank-icons");
              iconUrl = result.url;
            }
            await saveRank({ name, minScore, description, iconUrl });
          } catch (e) { showToast("Error: " + e.message, "error"); }
          finally { if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "Save rank"; } }
        });
      }

      document.addEventListener("click", function(event) {
        const editBtn = event.target.closest("[data-id]");
        const deleteBtn = event.target.closest("[data-delete-rank]");
        if (editBtn) {
          const rank = ranks.find(function(r) { return r.id === editBtn.dataset.id; });
          if (rank) openDialog(rank);
        } else if (deleteBtn) {
          deleteRank(deleteBtn.dataset.deleteRank);
        }
      });

      enableDropzone({
        zone: document.getElementById("rankDropzone"),
        input: document.getElementById("rankImageInput"),
        preview: document.getElementById("rankPreview"),
        onFile: function(file) { iconFile = file; },
      });

      startListening();
    }).catch(function(err) {
      console.error("[RankManager] init failed:", err);
    });
  }

  function startListening() {
    if (unsubscribe) unsubscribe();
    const r = fb.ref(db, "ranks");
    unsubscribe = fb.onValue(r, function(snap) {
      const val = snap.val();
      ranks = val ? Object.entries(val).map(function(e) { return { id: e[0], ...e[1] }; }) : [];
      render();
    });
  }

  function destroy() {
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
    ranks = [];
  }

  return { init, destroy };
})();

export default RankManager;
