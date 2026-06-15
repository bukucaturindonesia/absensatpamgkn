import { api, isConfigured, isDemoMode } from "./supabase.js";

const ADMIN_SESSION_KEY = "gkn_admin_session";
const APP_TIME_ZONE = "Asia/Makassar";
const ROLE_LABELS = {
  super_admin: "Super Admin",
  admin_umum: "Admin Umum",
  admin_bagian: "Admin Bagian"
};

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

const state = {
  token: "",
  admin: null,
  employees: [],
  attendance: [],
  requests: [],
  admins: [],
  reportRows: []
};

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

function formatDate(value, options = {}) {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00+08:00`)
    : new Date(value);
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...options
  }).format(date);
}

function formatTime(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(value)).replace(".", ":");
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
  const icon = type === "error" ? "circle-x" : type === "success" ? "circle-check" : "info";
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = `<i data-lucide="${icon}"></i><div><strong>${escapeHtml(title)}</strong>${message ? `<span>${escapeHtml(message)}</span>` : ""}</div>`;
  region.appendChild(toast);
  refreshIcons();
  window.setTimeout(() => toast.remove(), 4500);
}

function errorMessage(error) {
  const message = error?.message || "Terjadi kesalahan. Silakan coba lagi.";
  const known = {
    "Failed to fetch": "Tidak dapat terhubung ke Supabase. Periksa internet dan konfigurasi.",
    "new row violates row-level security policy": "Akses ditolak oleh kebijakan Supabase.",
    "Invalid login credentials": "Username atau password/PIN tidak sesuai."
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

function setupPasswordToggles() {
  $$(".password-toggle").forEach((button) => {
    button.addEventListener("click", () => {
      const input = button.parentElement.querySelector("input");
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.innerHTML = `<i data-lucide="${reveal ? "eye-off" : "eye"}"></i>`;
      button.setAttribute("aria-label", reveal ? "Sembunyikan password" : "Tampilkan password");
      refreshIcons();
    });
  });
}

function withDemo(path) {
  return `${path}${isDemoMode ? "?demo=1" : ""}`;
}

function readStoredSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(ADMIN_SESSION_KEY));
    if (!session?.token || (session.expires_at && new Date(session.expires_at) <= new Date())) return null;
    return session;
  } catch {
    return null;
  }
}

function saveSession(loginResult) {
  const session = {
    token: loginResult.session_token,
    admin: loginResult.admin,
    expires_at: loginResult.expires_at
  };
  sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
  return session;
}

function roleAllows(element) {
  const roles = element.dataset.roles;
  return !roles || roles.split(",").includes(state.admin.role);
}

function applyRoleVisibility() {
  $$("[data-roles]").forEach((element) => {
    element.classList.toggle("hidden", !roleAllows(element));
  });

  if (state.admin.role === "admin_bagian") {
    ["employeeSectionFilter", "attendanceSectionFilter", "reportSectionFilter", "exportSectionFilter"].forEach((id) => {
      const select = $(`#${id}`);
      if (!select) return;
      select.value = state.admin.bagian;
      select.disabled = true;
    });
  }
}

function roleScopeText() {
  if (state.admin.role === "admin_bagian") return `Hanya bagian ${state.admin.bagian}`;
  return "Semua bagian";
}

function showAccessDenied() {
  $("#accessDenied").classList.remove("hidden");
  window.setTimeout(() => $("#accessDenied").classList.add("hidden"), 4000);
}

function statusBadge(status) {
  const map = {
    pending: ["Menunggu", "status-late"],
    disetujui: ["Disetujui", "status-present"],
    ditolak: ["Ditolak", "status-inactive"],
    aktif: ["Aktif", "status-present"],
    nonaktif: ["Nonaktif", "status-inactive"]
  };
  const [label, className] = map[status] || [status || "-", "status-neutral"];
  return `<span class="status-badge ${className}">${escapeHtml(label)}</span>`;
}

