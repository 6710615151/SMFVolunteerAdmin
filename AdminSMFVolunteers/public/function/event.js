import {
  getFirebase,
  getClientFirebase,
  escapeHtml,
  showToast,
  uploadImageToCloudinary,
  removeImageFromCloudinary,
  enableDropzone,
  sendNewEventEmail
} from "./appConfig.js";

const EventManager = (() => {
  let db = null;
  let fb = null;
  let unsubscribe = null;
  let clientDb = null;
  let clientFb = null;
  let clientUnsubscribe = null;

  let eventList = [];
  let editingEvent = null;
  let selectedEvent = null;
  let imageFile = null;
  let step = 1;
  let optInUsers = [];

  const $ = (selector) => document.querySelector(selector);

  async function connectFirebase() {
    if (db) return;
    const { db: database, dbSdk } = await getFirebase();
    db = database;
    fb = dbSdk;
  }

  function formatDate(date) {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    }).format(new Date(`${date}T00:00:00`));
  }

  function openModal(id) {
    const modal = $(id);
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
  }

  function closeModal(id) {
    const modal = $(id);
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
  }

  function filteredEvents() {
    const search = ($("#eventSearch").value || "").trim().toLowerCase();

    return eventList.filter((event) =>
      `${event.title} ${event.location} ${event.description || ""}`
        .toLowerCase()
        .includes(search)
    );
  }

  function render() {
    const box = $("#events");
    if (!box) return;

    const visible = filteredEvents();
    $("#eventCount").textContent = visible.length;

    box.innerHTML = visible.length
      ? visible.map((event) => `
          <article class="event-bar" data-id="${event.id}">
            <img
              src="${escapeHtml(event.imageUrl)}"
              alt="${escapeHtml(event.title)}"
            />

            <div class="event-bar-body">
              <h2>${escapeHtml(event.title)}</h2>
              <p>${escapeHtml(event.description || "No additional details.")}</p>
            </div>

            <div class="event-bar-meta">
              <span class="event-card-date">${formatDate(event.eventDate)}</span>
              <span><span class="fi fi-ts-clock"> </span> ${escapeHtml(event.eventTime.slice(0, 5))}</span>
              <span><span class="fi fi-ts-land-layer-location"> </span> ${escapeHtml(event.location)}</span>
            </div>
          </article>
        `).join("")
      : `<p class="event-loading">No events found.</p>`;
  }

  /* ── 3-step wizard control ─────────────────────────────── */
  function setStep(next) {
    step = next;

    document.querySelectorAll(".wizard-tab[data-estep]").forEach((tab) => {
      tab.classList.toggle("active", Number(tab.dataset.estep) === step);
    });
    document.querySelectorAll("[data-epanel]").forEach((panel) => {
      panel.classList.toggle("active", Number(panel.dataset.epanel) === step);
    });

    $("#eventPrev").disabled = step === 1;
    $("#eventNext").hidden = step === 3;
    $("#eventSaveBtn").hidden = step !== 3;
  }

  function openForm(event = null) {
    editingEvent = event;
    imageFile = null;

    $("#eventFormTitle").textContent = event ? "Edit event" : "Create event";

    $("#eventTitle").value = event?.title || "";
    $("#eventDate").value = event?.eventDate || "";
    $("#eventTime").value = event?.eventTime?.slice(0, 5) || "";
    $("#eventLocation").value = event?.location || "";
    $("#eventDescription").value = event?.description || "";
    $("#eventImage").value = "";
    $("#eventError").textContent = "";

    const preview = $("#eventPreview");
    preview.hidden = !event?.imageUrl;
    if (event?.imageUrl) preview.src = event.imageUrl;

    setStep(1);
    openModal("#eventFormModal");
  }

  function openDetail(event) {
    selectedEvent = event;

    $("#eventDetailImage").src = event.imageUrl;
    $("#eventDetailImage").alt = event.title;
    $("#eventDetailDate").textContent = formatDate(event.eventDate);
    $("#eventDetailTitle").textContent = event.title;
    $("#eventDetailTime").textContent = ` ${event.eventTime.slice(0, 5)}`;
    $("#eventDetailLocation").textContent = ` ${event.location}`;
    $("#eventDetailDescription").textContent =
      event.description || "No additional details.";

    openModal("#eventDetailModal");
  }

  function validateStep(current) {
    if (current === 1) {
      const title = $("#eventTitle").value.trim();
      const date = $("#eventDate").value;
      const time = $("#eventTime").value;
      const location = $("#eventLocation").value.trim();

      if (!title || !date || !time || !location) {
        $("#eventError").textContent = "Please complete all required fields.";
        return false;
      }
    }

    $("#eventError").textContent = "";
    return true;
  }

  async function saveEvent(event) {
    event.preventDefault();

    const title = $("#eventTitle").value.trim();
    const eventDate = $("#eventDate").value;
    const eventTime = $("#eventTime").value;
    const location = $("#eventLocation").value.trim();
    const description = $("#eventDescription").value.trim();

    if (!title || !eventDate || !eventTime || !location) {
      setStep(1);
      $("#eventError").textContent = "Please complete all required fields.";
      return;
    }

    if (!editingEvent && !imageFile) {
      setStep(3);
      $("#eventError").textContent = "Please select an event image.";
      return;
    }

    const saveBtn = $("#eventSaveBtn");
    saveBtn.disabled = true;

    try {
      let imageUrl = editingEvent?.imageUrl || "";
      let imagePath = editingEvent?.imagePath || "";

      if (imageFile) {
        const uploaded = await uploadImageToCloudinary(imageFile, "events");
        imageUrl = uploaded.url;
        imagePath = uploaded.path;
      }

      const data = {
        title,
        eventDate,
        eventTime,
        location,
        description,
        imageUrl,
        imagePath,
        updatedAt: Date.now()
      };

      if (editingEvent) {
        const oldImagePath = editingEvent.imagePath;
        await fb.update(fb.ref(db, `events/${editingEvent.id}`), data);

        // อัปโหลดรูปใหม่สำเร็จแล้วค่อยลบรูปเก่า
        if (imageFile && oldImagePath) {
          removeImageFromCloudinary(oldImagePath);
        }
      } else {
        const newEventRef = fb.push(fb.ref(db, "events"));

        await fb.set(newEventRef, {
          ...data,
          createdAt: Date.now()
        });

        // แจ้งเตือนทางอีเมลผ่าน EmailJS ทุกครั้งที่มี event ใหม่
        // ส่งเฉพาะชื่อ event และ url รูปภาพเท่านั้น
        try {
          await sendNewEventEmail({ title, imageUrl, toEmails: optInUsers });
        } catch (emailError) {
          console.error("[Event] EmailJS notify error:", emailError);
          showToast("Event saved, but some email notifications failed to send", "error");
        }
      }

      closeModal("#eventFormModal");
      showToast("Event saved", "success");
    } catch (error) {
      console.error("[Event] Save error:", error);
      $("#eventError").textContent = error.message || "Cannot save event.";
    } finally {
      saveBtn.disabled = false;
    }
  }

  async function deleteSelectedEvent() {
    if (!selectedEvent) return;

    const confirmed = window.confirm(
      `Delete "${selectedEvent.title}" and its image?`
    );

    if (!confirmed) return;

    try {
      await fb.remove(fb.ref(db, `events/${selectedEvent.id}`));

      if (selectedEvent.imagePath) {
        removeImageFromCloudinary(selectedEvent.imagePath);
      }

      closeModal("#eventDetailModal");
      selectedEvent = null;
      showToast("Event deleted", "success");
    } catch (error) {
      console.error("[Event] Delete error:", error);
      alert(error.message || "Cannot delete event.");
    }
  }

  function bindEvents() {
    $("#createEventButton").onclick = () => openForm();
    $("#eventSearch").oninput = render;
    $("#eventForm").onsubmit = saveEvent;

    document.querySelectorAll(".wizard-tab[data-estep]").forEach((tab) => {
      tab.onclick = () => setStep(Number(tab.dataset.estep));
    });

    $("#eventNext").onclick = () => {
      if (!validateStep(step)) return;
      setStep(Math.min(3, step + 1));
    };
    $("#eventPrev").onclick = () => setStep(Math.max(1, step - 1));

    enableDropzone({
      zone: $("#eventDropzone"),
      input: $("#eventImage"),
      preview: $("#eventPreview"),
      onFile: (file) => { imageFile = file; }
    });

    document.querySelectorAll("[data-close]").forEach((button) => {
      button.onclick = () => closeModal(`#${button.dataset.close}`);
    });

    document.querySelectorAll(".event-modal").forEach((modal) => {
      modal.onmousedown = (event) => {
        if (
          event.target === modal ||
          event.target.classList.contains("event-modal-backdrop")
        ) {
          closeModal(`#${modal.id}`);
        }
      };
    });

    $("#events").onclick = (event) => {
      const card = event.target.closest(".event-bar");
      if (!card) return;

      const selected = eventList.find((item) => item.id === card.dataset.id);
      if (selected) openDetail(selected);
    };

    $("#editEventButton").onclick = () => {
      closeModal("#eventDetailModal");
      openForm(selectedEvent);
    };

    $("#resendEmailButton").onclick = async () => {
      if (!selectedEvent) return;
      try {
        await sendNewEventEmail({ 
          title: selectedEvent.title, 
          imageUrl: selectedEvent.imageUrl,
          toEmails: optInUsers 
        });
        showToast("Emails resent successfully!", "success");
      } catch (emailError) {
        console.error("[Event] Resend email error:", emailError);
        showToast("Failed to resend some emails", "error");
      }
    };

    $("#deleteEventButton").onclick = deleteSelectedEvent;
  }

  async function init() {
    if (!$("#events")) return;

    try {
      await connectFirebase();
      const { db: cDb, dbSdk: cFb } = await getClientFirebase();
      clientDb = cDb;
      clientFb = cFb;
      bindEvents();

      unsubscribe?.();

      unsubscribe = fb.onValue(
        fb.ref(db, "events"),
        (snapshot) => {
          eventList = Object.entries(snapshot.val() || {})
            .map(([id, event]) => ({ id, ...event }))
            .sort((a, b) => {
              const dateA = `${a.eventDate}T${a.eventTime}`;
              const dateB = `${b.eventDate}T${b.eventTime}`;
              return dateA.localeCompare(dateB);
            });

          render();
        },
        (error) => {
          console.error("[Event] Load error:", error);
          const box = $("#events");
          if (box) box.innerHTML =
            `<p class="event-loading">Cannot load events.</p>`;
        }
      );

      clientUnsubscribe?.();

      clientUnsubscribe = clientFb.onValue(
        clientFb.ref(clientDb, "email-allow"),
        (snapshot) => {
          optInUsers = Object.entries(snapshot.val() || {})
            .map(([, entry]) => entry.email)
            .filter(Boolean);

          console.log("[Event] Opt-in users loaded:", optInUsers);
        },
        (error) => {
          console.error("[Event] Load opt-in users error:", error);
        }
      );
    } catch (error) {
      console.error("[Event] Init error:", error);
    }
  }

  function destroy() {
    unsubscribe?.();
    unsubscribe = null;
    clientUnsubscribe?.();
    clientUnsubscribe = null;
  }

  return { init, destroy };
})();

export default EventManager;
window.EventManager = EventManager;
