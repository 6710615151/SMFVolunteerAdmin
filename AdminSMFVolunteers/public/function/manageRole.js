import {
  getFirebase,
  escapeHtml,
  showToast,
  uploadImageToCloudinary,
  removeImageFromCloudinary,
  enableDropzone
} from "./appConfig.js";

const Role = (() => {
  let db = null;
  let fb = null;
  let unsubscribe = null;
  let roles = [];
  let editingId = null;

  let currentRoleId = null;      // role open in the content dialog
  let activeSession = "tutorials"; // tutorials | quizzes | todos
  const SESSION_ORDER = ["tutorials", "quizzes", "todos"];

  let editingTutorialId = null;
  let tutorialStep = 1;
  let tutorialFile = null;

  let editingQuizId = null;
  let quizStep = 1;
  let quizFile = null;
  let quizAnswer = null;

  let editingTodoId = null;

  const $ = (sel) => document.querySelector(sel);

  const childList = (role, key) =>
    role?.[key] ? Object.entries(role[key]).map(([id, v]) => ({ id, ...v })) : [];

  // Items with a saved `order` (set by drag-and-drop) always sort ahead of
  // items that only have a createdAt timestamp, since order values are
  // small sequential integers. Once a list is reordered once, every item
  // in it gets an order value, so the whole list stays consistent.
  const sortForDisplay = (list) =>
    [...list].sort((a, b) => {
      const ao = a.order ?? a.createdAt ?? 0;
      const bo = b.order ?? b.createdAt ?? 0;
      return ao - bo;
    });

  const isReady = (role) =>
    childList(role, "tutorials").length > 0 &&
    childList(role, "quizzes").length > 0 &&
    childList(role, "todos").length > 0;

  async function connectFirebase() {
    if (db) return;
    const { db: database, dbSdk } = await getFirebase();
    db = database;
    fb = dbSdk;
  }

  /* ───────────────────────── List rendering ───────────────────────── */

  function render() {
    const box = $("#roles");
    if (!box) return;

    const allCount = roles.length;
    const readyCount = roles.filter(isReady).length;

    $("#allCount") && ($("#allCount").textContent = allCount);
    $("#readyCount") && ($("#readyCount").textContent = readyCount);
    $("#notReadyCount") && ($("#notReadyCount").textContent = allCount - readyCount);

    const statusFilter = $("#statusFilter")?.value || "all";
    const search = ($("#search")?.value || "").trim().toLowerCase();

    const visible = roles.filter((role) => {
      if (statusFilter !== "all" && String(isReady(role) ? 1 : 0) !== statusFilter) return false;
      if (search && !role.name.toLowerCase().includes(search)) return false;
      return true;
    });

    $("#visibleCount") && ($("#visibleCount").textContent = visible.length);

    box.innerHTML = visible.length
      ? visible.map((role) => {
          const ready = isReady(role);
          const tCount = childList(role, "tutorials").length;
          const qCount = childList(role, "quizzes").length;
          const doCount = childList(role, "todos").length;

          return `
            <article class="role" data-id="${role.id}">
              <div class="role-header">
                <h2 class="role-title">${escapeHtml(role.name)}</h2>
                <span class="badge ${ready ? "ready" : "not-ready"}">
                  ${ready ? `<span class="fi fi-ts-check-circle"></span> READY` : `<span class="fi fi-ts-ban"></span> NOT READY`}
                </span>
              </div>

              <div class="role-body">
                <p>${escapeHtml(role.description || "No description yet.")}</p>
              </div>

              <div class="role-footer">
                <div class="role-points">
                  <span class="fi fi-ts-star"></span> ${role.points || 0} pts
                </div>
                <div class="role-progress">
                  <span class="${tCount ? "done" : ""}">Tutorial (${tCount})</span>
                  <span class="${qCount ? "done" : ""}">Quiz (${qCount})</span>
                  <span class="${doCount ? "done" : ""}">To-do (${doCount})</span>
                </div>

                <div class="role-actions">
                  <button type="button" class="content-btn" data-content="${role.id}">Content</button>
                  <button type="button" class="edit" data-id="${role.id}">Edit</button>
                  <button type="button" class="edit danger-text" data-delete-role="${role.id}">Delete</button>
                </div>
              </div>
            </article>
          `;
        }).join("")
      : `<p class="empty">No role boxes found.</p>`;

    if (currentRoleId) renderContentDialog();
  }

  /* ───────────────────────── Basic role dialog ───────────────────────── */

  function openDialog(role = null) {
    const dialog = $("#roleDialog");
    if (!dialog) return;

    editingId = role?.id ?? null;
    $("#roleDialogTitle").textContent = editingId ? "Edit role" : "Create role";
    $("#name").value = role?.name ?? "";
    $("#description").value = role?.description ?? "";
    $("#points") && ($("#points").value = role?.points ?? "");
    $("#error").textContent = "";

    dialog.showModal();
  }

  function closeDialog() {
    $("#roleDialog")?.close();
    editingId = null;
  }

  /* ───────────────────────── Content (session) dialog ───────────────────────── */

  function getCurrentRole() {
    return roles.find((r) => r.id === currentRoleId) || null;
  }

  function setActiveSession(session) {
    activeSession = session;

    document.querySelectorAll(".wizard-tab[data-session]").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.session === session);
    });

    document.querySelectorAll("[data-session-panel]").forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.sessionPanel === session);
    });

    const idx = SESSION_ORDER.indexOf(session);
    const prevBtn = $("#contentPrevBtn");
    const nextBtn = $("#contentNextBtn");
    if (prevBtn) prevBtn.disabled = idx === 0;
    if (nextBtn) nextBtn.textContent = idx === SESSION_ORDER.length - 1 ? "Done" : "Next session →";
  }

  function renderContentDialog() {
    const role = getCurrentRole();
    if (!role) return;

    $("#contentDialogTitle").textContent = role.name;

    document.querySelectorAll(".wizard-tab[data-session]").forEach((tab) => {
      const key = tab.dataset.session;
      tab.classList.toggle("done", childList(role, key).length > 0);
    });

    const tutorials = sortForDisplay(childList(role, "tutorials"));
    $("#tutorialList").innerHTML = tutorials.length
      ? tutorials.map((t, i) => `
          <div class="content-row is-reorderable" data-row-id="${t.id}" data-tutorial-id="${t.id}">
            <span class="row-drag" draggable="true" title="Drag to reorder">⠿</span>
            <span class="row-no">${i + 1}</span>
            ${t.imageUrl ? `<img class="row-thumb" src="${t.imageUrl}" alt="" draggable="false">` : ""}
            <div class="row-body">
              <strong>${escapeHtml(t.name)}</strong>
              <span>${escapeHtml(t.description || "")}</span>
            </div>
            <div class="row-actions">
              <button type="button" data-edit-tutorial="${t.id}">Edit</button>
              <button type="button" class="danger" data-delete-tutorial="${t.id}">Delete</button>
            </div>
          </div>`).join("")
      : `<p class="loading">No tutorials yet — add the first one.</p>`;

    const quizzes = sortForDisplay(childList(role, "quizzes"));
    $("#quizList").innerHTML = quizzes.length
      ? quizzes.map((q, i) => `
          <div class="content-row is-reorderable" data-row-id="${q.id}" data-quiz-id="${q.id}">
            <span class="row-drag" draggable="true" title="Drag to reorder">⠿</span>
            <span class="row-no">${i + 1}</span>
            ${q.imageUrl ? `<img class="row-thumb" src="${q.imageUrl}" alt="" draggable="false">` : ""}
            <div class="row-body">
              <strong>${escapeHtml(q.question)}</strong>
            </div>
            <span class="row-answer ${q.answer === "yes" ? "yes" : "no"}">${q.answer === "yes" ? "YES" : "NO"}</span>
            <div class="row-actions">
              <button type="button" data-edit-quiz="${q.id}">Edit</button>
              <button type="button" class="danger" data-delete-quiz="${q.id}">Delete</button>
            </div>
          </div>`).join("")
      : `<p class="loading">No quiz questions yet — add the first one.</p>`;

    const todos = childList(role, "todos").sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    $("#todoList").innerHTML = todos.length
      ? todos.map((t, i) => `
          <div class="content-row" data-todo-id="${t.id}">
            <span class="row-no">${i + 1}</span>
            <div class="row-body"><strong>${escapeHtml(t.text)}</strong></div>
            <div class="row-actions">
              <button type="button" data-edit-todo="${t.id}">Edit</button>
              <button type="button" class="danger" data-delete-todo="${t.id}">Delete</button>
            </div>
          </div>`).join("")
      : `<p class="loading">No to-do items yet — add the first one.</p>`;
  }

  function openContentDialog(roleId) {
    currentRoleId = roleId;
    setActiveSession("tutorials");
    renderContentDialog();
    $("#roleContentDialog").showModal();
  }

  function closeContentDialog() {
    $("#roleContentDialog")?.close();
    currentRoleId = null;
  }

  /* ───────────────────────── Tutorial mini-wizard ───────────────────────── */

  function setTutorialStep(step) {
    tutorialStep = step;

    document.querySelectorAll(".wizard-tab[data-tstep]").forEach((tab) => {
      tab.classList.toggle("active", Number(tab.dataset.tstep) === step);
    });
    document.querySelectorAll("[data-tpanel]").forEach((panel) => {
      panel.classList.toggle("active", Number(panel.dataset.tpanel) === step);
    });

    $("#tutorialPrev").disabled = step === 1;
    $("#tutorialNext").hidden = step === 3;
    $("#tutorialSave").hidden = step !== 3;
  }

  function openTutorialDialog(tutorial = null) {
    editingTutorialId = tutorial?.id ?? null;
    tutorialFile = null;

    $("#tutorialFormTitle").textContent = editingTutorialId ? "Edit tutorial" : "Add tutorial";
    $("#tutorialName").value = tutorial?.name ?? "";
    $("#tutorialDescription").value = tutorial?.description ?? "";
    $("#tutorialError").textContent = "";

    const preview = $("#tutorialPreview");
    if (tutorial?.imageUrl) {
      preview.src = tutorial.imageUrl;
      preview.hidden = false;
    } else {
      preview.src = "";
      preview.hidden = true;
    }

    setTutorialStep(1);
    $("#tutorialFormDialog").showModal();
  }

  async function saveTutorial() {
    const role = getCurrentRole();
    if (!role) return;

    const name = $("#tutorialName").value.trim();
    if (!name) {
      setTutorialStep(1);
      $("#tutorialError").textContent = "Fill tutorial name";
      return;
    }

    const description = $("#tutorialDescription").value.trim();
    const saveBtn = $("#tutorialSave");
    saveBtn.disabled = true;

    try {
      const data = { name, description, updatedAt: Date.now() };

      if (tutorialFile) {
        const uploaded = await uploadImageToCloudinary(tutorialFile, `tutorials/${role.id}`);
        data.imageUrl = uploaded.url;
        data.imagePath = uploaded.path;
      }

      if (editingTutorialId) {
        await fb.update(fb.ref(db, `roles/${role.id}/tutorials/${editingTutorialId}`), data);
      } else {
        const newRef = fb.push(fb.ref(db, `roles/${role.id}/tutorials`));
        await fb.set(newRef, { ...data, createdAt: Date.now() });
      }

      $("#tutorialFormDialog").close();
      showToast("Tutorial saved", "success");
    } catch (error) {
      console.error("[Role] tutorial save failed:", error);
      $("#tutorialError").textContent = error.message || "Save failed, please try again.";
    } finally {
      saveBtn.disabled = false;
    }
  }

  async function deleteTutorial(id) {
    const role = getCurrentRole();
    if (!role) return;
    if (!confirm("Delete this tutorial?")) return;

    const item = childList(role, "tutorials").find((t) => t.id === id);
    await fb.remove(fb.ref(db, `roles/${role.id}/tutorials/${id}`));
    if (item?.imagePath) removeImageFromCloudinary(item.imagePath);
    showToast("Tutorial deleted", "success");
  }

  /* ───────────────────────── Quiz mini-wizard ───────────────────────── */

  function setQuizStep(step) {
    quizStep = step;

    document.querySelectorAll(".wizard-tab[data-qstep]").forEach((tab) => {
      tab.classList.toggle("active", Number(tab.dataset.qstep) === step);
    });
    document.querySelectorAll("[data-qpanel]").forEach((panel) => {
      panel.classList.toggle("active", Number(panel.dataset.qpanel) === step);
    });

    $("#quizPrev").disabled = step === 1;
    $("#quizNext").hidden = step === 3;
    $("#quizSave").hidden = step !== 3;
  }

  function openQuizDialog(quiz = null) {
    editingQuizId = quiz?.id ?? null;
    quizFile = null;
    quizAnswer = quiz?.answer ?? null;

    $("#quizFormTitle").textContent = editingQuizId ? "Edit quiz question" : "Add quiz question";
    $("#quizQuestion").value = quiz?.question ?? "";
    $("#quizError").textContent = "";

    document.querySelectorAll(".yesno-btn").forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.answer === quizAnswer);
    });

    const preview = $("#quizPreview");
    if (quiz?.imageUrl) {
      preview.src = quiz.imageUrl;
      preview.hidden = false;
    } else {
      preview.src = "";
      preview.hidden = true;
    }

    setQuizStep(1);
    $("#quizFormDialog").showModal();
  }

  async function saveQuiz() {
    const role = getCurrentRole();
    if (!role) return;

    const question = $("#quizQuestion").value.trim();
    if (!question) {
      setQuizStep(1);
      $("#quizError").textContent = "กรุณากรอกคำถาม";
      return;
    }

    if (!quizAnswer) {
      setQuizStep(2);
      $("#quizError").textContent = "กรุณาเลือกคำตอบที่ถูกต้อง (Yes/No)";
      return;
    }

    const saveBtn = $("#quizSave");
    saveBtn.disabled = true;

    try {
      const data = { question, answer: quizAnswer, updatedAt: Date.now() };

      if (quizFile) {
        const uploaded = await uploadImageToCloudinary(quizFile, `quizzes/${role.id}`);
        data.imageUrl = uploaded.url;
        data.imagePath = uploaded.path;
      }

      if (editingQuizId) {
        await fb.update(fb.ref(db, `roles/${role.id}/quizzes/${editingQuizId}`), data);
      } else {
        const newRef = fb.push(fb.ref(db, `roles/${role.id}/quizzes`));
        await fb.set(newRef, { ...data, createdAt: Date.now() });
      }

      $("#quizFormDialog").close();
      showToast("Quiz question saved", "success");
    } catch (error) {
      console.error("[Role] quiz save failed:", error);
      $("#quizError").textContent = error.message || "Save failed, please try again.";
    } finally {
      saveBtn.disabled = false;
    }
  }

  async function deleteQuiz(id) {
    const role = getCurrentRole();
    if (!role) return;
    if (!confirm("Delete this quiz question?")) return;

    const item = childList(role, "quizzes").find((q) => q.id === id);
    await fb.remove(fb.ref(db, `roles/${role.id}/quizzes/${id}`));
    if (item?.imagePath) removeImageFromCloudinary(item.imagePath);
    showToast("Quiz question deleted", "success");
  }

  /* ───────────────────────── To-do item ───────────────────────── */

  function openTodoDialog(todo = null) {
    editingTodoId = todo?.id ?? null;
    $("#todoFormTitle").textContent = editingTodoId ? "Edit to-do item" : "Add to-do item";
    $("#todoText").value = todo?.text ?? "";
    $("#todoError").textContent = "";
    $("#todoFormDialog").showModal();
  }

  async function saveTodo() {
    const role = getCurrentRole();
    if (!role) return;

    const text = $("#todoText").value.trim();
    if (!text) {
      $("#todoError").textContent = "กรุณากรอกข้อความ";
      return;
    }

    try {
      if (editingTodoId) {
        await fb.update(fb.ref(db, `roles/${role.id}/todos/${editingTodoId}`), { text, updatedAt: Date.now() });
      } else {
        const newRef = fb.push(fb.ref(db, `roles/${role.id}/todos`));
        await fb.set(newRef, { text, createdAt: Date.now() });
      }

      $("#todoFormDialog").close();
      showToast("To-do item saved", "success");
    } catch (error) {
      console.error("[Role] todo save failed:", error);
      $("#todoError").textContent = "Save failed, please try again.";
    }
  }

  async function deleteTodo(id) {
    const role = getCurrentRole();
    if (!role) return;
    if (!confirm("Delete this to-do item?")) return;

    await fb.remove(fb.ref(db, `roles/${role.id}/todos/${id}`));
    showToast("To-do item deleted", "success");
  }

  async function deleteRole(id) {
    const role = roles.find((r) => r.id === id);
    if (!role) return;
    if (!confirm(`Delete role "${role.name}"? This also removes its tutorials, quiz, and to-do list.`)) return;

    await fb.remove(fb.ref(db, `roles/${id}`));
    showToast("Role deleted", "success");
  }

  /* ───────────────────────── Drag-and-drop reordering ───────────────────────── */

  // Generic reorder for the tutorial / quiz content-lists. Dragging a row
  // moves it live in the DOM; on drop the new top-to-bottom order is saved
  // to Firebase as an `order` field on each item.
  function enableRowDragReorder(listEl, key) {
    if (!listEl) return;
    let draggedRow = null;

    listEl.addEventListener("dragstart", (event) => {
      // For drag events, event.target is the draggable element itself
      // (the handle, since only .row-drag carries draggable="true") —
      // not whatever element the mouse happened to be over, so we find
      // the row by walking up from the handle rather than checking
      // descendants of event.target.
      const handle = event.target.closest(".row-drag");
      if (!handle) {
        event.preventDefault();
        return;
      }
      const row = handle.closest(".content-row");
      if (!row) return;

      draggedRow = row;
      row.classList.add("dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", row.dataset.rowId || "");
    });

    listEl.addEventListener("dragover", (event) => {
      if (!draggedRow) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";

      const row = event.target.closest(".content-row");
      if (!row || row === draggedRow) return;

      const rect = row.getBoundingClientRect();
      const isBefore = event.clientY - rect.top < rect.height / 2;
      listEl.insertBefore(draggedRow, isBefore ? row : row.nextSibling);
    });

    listEl.addEventListener("drop", (event) => event.preventDefault());

    listEl.addEventListener("dragend", async () => {
      if (!draggedRow) return;
      draggedRow.classList.remove("dragging");
      draggedRow = null;
      await persistRowOrder(listEl, key);
    });
  }

  async function persistRowOrder(listEl, key) {
    const role = getCurrentRole();
    if (!role) return;

    const rows = [...listEl.querySelectorAll(".content-row")];
    if (!rows.length) return;

    const updates = {};
    rows.forEach((row, index) => {
      const numEl = row.querySelector(".row-no");
      if (numEl) numEl.textContent = index + 1;
      const id = row.dataset.rowId;
      if (id) updates[`${id}/order`] = index;
    });

    try {
      await fb.update(fb.ref(db, `roles/${role.id}/${key}`), updates);
    } catch (error) {
      console.error(`[Role] reorder ${key} failed:`, error);
      showToast("Could not save the new order, please try again.", "error");
      renderContentDialog();
    }
  }

  /* ───────────────────────── Event binding ───────────────────────── */

  function bindEvents() {
    $("#createButton") && ($("#createButton").onclick = () => openDialog());
    $("#cancel") && ($("#cancel").onclick = () => closeDialog());
    $("#roleCloseBtn") && ($("#roleCloseBtn").onclick = () => closeDialog());
    $("#tutorialCloseBtn") && ($("#tutorialCloseBtn").onclick = () => $("#tutorialFormDialog").close());
    $("#quizCloseBtn") && ($("#quizCloseBtn").onclick = () => $("#quizFormDialog").close());
    $("#todoCloseBtn") && ($("#todoCloseBtn").onclick = () => $("#todoFormDialog").close());
    $("#search") && ($("#search").oninput = render);
    $("#statusFilter") && ($("#statusFilter").onchange = render);

    $("#roles").onclick = (event) => {
      const editBtn = event.target.closest(".edit:not(.danger-text)");
      const contentBtn = event.target.closest(".content-btn");
      const deleteBtn = event.target.closest("[data-delete-role]");

      if (editBtn) {
        const role = roles.find((r) => r.id === editBtn.dataset.id);
        if (role) openDialog(role);
      } else if (contentBtn) {
        openContentDialog(contentBtn.dataset.content);
      } else if (deleteBtn) {
        deleteRole(deleteBtn.dataset.deleteRole);
      }
    };

    $("#roleForm").onsubmit = async (event) => {
      event.preventDefault();

      const name = $("#name").value.trim();
      const description = $("#description").value.trim();
      const points = $("#points") ? parseInt($("#points").value, 10) || 0 : 0;

      if (!name) {
        $("#name").focus();
        return;
      }

      const data = { name, description, points, updatedAt: Date.now() };

      try {
        if (editingId) {
          await fb.update(fb.ref(db, `roles/${editingId}`), data);
        } else {
          const newRoleRef = fb.push(fb.ref(db, "roles"));
          await fb.set(newRoleRef, { ...data, createdAt: Date.now() });
        }

        closeDialog();
        showToast("Role saved", "success");
      } catch (error) {
        console.error("[Role] Save failed:", error);
        $("#error").textContent = "Cannot save role. Please try again.";
      }
    };

    /* Content dialog: sessions + list actions */
    $("#closeContentDialog").onclick = () => closeContentDialog();

    document.querySelectorAll(".wizard-tab[data-session]").forEach((tab) => {
      tab.onclick = () => setActiveSession(tab.dataset.session);
    });

    $("#contentPrevBtn").onclick = () => {
      const idx = SESSION_ORDER.indexOf(activeSession);
      if (idx > 0) setActiveSession(SESSION_ORDER[idx - 1]);
    };

    $("#contentNextBtn").onclick = () => {
      const idx = SESSION_ORDER.indexOf(activeSession);
      if (idx < SESSION_ORDER.length - 1) setActiveSession(SESSION_ORDER[idx + 1]);
      else closeContentDialog();
    };

    $("#addTutorialBtn").onclick = () => openTutorialDialog();
    $("#addQuizBtn").onclick = () => openQuizDialog();
    $("#addTodoBtn").onclick = () => openTodoDialog();

    $("#tutorialList").onclick = (e) => {
      const editId = e.target.closest("[data-edit-tutorial]")?.dataset.editTutorial;
      const delId = e.target.closest("[data-delete-tutorial]")?.dataset.deleteTutorial;
      const role = getCurrentRole();
      if (editId && role) openTutorialDialog(childList(role, "tutorials").find((t) => t.id === editId));
      if (delId) deleteTutorial(delId);
    };

    $("#quizList").onclick = (e) => {
      const editId = e.target.closest("[data-edit-quiz]")?.dataset.editQuiz;
      const delId = e.target.closest("[data-delete-quiz]")?.dataset.deleteQuiz;
      const role = getCurrentRole();
      if (editId && role) openQuizDialog(childList(role, "quizzes").find((q) => q.id === editId));
      if (delId) deleteQuiz(delId);
    };

    $("#todoList").onclick = (e) => {
      const editId = e.target.closest("[data-edit-todo]")?.dataset.editTodo;
      const delId = e.target.closest("[data-delete-todo]")?.dataset.deleteTodo;
      const role = getCurrentRole();
      if (editId && role) openTodoDialog(childList(role, "todos").find((t) => t.id === editId));
      if (delId) deleteTodo(delId);
    };

    enableRowDragReorder($("#tutorialList"), "tutorials");
    enableRowDragReorder($("#quizList"), "quizzes");

    /* Tutorial mini-wizard */
    document.querySelectorAll(".wizard-tab[data-tstep]").forEach((tab) => {
      tab.onclick = () => setTutorialStep(Number(tab.dataset.tstep));
    });
    $("#tutorialNext").onclick = () => setTutorialStep(Math.min(3, tutorialStep + 1));
    $("#tutorialPrev").onclick = () => setTutorialStep(Math.max(1, tutorialStep - 1));
    $("#tutorialCancel").onclick = () => $("#tutorialFormDialog").close();
    $("#tutorialForm").onsubmit = (e) => { e.preventDefault(); saveTutorial(); };

    enableDropzone({
      zone: $("#tutorialDropzone"),
      input: $("#tutorialImageInput"),
      preview: $("#tutorialPreview"),
      onFile: (file) => { tutorialFile = file; }
    });

    /* Quiz mini-wizard */
    document.querySelectorAll(".wizard-tab[data-qstep]").forEach((tab) => {
      tab.onclick = () => setQuizStep(Number(tab.dataset.qstep));
    });
    $("#quizNext").onclick = () => setQuizStep(Math.min(3, quizStep + 1));
    $("#quizPrev").onclick = () => setQuizStep(Math.max(1, quizStep - 1));
    $("#quizCancel").onclick = () => $("#quizFormDialog").close();
    $("#quizForm").onsubmit = (e) => { e.preventDefault(); saveQuiz(); };

    document.querySelectorAll(".yesno-btn").forEach((btn) => {
      btn.onclick = () => {
        quizAnswer = btn.dataset.answer;
        document.querySelectorAll(".yesno-btn").forEach((b) => b.classList.toggle("selected", b === btn));
      };
    });

    enableDropzone({
      zone: $("#quizDropzone"),
      input: $("#quizImageInput"),
      preview: $("#quizPreview"),
      onFile: (file) => { quizFile = file; }
    });

    /* To-do form */
    $("#todoCancel").onclick = () => $("#todoFormDialog").close();
    $("#todoForm").onsubmit = (e) => { e.preventDefault(); saveTodo(); };
  }

  async function init() {
    if (!$("#roles")) return;

    try {
      await connectFirebase();
      destroy();
      bindEvents();

      unsubscribe = fb.onValue(
        fb.ref(db, "roles"),
        (snapshot) => {
          roles = Object.entries(snapshot.val() || {})
            .map(([id, role]) => ({ id, ...role }))
            .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));

          render();
        },
        (error) => {
          console.error("[Role] Load failed:", error);
          $("#roles").innerHTML = `<p class="empty">Cannot load role boxes.</p>`;
        }
      );
    } catch (error) {
      console.error("[Role] Firebase initialization failed:", error);
      $("#roles").innerHTML = `<p class="empty">Cannot connect to Firebase.</p>`;
    }
  }

  function destroy() {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    currentRoleId = null;
  }

  return { init, destroy };
})();

export default Role;
window.Role = Role;