function attendanceStatus(record) {
  if (!record?.check_in_time) return ["Belum Absen", "status-neutral"];
  if (record.check_out_time) return ["Pulang", "status-home"];
  if (record.status === "Terlambat") return ["Terlambat", "status-late"];
  return ["Hadir", "status-present"];
}

async function loadDashboardData() {
  const today = localDateKey();
  const [employees, attendance, requests] = await Promise.all([
    api.listEmployees(state.token),
    api.listAttendance(state.token, today, today),
    api.listRequests(state.token)
  ]);
  state.employees = employees;
  state.attendance = attendance;
  state.requests = requests;
  renderDashboard();
  renderEmployees();
  renderAttendance();
}

function renderDashboard() {
  const activeEmployees = state.employees.filter((item) => item.is_active);
  const pending = state.requests.filter((item) => item.status === "pending");
  $("#statEmployees").textContent = activeEmployees.length;
  $("#statPresent").textContent = state.attendance.length;
  $("#statPending").textContent = pending.length;
  $("#statScope").textContent = state.admin.role === "admin_bagian" ? state.admin.bagian : "Semua";

  const rows = state.attendance.slice(0, 8);
  $("#dashboardEmpty").classList.toggle("hidden", rows.length > 0);
  $("#dashboardAttendanceBody").innerHTML = rows.map((row) => {
    const [label, className] = attendanceStatus(row);
    return `
      <tr>
        <td><span class="cell-primary">${escapeHtml(row.guard_name)}</span></td>
        <td>${escapeHtml(row.bagian)}</td>
        <td>${row.check_in_time ? `${formatTime(row.check_in_time)} WITA` : "-"}</td>
        <td>${row.check_out_time ? `${formatTime(row.check_out_time)} WITA` : "-"}</td>
        <td><span class="status-badge ${className}">${label}</span></td>
      </tr>
    `;
  }).join("");
  refreshIcons();
}

function renderEmployees() {
  const query = ($("#employeeSearch")?.value || "").trim().toLowerCase();
  const bagian = $("#employeeSectionFilter")?.value || "";
  const status = $("#employeeStatusFilter")?.value || "";
  const rows = state.employees.filter((item) =>
    (!query || item.name.toLowerCase().includes(query)) &&
    (!bagian || item.bagian === bagian) &&
    (!status || (status === "aktif" ? item.is_active : !item.is_active))
  );

  $("#employeesEmpty").classList.toggle("hidden", rows.length > 0);
  $("#employeesTableBody").innerHTML = rows.map((employee) => `
    <tr>
      <td><span class="cell-primary">${escapeHtml(employee.name)}</span><span class="cell-secondary">Dibuat ${escapeHtml(formatDate(employee.created_at))}</span></td>
      <td>${escapeHtml(employee.bagian)}</td>
      <td>${escapeHtml(employee.shift || "-")}</td>
      <td>${escapeHtml(employee.phone || "-")}</td>
      <td>${statusBadge(employee.is_active ? "aktif" : "nonaktif")}</td>
      <td class="align-right">
        ${state.admin.role === "super_admin" ? `
          <div class="cell-action-group">
            <button class="icon-button table-action" type="button" data-edit-employee="${escapeHtml(employee.id)}" aria-label="Edit pegawai" title="Edit"><i data-lucide="pencil"></i></button>
            <button class="icon-button table-action" type="button" data-toggle-employee="${escapeHtml(employee.id)}" aria-label="Ubah status pegawai" title="${employee.is_active ? "Nonaktifkan" : "Aktifkan"}"><i data-lucide="${employee.is_active ? "user-x" : "user-check"}"></i></button>
          </div>
        ` : `<span class="cell-secondary">Lihat saja</span>`}
      </td>
    </tr>
  `).join("");
  refreshIcons();
}

