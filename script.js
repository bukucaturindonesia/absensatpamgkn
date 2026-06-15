import { api, isConfigured, isDemoMode } from "./supabase.js";

const GUARD_SESSION_KEY = "gkn_employee_session";
const APP_TIME_ZONE = "Asia/Makassar";
const page = document.body.dataset.page;

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function localDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function localMonthKey(date = new Date()) {
  return localDateKey(date).slice(0, 7);
}

function formatDate(dateValue, options = {}) {
  const date = typeof dateValue === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateValue)
    ? new Date(`${dateValue}T12:00:00+08:00`)
    : new Date(dateValue);
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    day: "2-digit",
    month: "long",
    year: "numeric",
    ...options
  }).format(date);
}

function formatTime(timestamp) {
  if (!timestamp) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(timestamp));
}

function formatDateTime(timestamp) {
  if (!timestamp) return "-";
  return `${formatDate(timestamp, { month: "short" })}, ${formatTime(timestamp)} WITA`;
}

function setLoading(button, loading, label = "Memproses...") {
  if (!button) return;
  if (loading) {
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<i class="is-spinning" data-lucide="loader-circle"></i><span>${escapeHtml(label)}</span>`;
  } else {
    button.innerHTML = button.dataset.originalHtml || button.innerHTML;
    button.disabled = false;
  }
  refreshIcons();
}

function showToast(title, message = "", type = "success") {
  const region = $("#toastRegion");
  if (!region) return;
  const toast = document.createElement("div");
  const icon = type === "error" ? "circle-x" : type === "success" ? "circle-check" : "info";
  toast.className = `toast ${type}`;
  toast.innerHTML = `<i data-lucide="${icon}"></i><div><strong>${escapeHtml(title)}</strong>${message ? `<span>${escapeHtml(message)}</span>` : ""}</div>`;
  region.appendChild(toast);
  refreshIcons();
  window.setTimeout(() => toast.remove(), 4200);
}

function errorMessage(error) {
  const message = error?.message || "Terjadi kesalahan. Silakan coba lagi.";
  const known = {
    "Failed to fetch": "Tidak dapat terhubung ke server. Periksa internet dan konfigurasi Supabase.",
    "Invalid login credentials": "Username atau password/PIN tidak sesuai.",
    "new row violates row-level security policy": "Akses ditolak oleh kebijakan Supabase. Periksa RLS di README."
  };
  return known[message] || message;
}

function openModal(modal) {
  modal?.classList.remove("hidden");
  document.body.classList.add("modal-open");
}

function closeModal(modal) {
  modal?.classList.add("hidden");
  if (!document.querySelector(".modal:not(.hidden)")) document.body.classList.remove("modal-open");
}

function updateConfigNotice() {
  if (!isConfigured && !isDemoMode) $("#configNotice")?.classList.remove("hidden");
}

function setupPasswordToggles() {
  $$(".password-toggle").forEach((button) => {
    button.addEventListener("click", () => {
      const input = button.parentElement.querySelector("input");
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.setAttribute("aria-label", reveal ? "Sembunyikan password" : "Tampilkan password");
      button.setAttribute("title", reveal ? "Sembunyikan password" : "Tampilkan password");
      button.innerHTML = `<i data-lucide="${reveal ? "eye-off" : "eye"}"></i>`;
      refreshIcons();
    });
  });
}

function preserveDemoNavigation() {
  if (!isDemoMode) return;
  $$("a[href$='.html']").forEach((link) => {
    const url = new URL(link.href);
    url.searchParams.set("demo", "1");
    link.href = url.href;
  });
}

function statusMeta(record) {
  if (!record) return { label: "Belum Absen", className: "status-neutral" };
  if (record.check_out_time) return { label: "Pulang", className: "status-home" };
  if (record.status === "Terlambat") return { label: "Terlambat", className: "status-late" };
  return { label: "Hadir", className: "status-present" };
}

function guardSession() {
  try {
    return JSON.parse(sessionStorage.getItem(GUARD_SESSION_KEY));
  } catch {
    return null;
  }
}

function withDemo(path) {
  return `${path}${isDemoMode ? "?demo=1" : ""}`;
}

function initHome() {
  preserveDemoNavigation();
}

function initGuardLogin() {
  updateConfigNotice();
  setupPasswordToggles();

  const existing = guardSession();
  if (existing?.guard?.id && existing?.pin) {
    window.location.replace(withDemo("absen.html"));
    return;
  }

  $("#guardLoginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    const name = $("#guardName").value.trim();
    const pin = $("#guardPin").value.trim();
    setLoading(button, true, "Memeriksa akun...");

    try {
      const guard = await api.loginGuard(name, pin);
      sessionStorage.setItem(GUARD_SESSION_KEY, JSON.stringify({ guard, pin }));
      showToast("Login berhasil", `Selamat datang, ${guard.name}.`);
      window.setTimeout(() => window.location.assign(withDemo("absen.html")), 450);
    } catch (error) {
      showToast("Login gagal", errorMessage(error), "error");
      setLoading(button, false);
    }
  });
}

async function initAttendance() {
  updateConfigNotice();
  const session = guardSession();
  if (!session?.guard?.id || !session?.pin) {
    window.location.replace(withDemo("login.html"));
    return;
  }

  const { guard } = session;
  $("#welcomeName").textContent = `Halo, ${guard.name}`;
  $("#guardShift").innerHTML = `<i data-lucide="briefcase-business"></i> ${escapeHtml(guard.bagian || "-")} &bull; Shift ${escapeHtml(guard.shift || "-")}`;
  $("#todayTitle").textContent = formatDate(localDateKey());
  refreshIcons();

  const updateClock = () => {
    const now = new Date();
    $("#liveDate").textContent = new Intl.DateTimeFormat("id-ID", {
      timeZone: APP_TIME_ZONE,
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric"
    }).format(now);
    $("#liveClock").textContent = new Intl.DateTimeFormat("id-ID", {
      timeZone: APP_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).format(now).replaceAll(".", ":");
  };
  updateClock();
  window.setInterval(updateClock, 1000);

  let todayAttendance = null;
  const checkInButton = $("#checkInButton");
  const checkOutButton = $("#checkOutButton");

  function renderAttendance() {
    const meta = statusMeta(todayAttendance);
    const badge = $("#attendanceBadge");
    badge.textContent = meta.label;
    badge.className = `status-badge ${meta.className}`;

    $("#checkInValue").textContent = todayAttendance?.check_in_time
      ? `${formatTime(todayAttendance.check_in_time)} WITA - ${todayAttendance.status}`
      : "Belum tercatat";
    $("#checkOutValue").textContent = todayAttendance?.check_out_time
      ? `${formatTime(todayAttendance.check_out_time)} WITA - ${todayAttendance.work_duration || ""}`
      : "Belum tercatat";
    $("#checkInTimeline").classList.toggle("is-complete", Boolean(todayAttendance?.check_in_time));
    $("#checkOutTimeline").classList.toggle("is-complete", Boolean(todayAttendance?.check_out_time));
    checkInButton.disabled = Boolean(todayAttendance?.check_in_time);
    checkOutButton.disabled = !todayAttendance?.check_in_time || Boolean(todayAttendance?.check_out_time);
  }

  async function loadToday() {
    try {
      todayAttendance = await api.getDailyAttendance(guard.id, session.pin, localDateKey());
      renderAttendance();
    } catch (error) {
      showToast("Data gagal dimuat", errorMessage(error), "error");
      checkInButton.disabled = true;
      checkOutButton.disabled = true;
    }
  }

  $("#guardLogout").addEventListener("click", () => {
    sessionStorage.removeItem(GUARD_SESSION_KEY);
    window.location.assign(withDemo("login.html"));
  });

  const cameraModal = $("#cameraModal");
  const video = $("#cameraVideo");
  const canvas = $("#cameraCanvas");
  const fallbackPreview = $("#cameraFallbackPreview");
  const fileInput = $("#cameraFile");
  const confirmButton = $("#confirmCheckIn");
  let mediaStream = null;
  let currentLocation = null;
  let fallbackFile = null;
  let cameraReady = false;

  function setCaptureStatus(element, state, text) {
    element.className = `capture-status-item ${state === "loading" ? "is-loading" : state === "error" ? "is-error" : ""}`;
    element.querySelector("span").textContent = text;
  }

  function updateCaptureButton() {
    confirmButton.disabled = !(currentLocation && (cameraReady || fallbackFile));
  }

  function stopCamera() {
    mediaStream?.getTracks().forEach((track) => track.stop());
    mediaStream = null;
    video.srcObject = null;
  }

  function resetCapture() {
    stopCamera();
    currentLocation = null;
    fallbackFile = null;
    cameraReady = false;
    fileInput.value = "";
    video.classList.remove("hidden");
    fallbackPreview.classList.add("hidden");
    fallbackPreview.removeAttribute("src");
    $("#cameraLoading").classList.remove("hidden");
    $(".camera-fallback-button").classList.add("hidden");
    setCaptureStatus($("#gpsStatus"), "loading", "Mencari lokasi GPS...");
    setCaptureStatus($("#cameraStatus"), "loading", "Meminta izin kamera...");
    updateCaptureButton();
  }

  function requestLocation() {
    if (!navigator.geolocation) {
      setCaptureStatus($("#gpsStatus"), "error", "GPS tidak didukung");
      showToast("GPS tidak tersedia", "Gunakan perangkat atau browser yang mendukung lokasi.", "error");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        currentLocation = {
          latitude: Number(position.coords.latitude.toFixed(8)),
          longitude: Number(position.coords.longitude.toFixed(8))
        };
        setCaptureStatus($("#gpsStatus"), "ready", `GPS akurat +/- ${Math.round(position.coords.accuracy)} m`);
        updateCaptureButton();
      },
      (error) => {
        const messages = {
          1: "Izin GPS ditolak",
          2: "Lokasi tidak tersedia",
          3: "Pencarian GPS habis waktu"
        };
        setCaptureStatus($("#gpsStatus"), "error", messages[error.code] || "GPS gagal");
        showToast("Lokasi belum didapat", "Izinkan akses lokasi lalu coba lagi.", "error");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      $("#cameraLoading").classList.add("hidden");
      video.classList.add("hidden");
      $(".camera-fallback-button").classList.remove("hidden");
      setCaptureStatus($("#cameraStatus"), "error", "Gunakan tombol pilih kamera");
      return;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false
      });
      video.srcObject = mediaStream;
      await video.play();
      cameraReady = true;
      $("#cameraLoading").classList.add("hidden");
      setCaptureStatus($("#cameraStatus"), "ready", "Kamera siap");
      updateCaptureButton();
    } catch {
      $("#cameraLoading").classList.add("hidden");
      video.classList.add("hidden");
      $(".camera-fallback-button").classList.remove("hidden");
      setCaptureStatus($("#cameraStatus"), "error", "Izin kamera ditolak");
      showToast("Kamera belum aktif", "Izinkan kamera atau gunakan tombol pilih dari kamera.", "error");
    }
  }

  async function captureFile() {
    if (fallbackFile) return fallbackFile;
    if (!cameraReady || !video.videoWidth) throw new Error("Kamera belum siap.");

    const maxWidth = 960;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) throw new Error("Selfie gagal diproses.");
    return new File([blob], `selfie-${Date.now()}.jpg`, { type: "image/jpeg" });
  }

  checkInButton.addEventListener("click", () => {
    resetCapture();
    openModal(cameraModal);
    requestLocation();
    startCamera();
  });

  $$("[data-close-camera]").forEach((element) => {
    element.addEventListener("click", () => {
      stopCamera();
      closeModal(cameraModal);
    });
  });

  fileInput.addEventListener("change", () => {
    const [file] = fileInput.files;
    if (!file) return;
    fallbackFile = file;
    cameraReady = false;
    stopCamera();
    fallbackPreview.src = URL.createObjectURL(file);
    fallbackPreview.classList.remove("hidden");
    video.classList.add("hidden");
    setCaptureStatus($("#cameraStatus"), "ready", "Foto kamera siap");
    updateCaptureButton();
  });

  confirmButton.addEventListener("click", async () => {
    setLoading(confirmButton, true, "Mengirim absensi...");
    try {
      const file = await captureFile();
      const date = localDateKey();
      const selfieUrl = await api.uploadSelfie(file, guard.id, date);
      todayAttendance = await api.checkIn({
        guardId: guard.id,
        pin: session.pin,
        date,
        checkInTime: new Date().toISOString(),
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        selfieUrl
      });
      stopCamera();
      closeModal(cameraModal);
      renderAttendance();
      showToast("Absen masuk berhasil", `Status Anda: ${todayAttendance.status}.`);
    } catch (error) {
      showToast("Absen masuk gagal", errorMessage(error), "error");
      setLoading(confirmButton, false);
      updateCaptureButton();
    }
  });

  checkOutButton.addEventListener("click", async () => {
    if (!window.confirm("Konfirmasi absen pulang sekarang?")) return;
    setLoading(checkOutButton, true, "Menyimpan...");
    try {
      todayAttendance = await api.checkOut({
        guardId: guard.id,
        pin: session.pin,
        date: localDateKey(),
        checkOutTime: new Date().toISOString()
      });
      setLoading(checkOutButton, false);
      renderAttendance();
      showToast("Absen pulang berhasil", `Durasi kerja: ${todayAttendance.work_duration}.`);
    } catch (error) {
      showToast("Absen pulang gagal", errorMessage(error), "error");
      renderAttendance();
    }
  });

  async function loadEmployeeRequests() {
    const list = $("#employeeRequestList");
    const empty = $("#employeeRequestEmpty");
    try {
      const requests = await api.listEmployeeRequests(guard.id, session.pin);
      empty.classList.toggle("hidden", requests.length > 0);
      list.innerHTML = requests.map((request) => {
        const statusLabels = {
          pending: ["Menunggu", "status-late"],
          disetujui: ["Disetujui", "status-present"],
          ditolak: ["Ditolak", "status-inactive"]
        };
        const [statusLabel, statusClass] = statusLabels[request.status] || [request.status, "status-neutral"];
        const typeLabel = request.jenis.charAt(0).toUpperCase() + request.jenis.slice(1);
        const icon = request.jenis === "sakit"
          ? "heart-pulse"
          : request.jenis === "cuti"
            ? "calendar-range"
            : "file-clock";
        return `
          <article class="request-list-item">
            <div class="request-list-icon"><i data-lucide="${icon}"></i></div>
            <div class="request-list-copy">
              <div><strong>${escapeHtml(typeLabel)}</strong><span class="status-badge ${statusClass}">${escapeHtml(statusLabel)}</span></div>
              <p>${escapeHtml(formatDate(request.tanggal_mulai))}${request.tanggal_selesai !== request.tanggal_mulai ? ` s.d. ${escapeHtml(formatDate(request.tanggal_selesai))}` : ""}</p>
              <span>${escapeHtml(request.alasan)}</span>
              ${request.catatan_admin ? `<small>Catatan admin: ${escapeHtml(request.catatan_admin)}</small>` : ""}
            </div>
          </article>
        `;
      }).join("");
      refreshIcons();
    } catch (error) {
      showToast("Riwayat gagal dimuat", errorMessage(error), "error");
    }
  }

  const today = localDateKey();
  $("#requestStartDate").value = today;
  $("#requestEndDate").value = today;
  $("#requestStartDate").addEventListener("change", () => {
    if ($("#requestEndDate").value < $("#requestStartDate").value) {
      $("#requestEndDate").value = $("#requestStartDate").value;
    }
  });
  $("#employeeRequestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type='submit']");
    const payload = {
      jenis: $("#requestType").value,
      tanggal_mulai: $("#requestStartDate").value,
      tanggal_selesai: $("#requestEndDate").value,
      alasan: $("#requestReason").value.trim()
    };
    if (payload.tanggal_selesai < payload.tanggal_mulai) {
      return showToast("Tanggal tidak valid", "Tanggal selesai tidak boleh sebelum tanggal mulai.", "error");
    }
    setLoading(button, true, "Mengirim...");
    try {
      await api.submitEmployeeRequest(guard.id, session.pin, payload);
      form.reset();
      $("#requestStartDate").value = today;
      $("#requestEndDate").value = today;
      await loadEmployeeRequests();
      showToast("Pengajuan terkirim", "Admin akan memeriksa pengajuan Anda.");
    } catch (error) {
      showToast("Pengajuan gagal", errorMessage(error), "error");
    } finally {
      setLoading(button, false);
    }
  });
  $("#refreshEmployeeRequests").addEventListener("click", loadEmployeeRequests);

  await Promise.all([loadToday(), loadEmployeeRequests()]);
}

async function initAdmin() {
  updateConfigNotice();
  setupPasswordToggles();

  const loginView = $("#adminLoginView");
  const dashboard = $("#adminDashboard");
  const loginForm = $("#adminLoginForm");
  const state = {
    guards: [],
    attendance: [],
    filteredRows: [],
    reportMode: "daily"
  };

  $("#filterDate").value = localDateKey();
  $("#filterMonth").value = localMonthKey();
  $("#adminToday").textContent = formatDate(new Date(), { weekday: "long" });

  async function showDashboard(session) {
    loginView.classList.add("hidden");
    dashboard.classList.remove("hidden");
    $("#adminIdentity").textContent = session?.user?.email || "Admin";
    await loadGuards();
    await loadReport();
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    setLoading(button, true, "Memeriksa akun...");
    try {
      const session = await api.adminLogin($("#adminEmail").value.trim(), $("#adminPassword").value);
      await showDashboard(session);
      showToast("Login berhasil", "Dashboard admin siap digunakan.");
    } catch (error) {
      showToast("Login admin gagal", errorMessage(error), "error");
      setLoading(button, false);
    }
  });

  $("#adminLogout").addEventListener("click", async () => {
    try {
      await api.adminLogout();
    } finally {
      window.location.reload();
    }
  });

  $("#sidebarToggle").addEventListener("click", () => dashboard.classList.toggle("sidebar-open"));

  $$("[data-admin-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const view = button.dataset.adminView;
      $$("[data-admin-view]").forEach((item) => item.classList.toggle("active", item === button));
      $("#attendanceAdminView").classList.toggle("hidden", view !== "attendance");
      $("#guardsAdminView").classList.toggle("hidden", view !== "guards");
      $("#adminPageTitle").textContent = view === "attendance" ? "Rekap Absensi" : "Data Satpam";
      dashboard.classList.remove("sidebar-open");
    });
  });

  async function loadGuards() {
    state.guards = await api.listGuards();
    renderGuards();
  }

  function renderGuards() {
    const tbody = $("#guardsTableBody");
    $("#guardsEmpty").classList.toggle("hidden", state.guards.length > 0);
    tbody.innerHTML = state.guards.map((guard) => `
      <tr>
        <td><span class="cell-primary">${escapeHtml(guard.name)}</span><span class="cell-secondary">Dibuat ${escapeHtml(formatDate(guard.created_at, { month: "short" }))}</span></td>
        <td>${escapeHtml(guard.shift || "-")}</td>
        <td>${escapeHtml(guard.phone || "-")}</td>
        <td><span class="status-badge ${guard.is_active ? "status-present" : "status-inactive"}">${guard.is_active ? "Aktif" : "Nonaktif"}</span></td>
        <td class="align-right">
          <div class="cell-action-group">
            <button class="icon-button table-action" type="button" data-edit-guard="${escapeHtml(guard.id)}" aria-label="Edit ${escapeHtml(guard.name)}" title="Edit"><i data-lucide="pencil"></i></button>
            <button class="icon-button table-action" type="button" data-toggle-guard="${escapeHtml(guard.id)}" aria-label="${guard.is_active ? "Nonaktifkan" : "Aktifkan"} ${escapeHtml(guard.name)}" title="${guard.is_active ? "Nonaktifkan" : "Aktifkan"}"><i data-lucide="${guard.is_active ? "user-x" : "user-check"}"></i></button>
          </div>
        </td>
      </tr>
    `).join("");
    refreshIcons();
  }

  const guardModal = $("#guardModal");
  const guardForm = $("#guardForm");

  function openGuardForm(guard = null) {
    guardForm.reset();
    $("#guardEditId").value = guard?.id || "";
    $("#guardModalTitle").textContent = guard ? "Edit Satpam" : "Tambah Satpam";
    $("#guardFormName").value = guard?.name || "";
    $("#guardFormShift").value = guard?.shift || "";
    $("#guardFormPhone").value = guard?.phone || "";
    $("#guardFormActive").checked = guard ? guard.is_active : true;
    $("#guardFormPin").required = !guard;
    $("#pinEditHint").textContent = guard ? "(kosongkan jika tidak diubah)" : "";
    openModal(guardModal);
  }

  $("#addGuardButton").addEventListener("click", () => openGuardForm());
  $$("[data-close-guard-modal]").forEach((element) => element.addEventListener("click", () => closeModal(guardModal)));

  $("#guardsTableBody").addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit-guard]");
    const toggleButton = event.target.closest("[data-toggle-guard]");
    if (editButton) {
      openGuardForm(state.guards.find((guard) => guard.id === editButton.dataset.editGuard));
    }
    if (toggleButton) {
      const guard = state.guards.find((item) => item.id === toggleButton.dataset.toggleGuard);
      if (!guard) return;
      const action = guard.is_active ? "menonaktifkan" : "mengaktifkan";
      if (!window.confirm(`Yakin ingin ${action} ${guard.name}?`)) return;
      try {
        await api.updateGuard(guard.id, { is_active: !guard.is_active });
        await loadGuards();
        await loadReport();
        showToast("Data diperbarui", `${guard.name} berhasil ${guard.is_active ? "dinonaktifkan" : "diaktifkan"}.`);
      } catch (error) {
        showToast("Perubahan gagal", errorMessage(error), "error");
      }
    }
  });

  guardForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = event.currentTarget.querySelector("button[type='submit']");
    const id = $("#guardEditId").value;
    const pin = $("#guardFormPin").value.trim();
    const payload = {
      name: $("#guardFormName").value.trim(),
      shift: $("#guardFormShift").value,
      phone: $("#guardFormPhone").value.trim(),
      is_active: $("#guardFormActive").checked
    };
    if (pin) payload.pin = pin;
    setLoading(submitButton, true, "Menyimpan...");
    try {
      if (id) await api.updateGuard(id, payload);
      else await api.createGuard(payload);
      setLoading(submitButton, false);
      closeModal(guardModal);
      await loadGuards();
      await loadReport();
      showToast("Data satpam tersimpan", `${payload.name} berhasil ${id ? "diperbarui" : "ditambahkan"}.`);
    } catch (error) {
      showToast("Data gagal disimpan", errorMessage(error), "error");
      setLoading(submitButton, false);
    }
  });

  function reportRange() {
    if (state.reportMode === "daily") {
      const date = $("#filterDate").value || localDateKey();
      return { start: date, end: date };
    }
    const month = $("#filterMonth").value || localMonthKey();
    const [year, monthNumber] = month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}` };
  }

  async function loadReport() {
    const refreshButton = $("#refreshAttendance");
    refreshButton.disabled = true;
    refreshButton.querySelector("svg")?.classList.add("is-spinning");
    try {
      const { start, end } = reportRange();
      state.attendance = await api.listAttendance(start, end);
      renderReport();
    } catch (error) {
      showToast("Rekap gagal dimuat", errorMessage(error), "error");
    } finally {
      refreshButton.disabled = false;
      refreshButton.querySelector("svg")?.classList.remove("is-spinning");
    }
  }

  function filterMatches(row, displayStatus) {
    const nameQuery = $("#filterName").value.trim().toLowerCase();
    const shift = $("#filterShift").value;
    const status = $("#filterStatus").value;
    return (!nameQuery || row.guard_name.toLowerCase().includes(nameQuery))
      && (!shift || row.shift === shift)
      && (!status || displayStatus === status);
  }

  function renderReport() {
    if (state.reportMode === "daily") renderDailyReport();
    else renderMonthlyReport();
    refreshIcons();
  }

  function renderStats() {
    const activeGuards = state.guards.filter((guard) => guard.is_active);
    const periodRecords = state.attendance;
    const checkedGuardIds = new Set(periodRecords.map((record) => record.guard_id));
    $("#statTotalGuards").textContent = activeGuards.length;
    $("#statPresent").textContent = periodRecords.filter((record) => record.status === "Hadir").length;
    $("#statLate").textContent = periodRecords.filter((record) => record.status === "Terlambat").length;
    $("#statAbsent").textContent = activeGuards.filter((guard) => !checkedGuardIds.has(guard.id)).length;
  }

  function renderDailyReport() {
    const date = $("#filterDate").value || localDateKey();
    const recordsByGuard = new Map(state.attendance.map((record) => [record.guard_id, record]));
    const rows = state.guards.map((guard) => {
      const record = recordsByGuard.get(guard.id) || null;
      return {
        ...record,
        id: record?.id || `empty-${guard.id}`,
        guard_id: guard.id,
        guard_name: guard.name,
        date,
        shift: guard.shift,
        is_active: guard.is_active,
        display_status: statusMeta(record).label
      };
    }).filter((row) => filterMatches(row, row.display_status));

    state.filteredRows = rows;
    $("#reportTitle").textContent = "Rekap Harian";
    $("#reportSubtitle").textContent = `${formatDate(date)} • ${rows.length} data ditampilkan`;
    $("#attendanceTableHead").innerHTML = `
      <tr><th>Satpam</th><th>Shift</th><th>Masuk</th><th>Pulang</th><th>Durasi</th><th>Status</th><th>Lokasi</th><th>Selfie</th></tr>
    `;
    $("#attendanceTableBody").innerHTML = rows.map((row) => {
      const meta = statusMeta(row.check_in_time ? row : null);
      return `
        <tr>
          <td><span class="cell-primary">${escapeHtml(row.guard_name)}</span><span class="cell-secondary">${row.is_active ? "Akun aktif" : "Akun nonaktif"}</span></td>
          <td>${escapeHtml(row.shift || "-")}</td>
          <td>${row.check_in_time ? `${escapeHtml(formatTime(row.check_in_time))} WITA` : "-"}</td>
          <td>${row.check_out_time ? `${escapeHtml(formatTime(row.check_out_time))} WITA` : "-"}</td>
          <td>${escapeHtml(row.work_duration || "-")}</td>
          <td><span class="status-badge ${meta.className}">${meta.label}</span>${row.check_out_time ? `<span class="cell-secondary">${escapeHtml(row.status)}</span>` : ""}</td>
          <td>${row.latitude != null && row.longitude != null ? `<a class="map-link" href="https://www.google.com/maps?q=${encodeURIComponent(row.latitude)},${encodeURIComponent(row.longitude)}" target="_blank" rel="noopener"><i data-lucide="map-pin"></i>Lihat peta</a>` : "-"}</td>
          <td>${row.selfie_url ? `<button class="photo-thumb" type="button" data-photo-id="${escapeHtml(row.id)}" aria-label="Lihat selfie ${escapeHtml(row.guard_name)}"><img src="${escapeHtml(row.selfie_url)}" alt=""></button>` : `<span class="photo-thumb photo-empty"><i data-lucide="image-off"></i></span>`}</td>
        </tr>
      `;
    }).join("");
    toggleAttendanceEmpty(rows.length === 0);
    renderStats();
  }

  function durationMinutes(record) {
    if (!record.check_in_time || !record.check_out_time) return 0;
    return Math.max(0, Math.floor((new Date(record.check_out_time) - new Date(record.check_in_time)) / 60000));
  }

  function formatMinutes(minutes) {
    return `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
  }

  function renderMonthlyReport() {
    const guardMap = new Map(state.guards.map((guard) => [guard.id, guard]));
    const detailed = state.attendance.map((record) => {
      const guard = guardMap.get(record.guard_id) || {};
      return {
        ...record,
        shift: guard.shift || "-",
        display_status: statusMeta(record).label
      };
    }).filter((row) => filterMatches(row, row.display_status));

    const grouped = new Map();
    detailed.forEach((record) => {
      const current = grouped.get(record.guard_id) || {
        guard_id: record.guard_id,
        guard_name: record.guard_name,
        shift: record.shift,
        present: 0,
        late: 0,
        completed: 0,
        minutes: 0,
        records: 0
      };
      current.records += 1;
      current.present += record.status === "Hadir" ? 1 : 0;
      current.late += record.status === "Terlambat" ? 1 : 0;
      current.completed += record.check_out_time ? 1 : 0;
      current.minutes += durationMinutes(record);
      grouped.set(record.guard_id, current);
    });

    const rows = [...grouped.values()].sort((a, b) => a.guard_name.localeCompare(b.guard_name));
    state.filteredRows = rows;
    const month = $("#filterMonth").value || localMonthKey();
    const monthLabel = new Intl.DateTimeFormat("id-ID", {
      timeZone: APP_TIME_ZONE,
      month: "long",
      year: "numeric"
    }).format(new Date(`${month}-01T12:00:00+08:00`));
    $("#reportTitle").textContent = "Rekap Bulanan";
    $("#reportSubtitle").textContent = `${monthLabel} • ${rows.length} satpam`;
    $("#attendanceTableHead").innerHTML = `
      <tr><th>Satpam</th><th>Shift</th><th>Total Masuk</th><th>Hadir</th><th>Terlambat</th><th>Sudah Pulang</th><th>Total Durasi</th></tr>
    `;
    $("#attendanceTableBody").innerHTML = rows.map((row) => `
      <tr>
        <td><span class="cell-primary">${escapeHtml(row.guard_name)}</span></td>
        <td>${escapeHtml(row.shift)}</td>
        <td>${row.records} hari</td>
        <td><span class="status-badge status-present">${row.present}</span></td>
        <td><span class="status-badge status-late">${row.late}</span></td>
        <td><span class="status-badge status-home">${row.completed}</span></td>
        <td>${escapeHtml(formatMinutes(row.minutes))}</td>
      </tr>
    `).join("");
    toggleAttendanceEmpty(rows.length === 0);
    renderStats();
  }

  function toggleAttendanceEmpty(isEmpty) {
    $("#attendanceTable").classList.toggle("hidden", isEmpty);
    $("#attendanceEmpty").classList.toggle("hidden", !isEmpty);
  }

  $$("[data-report-mode]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.reportMode = button.dataset.reportMode;
      $$("[data-report-mode]").forEach((item) => item.classList.toggle("active", item === button));
      $("#dailyDateField").classList.toggle("hidden", state.reportMode !== "daily");
      $("#monthDateField").classList.toggle("hidden", state.reportMode !== "monthly");
      await loadReport();
    });
  });

  ["filterName", "filterShift", "filterStatus"].forEach((id) => {
    $(`#${id}`).addEventListener(id === "filterName" ? "input" : "change", renderReport);
  });
  $("#filterDate").addEventListener("change", loadReport);
  $("#filterMonth").addEventListener("change", loadReport);
  $("#refreshAttendance").addEventListener("click", loadReport);
  $("#resetFilters").addEventListener("click", async () => {
    $("#filterDate").value = localDateKey();
    $("#filterMonth").value = localMonthKey();
    $("#filterName").value = "";
    $("#filterShift").value = "";
    $("#filterStatus").value = "";
    await loadReport();
  });

  const photoModal = $("#photoModal");
  $("#attendanceTableBody").addEventListener("click", (event) => {
    const button = event.target.closest("[data-photo-id]");
    if (!button) return;
    const record = state.attendance.find((item) => item.id === button.dataset.photoId);
    if (!record?.selfie_url) return;
    $("#photoModalTitle").textContent = `Selfie ${record.guard_name}`;
    $("#photoModalImage").src = record.selfie_url;
    openModal(photoModal);
  });
  $$("[data-close-photo-modal]").forEach((element) => element.addEventListener("click", () => closeModal(photoModal)));

  function exportRows() {
    if (state.reportMode === "daily") {
      return state.filteredRows.map((row) => ({
        Tanggal: row.date,
        Nama: row.guard_name,
        Shift: row.shift || "-",
        "Jam Masuk": row.check_in_time ? `${formatTime(row.check_in_time)} WITA` : "-",
        "Jam Pulang": row.check_out_time ? `${formatTime(row.check_out_time)} WITA` : "-",
        "Durasi Kerja": row.work_duration || "-",
        Status: row.display_status,
        "Status Kehadiran": row.status || "-",
        Latitude: row.latitude ?? "",
        Longitude: row.longitude ?? "",
        "Link Google Maps": row.latitude != null ? `https://www.google.com/maps?q=${row.latitude},${row.longitude}` : "",
        "URL Selfie": row.selfie_url || ""
      }));
    }
    return state.filteredRows.map((row) => ({
      Nama: row.guard_name,
      Shift: row.shift,
      "Total Masuk": row.records,
      Hadir: row.present,
      Terlambat: row.late,
      "Sudah Pulang": row.completed,
      "Total Durasi": formatMinutes(row.minutes)
    }));
  }

  $("#exportCsv").addEventListener("click", () => {
    const rows = exportRows();
    if (!rows.length) return showToast("Tidak ada data", "Tidak ada data yang dapat diekspor.", "error");
    const headers = Object.keys(rows[0]);
    const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [headers.map(csvCell).join(","), ...rows.map((row) => headers.map((key) => csvCell(row[key])).join(","))].join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    downloadBlob(blob, `rekap-absensi-${state.reportMode}-${localDateKey()}.csv`);
    showToast("CSV berhasil dibuat", `${rows.length} baris data diekspor.`);
  });

  $("#exportExcel").addEventListener("click", () => {
    const rows = exportRows();
    if (!rows.length) return showToast("Tidak ada data", "Tidak ada data yang dapat diekspor.", "error");
    if (!window.XLSX) return showToast("Excel belum siap", "Pustaka Excel gagal dimuat. Coba muat ulang halaman.", "error");
    const worksheet = window.XLSX.utils.json_to_sheet(rows);
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, "Rekap Absensi");
    window.XLSX.writeFile(workbook, `rekap-absensi-${state.reportMode}-${localDateKey()}.xlsx`);
    showToast("Excel berhasil dibuat", `${rows.length} baris data diekspor.`);
  });

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  try {
    const session = await api.adminSession();
    if (session) await showDashboard(session);
  } catch (error) {
    if (isConfigured || isDemoMode) showToast("Sesi admin gagal diperiksa", errorMessage(error), "error");
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  refreshIcons();
  preserveDemoNavigation();
  if (page === "home") initHome();
  if (page === "guard-login") initGuardLogin();
  if (page === "attendance") await initAttendance();
  // Halaman admin memakai admin.js agar logika multi-admin terpisah dari portal pegawai.
});
