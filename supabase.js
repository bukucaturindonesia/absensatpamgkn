import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const SUPABASE_URL = "https://txyluujmnhfqpzsghfme.supabase.co/rest/v1/";
export const SUPABASE_ANON_KEY = "sb_publishable_4xI2Fk6UBYCQFfkccbbGsw_rnw8sS-2";
export const STORAGE_BUCKET = "attendance-selfies";

export const isDemoMode = new URLSearchParams(window.location.search).get("demo") === "1";
export const isConfigured =
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("YOUR_") &&
  !SUPABASE_ANON_KEY.includes("YOUR_");

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })
  : null;

const DEMO_EMPLOYEES_KEY = "gkn_demo_employees";
const DEMO_ATTENDANCE_KEY = "gkn_demo_attendance";
const DEMO_REQUESTS_KEY = "gkn_demo_requests";
const DEMO_ADMINS_KEY = "gkn_demo_admins";
const DEMO_ADMIN_SESSIONS_KEY = "gkn_demo_admin_sessions";

const BAGIAN = ["Pramubakti", "Cleaning Service", "Satpam", "Teknisi"];

function uuid() {
  return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function localDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function demoRead(key, fallback = []) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

function demoWrite(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function publicEmployee(employee) {
  const { pin: _pin, ...safeEmployee } = employee;
  return safeEmployee;
}

function publicAdmin(admin) {
  const { password: _password, ...safeAdmin } = admin;
  return safeAdmin;
}

function seedDemoData() {
  if (!isDemoMode || localStorage.getItem(DEMO_EMPLOYEES_KEY)) return;

  const now = new Date().toISOString();
  const employees = [
    { id: "11111111-1111-4111-8111-111111111111", name: "Budi Santoso", pin: "1234", bagian: "Satpam", shift: "Pagi", phone: "081234567801", is_active: true, created_at: now },
    { id: "22222222-2222-4222-8222-222222222222", name: "Andi Pratama", pin: "2345", bagian: "Teknisi", shift: "Pagi", phone: "081234567802", is_active: true, created_at: now },
    { id: "33333333-3333-4333-8333-333333333333", name: "Siti Rahma", pin: "3456", bagian: "Cleaning Service", shift: "Pagi", phone: "081234567803", is_active: true, created_at: now },
    { id: "44444444-4444-4444-8444-444444444444", name: "Maya Putri", pin: "4567", bagian: "Pramubakti", shift: "Pagi", phone: "081234567804", is_active: true, created_at: now }
  ];

  const today = localDateKey();
  const checkIn = new Date(`${today}T07:18:00+08:00`);
  const checkOut = new Date(`${today}T16:12:00+08:00`);
  const attendance = [
    {
      id: uuid(),
      guard_id: employees[0].id,
      guard_name: employees[0].name,
      bagian: employees[0].bagian,
      shift: employees[0].shift,
      date: today,
      check_in_time: checkIn.toISOString(),
      check_out_time: checkOut.toISOString(),
      work_duration: "8 jam 54 menit",
      status: "Hadir",
      latitude: -2.68028,
      longitude: 118.88666,
      selfie_url: "",
      created_at: checkIn.toISOString()
    }
  ];

  const admins = [
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", nama: "Super Admin GKN", username: "superadmin", password: "GKN-Super-2026!", role: "super_admin", bagian: "Semua", status: "aktif", created_at: now, updated_at: now },
    { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", nama: "Admin Umum GKN", username: "adminumum", password: "GKN-Umum-2026!", role: "admin_umum", bagian: "Semua", status: "aktif", created_at: now, updated_at: now },
    { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", nama: "Admin Bagian Satpam", username: "adminsatpam", password: "Satpam-2026!", role: "admin_bagian", bagian: "Satpam", status: "aktif", created_at: now, updated_at: now },
    { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", nama: "Admin Bagian Teknisi", username: "adminteknisi", password: "Teknisi-2026!", role: "admin_bagian", bagian: "Teknisi", status: "aktif", created_at: now, updated_at: now }
  ];

  const requests = [
    {
      id: uuid(),
      guard_id: employees[0].id,
      guard_name: employees[0].name,
      bagian: employees[0].bagian,
      jenis: "izin",
      tanggal_mulai: today,
      tanggal_selesai: today,
      alasan: "Keperluan keluarga.",
      status: "pending",
      catatan_admin: null,
      created_at: now,
      updated_at: now
    }
  ];

  demoWrite(DEMO_EMPLOYEES_KEY, employees);
  demoWrite(DEMO_ATTENDANCE_KEY, attendance);
  demoWrite(DEMO_REQUESTS_KEY, requests);
  demoWrite(DEMO_ADMINS_KEY, admins);
  demoWrite(DEMO_ADMIN_SESSIONS_KEY, []);
}

seedDemoData();

function requireBackend() {
  if (!isDemoMode && !isConfigured) {
    throw new Error("Supabase belum dikonfigurasi. Isi URL dan anon key di supabase.js.");
  }
}

function throwIfError(error) {
  if (error) throw new Error(error.message || "Terjadi kesalahan pada Supabase.");
}

function demoAdminFromToken(token) {
  const sessions = demoRead(DEMO_ADMIN_SESSIONS_KEY);
  const session = sessions.find((item) => item.token === token && new Date(item.expires_at) > new Date());
  const admin = demoRead(DEMO_ADMINS_KEY).find((item) => item.id === session?.admin_id);
  if (!admin || admin.status !== "aktif") throw new Error("Sesi admin tidak valid atau sudah berakhir.");
  return admin;
}

function canAccessBagian(admin, bagian) {
  return admin.role === "super_admin" ||
    admin.role === "admin_umum" ||
    (admin.role === "admin_bagian" && admin.bagian === bagian);
}

function requireSuperAdmin(admin) {
  if (admin.role !== "super_admin") throw new Error("Anda tidak memiliki akses");
}

async function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Foto gagal dibaca."));
    reader.readAsDataURL(file);
  });
}

export const api = {
  async loginGuard(name, pin) {
    requireBackend();
    if (isDemoMode) {
      const employee = demoRead(DEMO_EMPLOYEES_KEY).find(
        (item) => item.is_active &&
          item.name.toLowerCase() === name.trim().toLowerCase() &&
          item.pin === pin
      );
      if (!employee) throw new Error("Nama atau PIN pegawai tidak sesuai.");
      return publicEmployee(employee);
    }

    const { data, error } = await supabase.rpc("login_guard", {
      p_name: name.trim(),
      p_pin: pin
    });
    throwIfError(error);
    if (!data?.length) throw new Error("Nama atau PIN pegawai tidak sesuai.");
    return data[0];
  },

  async adminLogin(username, password) {
    requireBackend();
    if (isDemoMode) {
      const admins = demoRead(DEMO_ADMINS_KEY);
      const admin = admins.find(
        (item) => item.username.toLowerCase() === username.trim().toLowerCase() &&
          item.password === password
      );
      if (!admin) throw new Error("Username atau password/PIN admin tidak sesuai.");
      if (admin.status !== "aktif") throw new Error("Akun admin sedang nonaktif.");
      const session = {
        token: uuid() + uuid(),
        admin_id: admin.id,
        expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString()
      };
      const sessions = demoRead(DEMO_ADMIN_SESSIONS_KEY).filter(
        (item) => new Date(item.expires_at) > new Date()
      );
      sessions.push(session);
      demoWrite(DEMO_ADMIN_SESSIONS_KEY, sessions);
      return {
        session_token: session.token,
        expires_at: session.expires_at,
        admin: publicAdmin(admin)
      };
    }

    const { data, error } = await supabase.rpc("admin_login", {
      p_username: username.trim(),
      p_password: password
    });
    throwIfError(error);
    const row = data?.[0];
    if (!row) throw new Error("Login admin gagal.");
    return {
      session_token: row.session_token,
      expires_at: row.expires_at,
      admin: {
        id: row.admin_id,
        nama: row.nama,
        username: row.username,
        role: row.role,
        bagian: row.bagian,
        status: row.status
      }
    };
  },

  async adminGetProfile(token) {
    requireBackend();
    if (isDemoMode) return publicAdmin(demoAdminFromToken(token));
    const { data, error } = await supabase.rpc("admin_get_profile", { p_token: token });
    throwIfError(error);
    if (!data?.[0]) throw new Error("Sesi admin tidak valid atau sudah berakhir.");
    return data[0];
  },

  async adminLogout(token) {
    if (!token) return;
    if (isDemoMode) {
      demoWrite(
        DEMO_ADMIN_SESSIONS_KEY,
        demoRead(DEMO_ADMIN_SESSIONS_KEY).filter((item) => item.token !== token)
      );
      return;
    }
    if (supabase) {
      const { error } = await supabase.rpc("admin_logout", { p_token: token });
      throwIfError(error);
    }
  },

  async listEmployees(token) {
    requireBackend();
    if (isDemoMode) {
      const admin = demoAdminFromToken(token);
      return demoRead(DEMO_EMPLOYEES_KEY)
        .filter((item) => canAccessBagian(admin, item.bagian))
        .map(publicEmployee)
        .sort((a, b) => a.bagian.localeCompare(b.bagian) || a.name.localeCompare(b.name));
    }
    const { data, error } = await supabase.rpc("admin_list_employees", { p_token: token });
    throwIfError(error);
    return data || [];
  },

  async saveEmployee(token, payload) {
    requireBackend();
    if (isDemoMode) {
      const admin = demoAdminFromToken(token);
      requireSuperAdmin(admin);
      const employees = demoRead(DEMO_EMPLOYEES_KEY);
      const duplicate = employees.some(
        (item) => item.id !== payload.id &&
          item.name.toLowerCase() === payload.name.trim().toLowerCase()
      );
      if (duplicate) throw new Error("Nama pegawai sudah terdaftar.");

      if (payload.id) {
        const index = employees.findIndex((item) => item.id === payload.id);
        if (index < 0) throw new Error("Data pegawai tidak ditemukan.");
        employees[index] = {
          ...employees[index],
          ...payload,
          pin: payload.pin || employees[index].pin
        };
      } else {
        if (!payload.pin) throw new Error("PIN pegawai wajib diisi.");
        employees.push({
          id: uuid(),
          ...payload,
          created_at: new Date().toISOString()
        });
      }
      demoWrite(DEMO_EMPLOYEES_KEY, employees);
      return;
    }
    const { error } = await supabase.rpc("admin_save_employee", {
      p_token: token,
      p_id: payload.id || null,
      p_name: payload.name,
      p_pin: payload.pin || null,
      p_shift: payload.shift,
      p_phone: payload.phone || null,
      p_bagian: payload.bagian,
      p_is_active: payload.is_active
    });
    throwIfError(error);
  },

  async listAttendance(token, startDate, endDate) {
    requireBackend();
    if (isDemoMode) {
      const admin = demoAdminFromToken(token);
      return demoRead(DEMO_ATTENDANCE_KEY)
        .filter(
          (item) => item.date >= startDate &&
            item.date <= endDate &&
            canAccessBagian(admin, item.bagian)
        )
        .sort((a, b) => b.date.localeCompare(a.date));
    }
    const { data, error } = await supabase.rpc("admin_list_attendance", {
      p_token: token,
      p_start: startDate,
      p_end: endDate
    });
    throwIfError(error);
    return data || [];
  },

  async listRequests(token, jenis = null) {
    requireBackend();
    if (isDemoMode) {
      const admin = demoAdminFromToken(token);
      return demoRead(DEMO_REQUESTS_KEY)
        .filter(
          (item) => (!jenis || item.jenis === jenis) &&
            canAccessBagian(admin, item.bagian)
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    const { data, error } = await supabase.rpc("admin_list_requests", {
      p_token: token,
      p_jenis: jenis
    });
    throwIfError(error);
    return data || [];
  },

  async decideRequest(token, requestId, status, note = "") {
    requireBackend();
    if (isDemoMode) {
      const admin = demoAdminFromToken(token);
      const requests = demoRead(DEMO_REQUESTS_KEY);
      const index = requests.findIndex((item) => item.id === requestId);
      if (index < 0 || !canAccessBagian(admin, requests[index].bagian)) {
        throw new Error("Anda tidak memiliki akses");
      }
      requests[index] = {
        ...requests[index],
        status,
        catatan_admin: note || null,
        decided_by: admin.id,
        decided_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      demoWrite(DEMO_REQUESTS_KEY, requests);
      return;
    }
    const { error } = await supabase.rpc("admin_decide_request", {
      p_token: token,
      p_request_id: requestId,
      p_status: status,
      p_catatan: note || null
    });
    throwIfError(error);
  },

  async listAdmins(token) {
    requireBackend();
    if (isDemoMode) {
      requireSuperAdmin(demoAdminFromToken(token));
      return demoRead(DEMO_ADMINS_KEY).map(publicAdmin);
    }
    const { data, error } = await supabase.rpc("admin_list_users", { p_token: token });
    throwIfError(error);
    return data || [];
  },

  async saveAdmin(token, payload) {
    requireBackend();
    if (isDemoMode) {
      const currentAdmin = demoAdminFromToken(token);
      requireSuperAdmin(currentAdmin);
      const admins = demoRead(DEMO_ADMINS_KEY);
      const duplicate = admins.some(
        (item) => item.id !== payload.id &&
          item.username.toLowerCase() === payload.username.trim().toLowerCase()
      );
      if (duplicate) throw new Error("Username admin sudah digunakan.");

      const bagian = payload.role === "admin_bagian" ? payload.bagian : "Semua";
      if (payload.id) {
        const index = admins.findIndex((item) => item.id === payload.id);
        if (index < 0) throw new Error("Data admin tidak ditemukan.");
        if (payload.id === currentAdmin.id && payload.status === "nonaktif") {
          throw new Error("Anda tidak dapat menonaktifkan akun yang sedang digunakan.");
        }
        admins[index] = {
          ...admins[index],
          ...payload,
          bagian,
          password: payload.password || admins[index].password,
          updated_at: new Date().toISOString()
        };
      } else {
        if ((payload.password || "").length < 6) {
          throw new Error("Password/PIN admin minimal 6 karakter.");
        }
        admins.push({
          id: uuid(),
          ...payload,
          bagian,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
      }
      demoWrite(DEMO_ADMINS_KEY, admins);
      return;
    }
    const { error } = await supabase.rpc("admin_save_user", {
      p_token: token,
      p_id: payload.id || null,
      p_nama: payload.nama,
      p_username: payload.username,
      p_password: payload.password || null,
      p_role: payload.role,
      p_bagian: payload.bagian,
      p_status: payload.status
    });
    throwIfError(error);
  },

  async deleteAdmin(token, adminId) {
    requireBackend();
    if (isDemoMode) {
      const currentAdmin = demoAdminFromToken(token);
      requireSuperAdmin(currentAdmin);
      if (adminId === currentAdmin.id) {
        throw new Error("Anda tidak dapat menghapus akun yang sedang digunakan.");
      }
      const admins = demoRead(DEMO_ADMINS_KEY);
      const target = admins.find((item) => item.id === adminId);
      if (!target) throw new Error("Data admin tidak ditemukan.");
      const activeSupers = admins.filter(
        (item) => item.role === "super_admin" && item.status === "aktif"
      );
      if (target.role === "super_admin" && target.status === "aktif" && activeSupers.length <= 1) {
        throw new Error("Minimal satu Super Admin aktif harus dipertahankan.");
      }
      demoWrite(DEMO_ADMINS_KEY, admins.filter((item) => item.id !== adminId));
      return;
    }
    const { error } = await supabase.rpc("admin_delete_user", {
      p_token: token,
      p_admin_id: adminId
    });
    throwIfError(error);
  },

  async getDailyAttendance(employeeId, pin, date) {
    requireBackend();
    if (isDemoMode) {
      return demoRead(DEMO_ATTENDANCE_KEY).find(
        (item) => item.guard_id === employeeId && item.date === date
      ) || null;
    }
    const { data, error } = await supabase.rpc("get_guard_daily_attendance", {
      p_guard_id: employeeId,
      p_pin: pin,
      p_date: date
    });
    throwIfError(error);
    return data?.[0] || null;
  },

  async uploadSelfie(file, employeeId, date) {
    requireBackend();
    if (isDemoMode) return fileToDataUrl(file);
    const extension = file.type === "image/png" ? "png" : "jpg";
    const path = `${employeeId}/${date}/${Date.now()}-${uuid()}.${extension}`;
    const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, {
      cacheControl: "3600",
      contentType: file.type || "image/jpeg",
      upsert: false
    });
    throwIfError(error);
    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
    return data.publicUrl;
  },

  async checkIn(payload) {
    requireBackend();
    if (isDemoMode) {
      const employees = demoRead(DEMO_EMPLOYEES_KEY);
      const employee = employees.find(
        (item) => item.id === payload.guardId && item.pin === payload.pin && item.is_active
      );
      if (!employee) throw new Error("Akun pegawai tidak valid.");
      const attendance = demoRead(DEMO_ATTENDANCE_KEY);
      if (attendance.some((item) => item.guard_id === employee.id && item.date === payload.date)) {
        throw new Error("Anda sudah absen masuk hari ini.");
      }
      const localTime = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Makassar",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(payload.checkInTime));
      const record = {
        id: uuid(),
        guard_id: employee.id,
        guard_name: employee.name,
        bagian: employee.bagian,
        shift: employee.shift,
        date: payload.date,
        check_in_time: payload.checkInTime,
        check_out_time: null,
        work_duration: null,
        status: localTime > "07:35" ? "Terlambat" : "Hadir",
        latitude: payload.latitude,
        longitude: payload.longitude,
        selfie_url: payload.selfieUrl,
        created_at: new Date().toISOString()
      };
      attendance.push(record);
      demoWrite(DEMO_ATTENDANCE_KEY, attendance);
      return record;
    }
    const { data, error } = await supabase.rpc("guard_check_in", {
      p_guard_id: payload.guardId,
      p_pin: payload.pin,
      p_date: payload.date,
      p_check_in_time: payload.checkInTime,
      p_latitude: payload.latitude,
      p_longitude: payload.longitude,
      p_selfie_url: payload.selfieUrl
    });
    throwIfError(error);
    return Array.isArray(data) ? data[0] : data;
  },

  async checkOut(payload) {
    requireBackend();
    if (isDemoMode) {
      const employees = demoRead(DEMO_EMPLOYEES_KEY);
      const employee = employees.find(
        (item) => item.id === payload.guardId && item.pin === payload.pin && item.is_active
      );
      if (!employee) throw new Error("Akun pegawai tidak valid.");
      const attendance = demoRead(DEMO_ATTENDANCE_KEY);
      const index = attendance.findIndex(
        (item) => item.guard_id === employee.id && item.date === payload.date
      );
      if (index < 0) throw new Error("Anda belum absen masuk hari ini.");
      if (attendance[index].check_out_time) throw new Error("Anda sudah absen pulang hari ini.");
      const minutes = Math.max(
        0,
        Math.floor((new Date(payload.checkOutTime) - new Date(attendance[index].check_in_time)) / 60000)
      );
      attendance[index].check_out_time = payload.checkOutTime;
      attendance[index].work_duration = `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
      demoWrite(DEMO_ATTENDANCE_KEY, attendance);
      return attendance[index];
    }
    const { data, error } = await supabase.rpc("guard_check_out", {
      p_guard_id: payload.guardId,
      p_pin: payload.pin,
      p_date: payload.date,
      p_check_out_time: payload.checkOutTime
    });
    throwIfError(error);
    return Array.isArray(data) ? data[0] : data;
  },

  async submitEmployeeRequest(employeeId, pin, payload) {
    requireBackend();
    if (isDemoMode) {
      const employee = demoRead(DEMO_EMPLOYEES_KEY).find(
        (item) => item.id === employeeId && item.pin === pin && item.is_active
      );
      if (!employee) throw new Error("Akun pegawai tidak valid.");
      if (!BAGIAN.includes(employee.bagian)) throw new Error("Bagian pegawai tidak valid.");
      const requests = demoRead(DEMO_REQUESTS_KEY);
      requests.unshift({
        id: uuid(),
        guard_id: employee.id,
        guard_name: employee.name,
        bagian: employee.bagian,
        ...payload,
        status: "pending",
        catatan_admin: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      demoWrite(DEMO_REQUESTS_KEY, requests);
      return;
    }
    const { error } = await supabase.rpc("employee_submit_request", {
      p_guard_id: employeeId,
      p_pin: pin,
      p_jenis: payload.jenis,
      p_tanggal_mulai: payload.tanggal_mulai,
      p_tanggal_selesai: payload.tanggal_selesai,
      p_alasan: payload.alasan
    });
    throwIfError(error);
  },

  async listEmployeeRequests(employeeId, pin) {
    requireBackend();
    if (isDemoMode) {
      const employee = demoRead(DEMO_EMPLOYEES_KEY).find(
        (item) => item.id === employeeId && item.pin === pin && item.is_active
      );
      if (!employee) throw new Error("Akun pegawai tidak valid.");
      return demoRead(DEMO_REQUESTS_KEY).filter((item) => item.guard_id === employeeId);
    }
    const { data, error } = await supabase.rpc("employee_list_requests", {
      p_guard_id: employeeId,
      p_pin: pin
    });
    throwIfError(error);
    return data || [];
  }
};