function renderAttendance() {
  const query = ($("#attendanceSearch")?.value || "").trim().toLowerCase();
  const bagian = $("#attendanceSectionFilter")?.value || "";
  const records = state.attendance.filter((item) =>
    (!query || item.guard_name.toLowerCase().includes(query)) &&
    (!bagian || item.bagian === bagian)
  );

  $("#attendanceSubtitle").textContent = `${formatDate($("#attendanceDate").value)} - ${records.length} data`;
  $("#attendanceEmpty").classList.toggle("hidden", records.length > 0);
  $("#attendanceTableBody").innerHTML = records.map((row) => {
    const [label, className] = attendanceStatus(row);
    return `
      <tr>
        <td><span class="cell-primary">${escapeHtml(row.guard_name)}</span><span class="cell-secondary">${escapeHtml(row.shift || "-")}</span></td>
        <td>${escapeHtml(row.bagian)}</td>
        <td>${row.check_in_time ? `${formatTime(row.check_in_time)} WITA` : "-"}</td>
        <td>${row.check_out_time ? `${formatTime(row.check_out_time)} WITA` : "-"}</td>
        <td>${escapeHtml(row.work_duration || "-")}</td>
        <td><span class="status-badge ${className}">${label}</span></td>
        <td>${row.latitude != null && row.longitude != null ? `<a class="map-link" href="https://www.google.com/maps?q=${encodeURIComponent(row.latitude)},${encodeURIComponent(row.longitude)}" target="_blank" rel="noopener"><i data-lucide="map-pin"></i>Lihat peta</a>` : "-"}</td>
        <td>${row.selfie_url ? `<button class="photo-thumb" type="button" data-photo-id="${escapeHtml(row.id)}" aria-label="Lihat selfie"><img src="${escapeHtml(row.selfie_url)}" alt=""></button>` : `<span class="photo-thumb photo-empty"><i data-lucide="image-off"></i></span>`}</td>
      </tr>
    `;
  }).join("");
  refreshIcons();
}

async function loadAttendance() {
  const date = $("#attendanceDate").value || localDateKey();
  state.attendance = await api.listAttendance(state.token, date, date);
  renderAttendance();
}

async function loadRequestView(jenis) {
  state.requests = await api.listRequests(state.token, jenis);
  const title = jenis.charAt(0).toUpperCase() + jenis.slice(1);
  const container = $(`.request-view[data-request-type="${jenis}"] .request-view-content`);
  container.innerHTML = `
    <section class="data-section">
      <div class="table-meta">
        <div><h2>Pengajuan ${title}</h2><p>${state.requests.length} pengajuan sesuai cakupan akses.</p></div>
        <button class="icon-button" type="button" data-refresh-request="${jenis}" aria-label="Muat ulang" title="Muat ulang"><i data-lucide="refresh-cw"></i></button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Pegawai</th><th>Bagian</th><th>Periode</th><th>Alasan</th><th>Status</th><th class="align-right">Keputusan</th></tr></thead>
          <tbody>
            ${state.requests.map((request) => `
              <tr>
                <td><span class="cell-primary">${escapeHtml(request.guard_name)}</span><span class="cell-secondary">Diajukan ${escapeHtml(formatDate(request.created_at))}</span></td>
                <td>${escapeHtml(request.bagian)}</td>
                <td>${escapeHtml(formatDate(request.tanggal_mulai))}${request.tanggal_selesai !== request.tanggal_mulai ? `<br><span class="cell-secondary">s.d. ${escapeHtml(formatDate(request.tanggal_selesai))}</span>` : ""}</td>
                <td><span class="reason-cell">${escapeHtml(request.alasan)}</span>${request.catatan_admin ? `<span class="cell-secondary">Catatan: ${escapeHtml(request.catatan_admin)}</span>` : ""}</td>
                <td>${statusBadge(request.status)}</td>
                <td class="align-right">
                  ${request.status === "pending" ? `
                    <div class="decision-actions">
                      <button class="button button-small button-approve" type="button" data-decide-request="${escapeHtml(request.id)}" data-request-status="disetujui" data-request-type="${jenis}">Setujui</button>
                      <button class="button button-small button-reject" type="button" data-decide-request="${escapeHtml(request.id)}" data-request-status="ditolak" data-request-type="${jenis}">Tolak</button>
                    </div>
                  ` : `<span class="cell-secondary">${request.decided_at ? formatDate(request.decided_at) : "-"}</span>`}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
        <div class="empty-state ${state.requests.length ? "hidden" : ""}"><i data-lucide="inbox"></i><strong>Belum ada pengajuan</strong><span>Pengajuan ${title.toLowerCase()} akan muncul di sini.</span></div>
      </div>
    </section>
  `;
  refreshIcons();
}

function durationMinutes(record) {
  if (!record.check_in_time || !record.check_out_time) return 0;
  return Math.max(0, Math.floor((new Date(record.check_out_time) - new Date(record.check_in_time)) / 60000));
}

function formatMinutes(minutes) {
  return `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
}

function reportRange() {
  const month = $("#reportMonth").value || localMonthKey();
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}` };
}

async function loadReport() {
  const { start, end } = reportRange();
  const records = await api.listAttendance(state.token, start, end);
  const bagian = $("#reportSectionFilter").value;
  const query = $("#reportSearch").value.trim().toLowerCase();
  const grouped = new Map();

  records
    .filter((item) =>
      (!bagian || item.bagian === bagian) &&
      (!query || item.guard_name.toLowerCase().includes(query))
    )
    .forEach((record) => {
      const current = grouped.get(record.guard_id) || {
        guard_id: record.guard_id,
        guard_name: record.guard_name,
        bagian: record.bagian,
        records: 0,
        present: 0,
        late: 0,
        completed: 0,
        minutes: 0
      };
      current.records += 1;
      current.present += record.status === "Hadir" ? 1 : 0;
      current.late += record.status === "Terlambat" ? 1 : 0;
      current.completed += record.check_out_time ? 1 : 0;
      current.minutes += durationMinutes(record);
      grouped.set(record.guard_id, current);
    });

  state.reportRows = [...grouped.values()].sort((a, b) => a.guard_name.localeCompare(b.guard_name));
  $("#reportEmpty").classList.toggle("hidden", state.reportRows.length > 0);
  $("#reportTableBody").innerHTML = state.reportRows.map((row) => `
    <tr>
      <td><span class="cell-primary">${escapeHtml(row.guard_name)}</span></td>
      <td>${escapeHtml(row.bagian)}</td>
      <td>${row.records} hari</td>
      <td><span class="status-badge status-present">${row.present}</span></td>
      <td><span class="status-badge status-late">${row.late}</span></td>
      <td><span class="status-badge status-home">${row.completed}</span></td>
      <td>${escapeHtml(formatMinutes(row.minutes))}</td>
    </tr>
  `).join("");
  refreshIcons();
}

async function loadAdmins() {
  if (state.admin.role !== "super_admin") {
    showAccessDenied();
    return;
  }
  state.admins = await api.listAdmins(state.token);
  renderAdmins();
}

function renderAdmins() {
  $("#adminsEmpty").classList.toggle("hidden", state.admins.length > 0);
  $("#adminsTableBody").innerHTML = state.admins.map((admin) => `
    <tr>
      <td><span class="cell-primary">${escapeHtml(admin.nama)}</span><span class="cell-secondary">${escapeHtml(formatDate(admin.created_at))}</span></td>
      <td>${escapeHtml(admin.username)}</td>
      <td><span class="role-pill role-${escapeHtml(admin.role)}">${escapeHtml(ROLE_LABELS[admin.role] || admin.role)}</span></td>
      <td>${escapeHtml(admin.bagian)}</td>
      <td>${statusBadge(admin.status)}</td>
      <td class="align-right">
        <div class="cell-action-group">
          <button class="icon-button table-action" type="button" data-edit-admin="${escapeHtml(admin.id)}" aria-label="Edit admin" title="Edit"><i data-lucide="pencil"></i></button>
          <button class="icon-button table-action" type="button" data-toggle-admin="${escapeHtml(admin.id)}" aria-label="Ubah status admin" title="${admin.status === "aktif" ? "Nonaktifkan" : "Aktifkan"}"><i data-lucide="${admin.status === "aktif" ? "user-x" : "user-check"}"></i></button>
          <button class="icon-button table-action danger-action" type="button" data-delete-admin="${escapeHtml(admin.id)}" aria-label="Hapus admin" title="Hapus"><i data-lucide="trash-2"></i></button>
        </div>
      </td>
    </tr>
  `).join("");
  refreshIcons();
}

async function switchView(button) {
  if (!roleAllows(button)) {
    showAccessDenied();
    return;
  }
  const viewId = button.dataset.adminView;
  $$(".admin-view").forEach((view) => view.classList.toggle("hidden", view.id !== viewId));
  $$("[data-admin-view]").forEach((item) => item.classList.toggle("active", item === button));
  $("#adminPageTitle").textContent = button.dataset.title;
  $("#adminDashboard").classList.remove("sidebar-open");

  try {
    if (viewId === "attendanceView") await loadAttendance();
    if (viewId === "izinView") await loadRequestView("izin");
    if (viewId === "sakitView") await loadRequestView("sakit");
    if (viewId === "cutiView") await loadRequestView("cuti");
    if (viewId === "reportsView") await loadReport();
    if (viewId === "adminsView") await loadAdmins();
  } catch (error) {
    showToast("Data gagal dimuat", errorMessage(error), "error");
  }
}

function openEmployeeForm(employee = null) {
  if (state.admin.role !== "super_admin") return showAccessDenied();
  $("#employeeForm").reset();
  $("#employeeEditId").value = employee?.id || "";
  $("#employeeModalTitle").textContent = employee ? "Edit Pegawai" : "Tambah Pegawai";
  $("#employeeName").value = employee?.name || "";
  $("#employeeBagian").value = employee?.bagian || "";
  $("#employeeShift").value = employee?.shift || "";
  $("#employeePhone").value = employee?.phone || "";
  $("#employeeActive").checked = employee ? employee.is_active : true;
  $("#employeePin").required = !employee;
  $("#employeePinHint").textContent = employee ? "(kosongkan jika tidak diubah)" : "";
  openModal($("#employeeModal"));
}

function syncAdminBagianField() {
  const role = $("#adminRole").value;
  const isBagian = role === "admin_bagian";
  $("#adminBagian").disabled = !isBagian;
  $("#adminBagian").value = isBagian
    ? ($("#adminBagian").value === "Semua" ? "Satpam" : $("#adminBagian").value)
    : "Semua";
}

function openAdminForm(admin = null) {
  if (state.admin.role !== "super_admin") return showAccessDenied();
  $("#adminForm").reset();
  $("#adminEditId").value = admin?.id || "";
  $("#adminModalTitle").textContent = admin ? "Edit Admin" : "Tambah Admin";
  $("#adminName").value = admin?.nama || "";
  $("#adminFormUsername").value = admin?.username || "";
  $("#adminRole").value = admin?.role || "admin_bagian";
  $("#adminBagian").value = admin?.bagian || "Satpam";
  $("#adminStatus").value = admin?.status || "aktif";
  $("#adminFormPassword").required = !admin;
  $("#adminPasswordHint").textContent = admin ? "(kosongkan jika tidak diubah)" : "(minimal 6 karakter)";
  syncAdminBagianField();
  openModal($("#adminModal"));
}

async function exportAttendance(format) {
  const start = $("#exportStartDate").value;
  const end = $("#exportEndDate").value;
  if (!start || !end) return showToast("Periode belum lengkap", "Pilih tanggal mulai dan selesai.", "error");
  if (end < start) return showToast("Periode tidak valid", "Tanggal selesai tidak boleh sebelum tanggal mulai.", "error");

  const bagian = $("#exportSectionFilter").value;
  const records = (await api.listAttendance(state.token, start, end))
    .filter((item) => !bagian || item.bagian === bagian)
    .map((row) => ({
      Tanggal: row.date,
      Nama: row.guard_name,
      Bagian: row.bagian,
      Shift: row.shift || "-",
      "Jam Masuk": row.check_in_time ? `${formatTime(row.check_in_time)} WITA` : "-",
      "Jam Pulang": row.check_out_time ? `${formatTime(row.check_out_time)} WITA` : "-",
      "Durasi Kerja": row.work_duration || "-",
      Status: row.status || "-",
      Latitude: row.latitude ?? "",
      Longitude: row.longitude ?? "",
      "Link Google Maps": row.latitude != null ? `https://www.google.com/maps?q=${row.latitude},${row.longitude}` : "",
      "URL Selfie": row.selfie_url || ""
    }));

  if (!records.length) return showToast("Tidak ada data", "Tidak ada data pada periode tersebut.", "error");
  const filename = `absensi-gkn-${start}-${end}`;

  if (format === "xlsx") {
    if (!window.XLSX) return showToast("Excel belum siap", "Pustaka Excel gagal dimuat.", "error");
    const worksheet = window.XLSX.utils.json_to_sheet(records);
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, "Absensi GKN");
    window.XLSX.writeFile(workbook, `${filename}.xlsx`);
  } else {
    const headers = Object.keys(records[0]);
    const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [headers.map(csvCell).join(","), ...records.map((row) => headers.map((key) => csvCell(row[key])).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${filename}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  showToast("Export berhasil", `${records.length} baris data diunduh.`);
}

async function showDashboard(session) {
  state.token = session.token;
  state.admin = await api.adminGetProfile(state.token);
  session.admin = state.admin;
  sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));

  $("#adminLoginView").classList.add("hidden");
  $("#adminDashboard").classList.remove("hidden");
  $("#adminIdentity").textContent = state.admin.nama;
  $("#adminRoleIdentity").textContent = `${ROLE_LABELS[state.admin.role]} - ${state.admin.bagian}`;
  $("#welcomeAdminName").textContent = `Selamat datang, ${state.admin.nama}`;
  $("#welcomeAdminScope").textContent = `${ROLE_LABELS[state.admin.role]} - ${roleScopeText()}`;
  $("#adminRoleBadge").textContent = ROLE_LABELS[state.admin.role];
  $("#employeeScopeText").textContent = `Cakupan data: ${roleScopeText()}.`;
  applyRoleVisibility();
  await loadDashboardData();
}

async function init() {
  refreshIcons();
  setupPasswordToggles();
  $("#configNotice").classList.toggle("hidden", isConfigured || isDemoMode);
  $("#attendanceDate").value = localDateKey();
  $("#reportMonth").value = localMonthKey();
  $("#exportStartDate").value = `${localMonthKey()}-01`;
  $("#exportEndDate").value = localDateKey();
  $("#adminToday").textContent = formatDate(new Date(), { weekday: "long", month: "long" });

  $("#adminLoginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    const username = $("#adminUsername").value.trim();
    const password = $("#adminPassword").value;
    if (!username || !password) return showToast("Data belum lengkap", "Username dan password/PIN wajib diisi.", "error");
    setLoading(button, true, "Memeriksa akun...");
    try {
      const result = await api.adminLogin(username, password);
      const session = saveSession(result);
      await showDashboard(session);
      showToast("Login berhasil", `Selamat datang, ${result.admin.nama}.`);
    } catch (error) {
      showToast("Login admin gagal", errorMessage(error), "error");
      setLoading(button, false);
    }
  });

  $("#adminLogout").addEventListener("click", async () => {
    try {
      await api.adminLogout(state.token);
    } finally {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      window.location.replace(withDemo("admin.html"));
    }
  });

  $("#sidebarToggle").addEventListener("click", () => $("#adminDashboard").classList.toggle("sidebar-open"));
  $$("[data-admin-view]").forEach((button) => button.addEventListener("click", () => switchView(button)));

  ["employeeSearch", "employeeSectionFilter", "employeeStatusFilter"].forEach((id) => {
    $(`#${id}`).addEventListener(id === "employeeSearch" ? "input" : "change", renderEmployees);
  });
  ["attendanceSearch", "attendanceSectionFilter"].forEach((id) => {
    $(`#${id}`).addEventListener(id === "attendanceSearch" ? "input" : "change", renderAttendance);
  });
  $("#attendanceDate").addEventListener("change", loadAttendance);
  $("#refreshAttendance").addEventListener("click", loadAttendance);
  $("#reportMonth").addEventListener("change", loadReport);
  $("#reportSectionFilter").addEventListener("change", loadReport);
  $("#reportSearch").addEventListener("input", loadReport);
  $("#refreshReport").addEventListener("click", loadReport);

  $("#addEmployeeButton").addEventListener("click", () => openEmployeeForm());
  $$("[data-close-employee-modal]").forEach((element) => element.addEventListener("click", () => closeModal($("#employeeModal"))));
  $("#employeeForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    const payload = {
      id: $("#employeeEditId").value || null,
      name: $("#employeeName").value.trim(),
      bagian: $("#employeeBagian").value,
      shift: $("#employeeShift").value,
      phone: $("#employeePhone").value.trim(),
      pin: $("#employeePin").value.trim(),
      is_active: $("#employeeActive").checked
    };
    setLoading(button, true, "Menyimpan...");
    try {
      await api.saveEmployee(state.token, payload);
      closeModal($("#employeeModal"));
      state.employees = await api.listEmployees(state.token);
      renderEmployees();
      renderDashboard();
      showToast("Data pegawai tersimpan", `${payload.name} berhasil disimpan.`);
    } catch (error) {
      showToast("Data gagal disimpan", errorMessage(error), "error");
    } finally {
      setLoading(button, false);
    }
  });

  $("#employeesTableBody").addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit-employee]");
    const toggleButton = event.target.closest("[data-toggle-employee]");
    if (editButton) {
      openEmployeeForm(state.employees.find((item) => item.id === editButton.dataset.editEmployee));
    }
    if (toggleButton) {
      const employee = state.employees.find((item) => item.id === toggleButton.dataset.toggleEmployee);
      if (!employee) return;
      if (!window.confirm(`${employee.is_active ? "Nonaktifkan" : "Aktifkan"} akun ${employee.name}?`)) return;
      try {
        await api.saveEmployee(state.token, { ...employee, pin: "", is_active: !employee.is_active });
        state.employees = await api.listEmployees(state.token);
        renderEmployees();
        showToast("Status diperbarui", `Akun ${employee.name} berhasil diperbarui.`);
      } catch (error) {
        showToast("Perubahan gagal", errorMessage(error), "error");
      }
    }
  });

  document.addEventListener("click", async (event) => {
    const refreshButton = event.target.closest("[data-refresh-request]");
    const decisionButton = event.target.closest("[data-decide-request]");
    if (refreshButton) await loadRequestView(refreshButton.dataset.refreshRequest);
    if (decisionButton) {
      const status = decisionButton.dataset.requestStatus;
      const action = status === "disetujui" ? "menyetujui" : "menolak";
      if (!window.confirm(`Yakin ingin ${action} pengajuan ini?`)) return;
      const note = window.prompt("Catatan admin (opsional):", "") ?? "";
      try {
        await api.decideRequest(state.token, decisionButton.dataset.decideRequest, status, note);
        await loadRequestView(decisionButton.dataset.requestType);
        state.requests = await api.listRequests(state.token);
        renderDashboard();
        showToast("Pengajuan diperbarui", `Pengajuan berhasil ${status}.`);
      } catch (error) {
        showToast("Keputusan gagal", errorMessage(error), "error");
      }
    }
  });

  $("#attendanceTableBody").addEventListener("click", (event) => {
    const button = event.target.closest("[data-photo-id]");
    if (!button) return;
    const record = state.attendance.find((item) => item.id === button.dataset.photoId);
    if (!record?.selfie_url) return;
    $("#photoModalTitle").textContent = `Selfie ${record.guard_name}`;
    $("#photoModalImage").src = record.selfie_url;
    openModal($("#photoModal"));
  });
  $$("[data-close-photo-modal]").forEach((element) => element.addEventListener("click", () => closeModal($("#photoModal"))));

  $("#exportExcel").addEventListener("click", () => exportAttendance("xlsx"));
  $("#exportCsv").addEventListener("click", () => exportAttendance("csv"));

  $("#addAdminButton").addEventListener("click", () => openAdminForm());
  $("#adminRole").addEventListener("change", syncAdminBagianField);
  $$("[data-close-admin-modal]").forEach((element) => element.addEventListener("click", () => closeModal($("#adminModal"))));
  $("#adminForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    const payload = {
      id: $("#adminEditId").value || null,
      nama: $("#adminName").value.trim(),
      username: $("#adminFormUsername").value.trim(),
      password: $("#adminFormPassword").value,
      role: $("#adminRole").value,
      bagian: $("#adminBagian").value,
      status: $("#adminStatus").value
    };
    setLoading(button, true, "Menyimpan...");
    try {
      await api.saveAdmin(state.token, payload);
      closeModal($("#adminModal"));
      await loadAdmins();
      showToast("Data admin tersimpan", `${payload.nama} berhasil disimpan.`);
    } catch (error) {
      showToast("Data admin gagal disimpan", errorMessage(error), "error");
    } finally {
      setLoading(button, false);
    }
  });

  $("#adminsTableBody").addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit-admin]");
    const toggleButton = event.target.closest("[data-toggle-admin]");
    const deleteButton = event.target.closest("[data-delete-admin]");
    if (editButton) openAdminForm(state.admins.find((item) => item.id === editButton.dataset.editAdmin));
    if (toggleButton) {
      const admin = state.admins.find((item) => item.id === toggleButton.dataset.toggleAdmin);
      if (!admin) return;
      if (!window.confirm(`${admin.status === "aktif" ? "Nonaktifkan" : "Aktifkan"} akun ${admin.nama}?`)) return;
      try {
        await api.saveAdmin(state.token, {
          ...admin,
          password: "",
          status: admin.status === "aktif" ? "nonaktif" : "aktif"
        });
        await loadAdmins();
        showToast("Status admin diperbarui");
      } catch (error) {
        showToast("Perubahan gagal", errorMessage(error), "error");
      }
    }
    if (deleteButton) {
      const admin = state.admins.find((item) => item.id === deleteButton.dataset.deleteAdmin);
      if (!admin || !window.confirm(`Hapus admin ${admin.nama}? Tindakan ini tidak dapat dibatalkan.`)) return;
      try {
        await api.deleteAdmin(state.token, admin.id);
        await loadAdmins();
        showToast("Admin dihapus", `${admin.nama} telah dihapus.`);
      } catch (error) {
        showToast("Admin gagal dihapus", errorMessage(error), "error");
      }
    }
  });

  const stored = readStoredSession();
  if (stored) {
    try {
      await showDashboard(stored);
    } catch (error) {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      showToast("Sesi berakhir", errorMessage(error), "error");
    }
  }
}

document.addEventListener("DOMContentLoaded", init);
