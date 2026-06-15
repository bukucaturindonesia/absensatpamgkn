-- ABSENSI GKN MAMUJU
-- Jalankan seluruh file ini melalui Supabase SQL Editor.
-- Password/PIN admin selalu disimpan sebagai hash bcrypt, bukan teks biasa.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Data pegawai dan absensi lama
-- ---------------------------------------------------------------------------

create table if not exists public.guards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pin text not null,
  shift text not null default 'Pagi',
  phone text,
  bagian text not null default 'Satpam',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.guards
  add column if not exists bagian text not null default 'Satpam';

alter table public.guards drop constraint if exists guards_bagian_check;
alter table public.guards
  add constraint guards_bagian_check
  check (bagian in ('Pramubakti', 'Cleaning Service', 'Satpam', 'Teknisi'));

create unique index if not exists guards_name_lower_unique
  on public.guards (lower(name));

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  guard_id uuid not null references public.guards(id),
  guard_name text not null,
  bagian text not null default 'Satpam',
  date date not null,
  check_in_time timestamptz,
  check_out_time timestamptz,
  work_duration text,
  status text,
  latitude numeric,
  longitude numeric,
  selfie_url text,
  created_at timestamptz not null default now(),
  constraint attendance_guard_date_unique unique (guard_id, date)
);

alter table public.attendance
  add column if not exists bagian text not null default 'Satpam';

alter table public.attendance drop constraint if exists attendance_bagian_check;
alter table public.attendance
  add constraint attendance_bagian_check
  check (bagian in ('Pramubakti', 'Cleaning Service', 'Satpam', 'Teknisi'));

alter table public.attendance drop constraint if exists attendance_status_check;
alter table public.attendance
  add constraint attendance_status_check
  check (status in ('Hadir', 'Terlambat'));

create index if not exists attendance_date_idx on public.attendance(date);
create index if not exists attendance_guard_id_idx on public.attendance(guard_id);
create index if not exists attendance_bagian_date_idx on public.attendance(bagian, date);

update public.attendance a
set bagian = g.bagian
from public.guards g
where a.guard_id = g.id
  and a.bagian is distinct from g.bagian;

-- ---------------------------------------------------------------------------
-- Pengajuan izin, sakit, dan cuti
-- ---------------------------------------------------------------------------

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  guard_id uuid not null references public.guards(id),
  guard_name text not null,
  bagian text not null,
  jenis text not null,
  tanggal_mulai date not null,
  tanggal_selesai date not null,
  alasan text not null,
  status text not null default 'pending',
  catatan_admin text,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leave_requests_jenis_check check (jenis in ('izin', 'sakit', 'cuti')),
  constraint leave_requests_status_check check (status in ('pending', 'disetujui', 'ditolak')),
  constraint leave_requests_date_check check (tanggal_selesai >= tanggal_mulai),
  constraint leave_requests_bagian_check
    check (bagian in ('Pramubakti', 'Cleaning Service', 'Satpam', 'Teknisi'))
);

create index if not exists leave_requests_guard_idx
  on public.leave_requests(guard_id, created_at desc);
create index if not exists leave_requests_bagian_status_idx
  on public.leave_requests(bagian, jenis, status);

-- ---------------------------------------------------------------------------
-- Multi-admin
-- ---------------------------------------------------------------------------

create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  username text not null,
  password_hash text not null,
  role text not null,
  bagian text not null default 'Semua',
  status text not null default 'aktif',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admin_users_role_check
    check (role in ('super_admin', 'admin_umum', 'admin_bagian')),
  constraint admin_users_bagian_check
    check (bagian in ('Semua', 'Pramubakti', 'Cleaning Service', 'Satpam', 'Teknisi')),
  constraint admin_users_status_check check (status in ('aktif', 'nonaktif')),
  constraint admin_users_role_bagian_check check (
    (role in ('super_admin', 'admin_umum') and bagian = 'Semua')
    or
    (role = 'admin_bagian' and bagian <> 'Semua')
  )
);

create unique index if not exists admin_users_username_lower_unique
  on public.admin_users(lower(username));

create table if not exists public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.admin_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists admin_sessions_admin_idx
  on public.admin_sessions(admin_id);
create index if not exists admin_sessions_expiry_idx
  on public.admin_sessions(expires_at);

alter table public.leave_requests drop constraint if exists leave_requests_decided_by_fkey;
alter table public.leave_requests
  add constraint leave_requests_decided_by_fkey
  foreign key (decided_by) references public.admin_users(id) on delete set null;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists admin_users_set_updated_at on public.admin_users;
create trigger admin_users_set_updated_at
before update on public.admin_users
for each row execute function public.set_updated_at();

drop trigger if exists leave_requests_set_updated_at on public.leave_requests;
create trigger leave_requests_set_updated_at
before update on public.leave_requests
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Helper keamanan internal
-- ---------------------------------------------------------------------------

create or replace function public.get_admin_by_token(p_token text)
returns public.admin_users
language sql
stable
security definer
set search_path = public, extensions
as $$
  select a
  from public.admin_users a
  join public.admin_sessions s on s.admin_id = a.id
  where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and s.expires_at > now()
    and a.status = 'aktif'
  limit 1;
$$;

create or replace function public.admin_has_bagian_access(
  p_admin public.admin_users,
  p_bagian text
)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_admin.role in ('super_admin', 'admin_umum')
    or (p_admin.role = 'admin_bagian' and p_admin.bagian = p_bagian);
$$;

revoke all on function public.get_admin_by_token(text) from public;
revoke all on function public.admin_has_bagian_access(public.admin_users, text) from public;

-- ---------------------------------------------------------------------------
-- Login dan sesi admin
-- ---------------------------------------------------------------------------

create or replace function public.admin_login(
  p_username text,
  p_password text
)
returns table (
  session_token text,
  admin_id uuid,
  nama text,
  username text,
  role text,
  bagian text,
  status text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.admin_users%rowtype;
  v_token text;
  v_expires timestamptz := now() + interval '8 hours';
begin
  if nullif(trim(p_username), '') is null or nullif(p_password, '') is null then
    raise exception 'Username dan password/PIN wajib diisi.';
  end if;

  select a.* into v_admin
  from public.admin_users a
  where lower(a.username) = lower(trim(p_username))
  limit 1;

  if not found or v_admin.password_hash <> crypt(p_password, v_admin.password_hash) then
    raise exception 'Username atau password/PIN admin tidak sesuai.';
  end if;

  if v_admin.status <> 'aktif' then
    raise exception 'Akun admin sedang nonaktif.';
  end if;

  delete from public.admin_sessions where expires_at <= now();
  v_token := encode(gen_random_bytes(32), 'hex');

  insert into public.admin_sessions(admin_id, token_hash, expires_at)
  values (
    v_admin.id,
    encode(digest(v_token, 'sha256'), 'hex'),
    v_expires
  );

  return query
  select
    v_token,
    v_admin.id,
    v_admin.nama,
    v_admin.username,
    v_admin.role,
    v_admin.bagian,
    v_admin.status,
    v_expires;
end;
$$;

create or replace function public.admin_get_profile(p_token text)
returns table (
  id uuid,
  nama text,
  username text,
  role text,
  bagian text,
  status text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.admin_users%rowtype;
  v_expiry timestamptz;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null then
    raise exception 'Sesi admin tidak valid atau sudah berakhir.';
  end if;

  select s.expires_at into v_expiry
  from public.admin_sessions s
  where s.admin_id = v_admin.id
    and s.token_hash = encode(digest(p_token, 'sha256'), 'hex')
  limit 1;

  return query
  select v_admin.id, v_admin.nama, v_admin.username, v_admin.role,
         v_admin.bagian, v_admin.status, v_expiry;
end;
$$;

create or replace function public.admin_logout(p_token text)
returns void
language sql
security definer
set search_path = public, extensions
as $$
  delete from public.admin_sessions
  where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Operasi admin: pegawai dan absensi
-- ---------------------------------------------------------------------------

create or replace function public.admin_list_employees(p_token text)
returns table (
  id uuid,
  name text,
  shift text,
  phone text,
  bagian text,
  is_active boolean,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.admin_users%rowtype;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null then raise exception 'Anda tidak memiliki akses'; end if;

  return query
  select g.id, g.name, g.shift, g.phone, g.bagian, g.is_active, g.created_at
  from public.guards g
  where public.admin_has_bagian_access(v_admin, g.bagian)
  order by g.bagian, g.name;
end;
$$;

create or replace function public.admin_save_employee(
  p_token text,
  p_id uuid,
  p_name text,
  p_pin text,
  p_shift text,
  p_phone text,
  p_bagian text,
  p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.admin_users%rowtype;
  v_id uuid;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null or v_admin.role <> 'super_admin' then
    raise exception 'Anda tidak memiliki akses';
  end if;

  if p_bagian not in ('Pramubakti', 'Cleaning Service', 'Satpam', 'Teknisi') then
    raise exception 'Bagian pegawai tidak valid.';
  end if;

  if p_id is null then
    if nullif(trim(p_pin), '') is null then raise exception 'PIN pegawai wajib diisi.'; end if;
    insert into public.guards(name, pin, shift, phone, bagian, is_active)
    values (trim(p_name), p_pin, p_shift, nullif(trim(p_phone), ''), p_bagian, p_is_active)
    returning guards.id into v_id;
  else
    update public.guards g
    set name = trim(p_name),
        pin = case when nullif(p_pin, '') is null then g.pin else p_pin end,
        shift = p_shift,
        phone = nullif(trim(p_phone), ''),
        bagian = p_bagian,
        is_active = p_is_active
    where g.id = p_id
    returning g.id into v_id;
    if v_id is null then raise exception 'Data pegawai tidak ditemukan.'; end if;
  end if;

  return v_id;
end;
$$;

create or replace function public.admin_list_attendance(
  p_token text,
  p_start date,
  p_end date
)
returns table (
  id uuid,
  guard_id uuid,
  guard_name text,
  bagian text,
  shift text,
  date date,
  check_in_time timestamptz,
  check_out_time timestamptz,
  work_duration text,
  status text,
  latitude numeric,
  longitude numeric,
  selfie_url text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.admin_users%rowtype;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null then raise exception 'Anda tidak memiliki akses'; end if;

  return query
  select a.id, a.guard_id, a.guard_name, a.bagian, g.shift, a.date,
         a.check_in_time, a.check_out_time, a.work_duration, a.status,
         a.latitude, a.longitude, a.selfie_url, a.created_at
  from public.attendance a
  left join public.guards g on g.id = a.guard_id
  where a.date between p_start and p_end
    and public.admin_has_bagian_access(v_admin, a.bagian)
  order by a.date desc, a.check_in_time;
end;
$$;

-- ---------------------------------------------------------------------------
-- Operasi admin: pengajuan
-- ---------------------------------------------------------------------------

create or replace function public.admin_list_requests(
  p_token text,
  p_jenis text default null
)
returns table (
  id uuid,
  guard_id uuid,
  guard_name text,
  bagian text,
  jenis text,
  tanggal_mulai date,
  tanggal_selesai date,
  alasan text,
  status text,
  catatan_admin text,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.admin_users%rowtype;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null then raise exception 'Anda tidak memiliki akses'; end if;
  if p_jenis is not null and p_jenis not in ('izin', 'sakit', 'cuti') then
    raise exception 'Jenis pengajuan tidak valid.';
  end if;

  return query
  select r.id, r.guard_id, r.guard_name, r.bagian, r.jenis,
         r.tanggal_mulai, r.tanggal_selesai, r.alasan, r.status,
         r.catatan_admin, r.decided_by, r.decided_at, r.created_at, r.updated_at
  from public.leave_requests r
  where (p_jenis is null or r.jenis = p_jenis)
    and public.admin_has_bagian_access(v_admin, r.bagian)
  order by case when r.status = 'pending' then 0 else 1 end, r.created_at desc;
end;
$$;

create or replace function public.admin_decide_request(
  p_token text,
  p_request_id uuid,
  p_status text,
  p_catatan text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.admin_users%rowtype;
  v_request public.leave_requests%rowtype;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null then raise exception 'Anda tidak memiliki akses'; end if;
  if p_status not in ('disetujui', 'ditolak') then
    raise exception 'Keputusan pengajuan tidak valid.';
  end if;

  select * into v_request from public.leave_requests where id = p_request_id;
  if not found or not public.admin_has_bagian_access(v_admin, v_request.bagian) then
    raise exception 'Anda tidak memiliki akses';
  end if;

  update public.leave_requests
  set status = p_status,
      catatan_admin = nullif(trim(p_catatan), ''),
      decided_by = v_admin.id,
      decided_at = now()
  where id = p_request_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Operasi Super Admin: manajemen admin
-- ---------------------------------------------------------------------------

create or replace function public.admin_list_users(p_token text)
returns table (
  id uuid,
  nama text,
  username text,
  role text,
  bagian text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.admin_users%rowtype;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null or v_admin.role <> 'super_admin' then
    raise exception 'Anda tidak memiliki akses';
  end if;

  return query
  select a.id, a.nama, a.username, a.role, a.bagian, a.status,
         a.created_at, a.updated_at
  from public.admin_users a
  order by a.role, a.nama;
end;
$$;

create or replace function public.admin_save_user(
  p_token text,
  p_id uuid,
  p_nama text,
  p_username text,
  p_password text,
  p_role text,
  p_bagian text,
  p_status text
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.admin_users%rowtype;
  v_target public.admin_users%rowtype;
  v_id uuid;
  v_bagian text;
  v_active_super_count integer;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null or v_admin.role <> 'super_admin' then
    raise exception 'Anda tidak memiliki akses';
  end if;

  if p_role not in ('super_admin', 'admin_umum', 'admin_bagian') then
    raise exception 'Role admin tidak valid.';
  end if;
  if p_status not in ('aktif', 'nonaktif') then
    raise exception 'Status admin tidak valid.';
  end if;
  if nullif(trim(p_nama), '') is null or nullif(trim(p_username), '') is null then
    raise exception 'Nama dan username admin wajib diisi.';
  end if;
  if nullif(p_password, '') is not null and length(p_password) < 6 then
    raise exception 'Password/PIN admin minimal 6 karakter.';
  end if;

  v_bagian := case when p_role = 'admin_bagian' then p_bagian else 'Semua' end;
  if v_bagian not in ('Semua', 'Pramubakti', 'Cleaning Service', 'Satpam', 'Teknisi')
     or (p_role = 'admin_bagian' and v_bagian = 'Semua') then
    raise exception 'Bagian admin tidak valid.';
  end if;

  if p_id is null then
    if length(coalesce(p_password, '')) < 6 then
      raise exception 'Password/PIN admin minimal 6 karakter.';
    end if;
    insert into public.admin_users(nama, username, password_hash, role, bagian, status)
    values (
      trim(p_nama),
      lower(trim(p_username)),
      crypt(p_password, gen_salt('bf', 10)),
      p_role,
      v_bagian,
      p_status
    )
    returning admin_users.id into v_id;
  else
    if p_id = v_admin.id and p_status = 'nonaktif' then
      raise exception 'Anda tidak dapat menonaktifkan akun yang sedang digunakan.';
    end if;

    select * into v_target from public.admin_users where id = p_id;
    if not found then raise exception 'Data admin tidak ditemukan.'; end if;

    if v_target.role = 'super_admin'
       and v_target.status = 'aktif'
       and (p_role <> 'super_admin' or p_status <> 'aktif') then
      select count(*) into v_active_super_count
      from public.admin_users
      where role = 'super_admin' and status = 'aktif';
      if v_active_super_count <= 1 then
        raise exception 'Minimal satu Super Admin aktif harus dipertahankan.';
      end if;
    end if;

    update public.admin_users a
    set nama = trim(p_nama),
        username = lower(trim(p_username)),
        password_hash = case
          when nullif(p_password, '') is null then a.password_hash
          else crypt(p_password, gen_salt('bf', 10))
        end,
        role = p_role,
        bagian = v_bagian,
        status = p_status
    where a.id = p_id
    returning a.id into v_id;
    if v_id is null then raise exception 'Data admin tidak ditemukan.'; end if;
  end if;

  return v_id;
end;
$$;

create or replace function public.admin_delete_user(
  p_token text,
  p_admin_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.admin_users%rowtype;
  v_target public.admin_users%rowtype;
  v_active_super_count integer;
begin
  v_admin := public.get_admin_by_token(p_token);
  if v_admin.id is null or v_admin.role <> 'super_admin' then
    raise exception 'Anda tidak memiliki akses';
  end if;
  if p_admin_id = v_admin.id then
    raise exception 'Anda tidak dapat menghapus akun yang sedang digunakan.';
  end if;

  select * into v_target from public.admin_users where id = p_admin_id;
  if not found then raise exception 'Data admin tidak ditemukan.'; end if;

  if v_target.role = 'super_admin' and v_target.status = 'aktif' then
    select count(*) into v_active_super_count
    from public.admin_users
    where role = 'super_admin' and status = 'aktif';
    if v_active_super_count <= 1 then
      raise exception 'Minimal satu Super Admin aktif harus dipertahankan.';
    end if;
  end if;

  delete from public.admin_users where id = p_admin_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Login dan proses pegawai
-- ---------------------------------------------------------------------------

-- Return login lama belum memiliki kolom bagian, sehingga harus dibuat ulang.
drop function if exists public.login_guard(text, text);

create or replace function public.login_guard(p_name text, p_pin text)
returns table (
  id uuid,
  name text,
  shift text,
  phone text,
  bagian text,
  is_active boolean,
  created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select g.id, g.name, g.shift, g.phone, g.bagian, g.is_active, g.created_at
  from public.guards g
  where lower(g.name) = lower(trim(p_name))
    and g.pin = p_pin
    and g.is_active = true
  limit 1;
$$;

create or replace function public.get_guard_daily_attendance(
  p_guard_id uuid,
  p_pin text,
  p_date date
)
returns setof public.attendance
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.guards
    where id = p_guard_id and pin = p_pin and is_active = true
  ) then
    raise exception 'Akun pegawai tidak valid.';
  end if;

  return query
  select a.* from public.attendance a
  where a.guard_id = p_guard_id and a.date = p_date
  limit 1;
end;
$$;

create or replace function public.guard_check_in(
  p_guard_id uuid,
  p_pin text,
  p_date date,
  p_check_in_time timestamptz,
  p_latitude numeric,
  p_longitude numeric,
  p_selfie_url text
)
returns setof public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_guard public.guards%rowtype;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Makassar')::date;
  v_status text;
  v_id uuid;
begin
  select * into v_guard from public.guards
  where id = p_guard_id and pin = p_pin and is_active = true;
  if not found then raise exception 'Akun pegawai tidak valid.'; end if;
  if p_date <> v_today then raise exception 'Tanggal absensi tidak sesuai tanggal server.'; end if;
  if exists (select 1 from public.attendance where guard_id = p_guard_id and date = v_today) then
    raise exception 'Anda sudah absen masuk hari ini.';
  end if;

  v_status := case
    when (v_now at time zone 'Asia/Makassar')::time > time '07:35'
      then 'Terlambat'
    else 'Hadir'
  end;

  insert into public.attendance(
    guard_id, guard_name, bagian, date, check_in_time, status,
    latitude, longitude, selfie_url
  )
  values (
    v_guard.id, v_guard.name, v_guard.bagian, v_today, v_now, v_status,
    p_latitude, p_longitude, p_selfie_url
  )
  returning attendance.id into v_id;

  return query select a.* from public.attendance a where a.id = v_id;
end;
$$;

create or replace function public.guard_check_out(
  p_guard_id uuid,
  p_pin text,
  p_date date,
  p_check_out_time timestamptz
)
returns setof public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_record public.attendance%rowtype;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Makassar')::date;
  v_minutes integer;
begin
  if not exists (
    select 1 from public.guards
    where id = p_guard_id and pin = p_pin and is_active = true
  ) then raise exception 'Akun pegawai tidak valid.'; end if;
  if p_date <> v_today then raise exception 'Tanggal absensi tidak sesuai tanggal server.'; end if;

  select * into v_record
  from public.attendance
  where guard_id = p_guard_id and date = v_today
  for update;

  if not found then raise exception 'Anda belum absen masuk hari ini.'; end if;
  if v_record.check_out_time is not null then raise exception 'Anda sudah absen pulang hari ini.'; end if;

  v_minutes := greatest(
    0,
    floor(extract(epoch from (v_now - v_record.check_in_time)) / 60)::integer
  );

  update public.attendance
  set check_out_time = v_now,
      work_duration = format('%s jam %s menit', v_minutes / 60, mod(v_minutes, 60))
  where id = v_record.id;

  return query select a.* from public.attendance a where a.id = v_record.id;
end;
$$;

create or replace function public.employee_submit_request(
  p_guard_id uuid,
  p_pin text,
  p_jenis text,
  p_tanggal_mulai date,
  p_tanggal_selesai date,
  p_alasan text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_guard public.guards%rowtype;
  v_id uuid;
begin
  select * into v_guard from public.guards
  where id = p_guard_id and pin = p_pin and is_active = true;
  if not found then raise exception 'Akun pegawai tidak valid.'; end if;
  if p_jenis not in ('izin', 'sakit', 'cuti') then raise exception 'Jenis pengajuan tidak valid.'; end if;
  if p_tanggal_selesai < p_tanggal_mulai then
    raise exception 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
  end if;
  if length(trim(coalesce(p_alasan, ''))) < 5 then
    raise exception 'Alasan pengajuan minimal 5 karakter.';
  end if;

  insert into public.leave_requests(
    guard_id, guard_name, bagian, jenis, tanggal_mulai, tanggal_selesai, alasan
  )
  values (
    v_guard.id, v_guard.name, v_guard.bagian, p_jenis,
    p_tanggal_mulai, p_tanggal_selesai, trim(p_alasan)
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.employee_list_requests(
  p_guard_id uuid,
  p_pin text
)
returns table (
  id uuid,
  jenis text,
  tanggal_mulai date,
  tanggal_selesai date,
  alasan text,
  status text,
  catatan_admin text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.guards
    where guards.id = p_guard_id and pin = p_pin and is_active = true
  ) then raise exception 'Akun pegawai tidak valid.'; end if;

  return query
  select r.id, r.jenis, r.tanggal_mulai, r.tanggal_selesai,
         r.alasan, r.status, r.catatan_admin, r.created_at
  from public.leave_requests r
  where r.guard_id = p_guard_id
  order by r.created_at desc;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS dan hak eksekusi
-- ---------------------------------------------------------------------------

alter table public.guards enable row level security;
alter table public.attendance enable row level security;
alter table public.leave_requests enable row level security;
alter table public.admin_users enable row level security;
alter table public.admin_sessions enable row level security;

-- Hapus policy lama yang memberi semua akun Auth akses admin penuh.
drop policy if exists "admin can read guards" on public.guards;
drop policy if exists "admin can insert guards" on public.guards;
drop policy if exists "admin can update guards" on public.guards;
drop policy if exists "admin can read attendance" on public.attendance;
drop policy if exists "admin can update attendance" on public.attendance;

-- Tidak ada policy tabel publik. Semua akses dilakukan melalui RPC tervalidasi.
revoke all on public.guards from anon, authenticated;
revoke all on public.attendance from anon, authenticated;
revoke all on public.leave_requests from anon, authenticated;
revoke all on public.admin_users from anon, authenticated;
revoke all on public.admin_sessions from anon, authenticated;

revoke all on function public.admin_login(text, text) from public;
revoke all on function public.admin_get_profile(text) from public;
revoke all on function public.admin_logout(text) from public;
revoke all on function public.admin_list_employees(text) from public;
revoke all on function public.admin_save_employee(text, uuid, text, text, text, text, text, boolean) from public;
revoke all on function public.admin_list_attendance(text, date, date) from public;
revoke all on function public.admin_list_requests(text, text) from public;
revoke all on function public.admin_decide_request(text, uuid, text, text) from public;
revoke all on function public.admin_list_users(text) from public;
revoke all on function public.admin_save_user(text, uuid, text, text, text, text, text, text) from public;
revoke all on function public.admin_delete_user(text, uuid) from public;
revoke all on function public.login_guard(text, text) from public;
revoke all on function public.get_guard_daily_attendance(uuid, text, date) from public;
revoke all on function public.guard_check_in(uuid, text, date, timestamptz, numeric, numeric, text) from public;
revoke all on function public.guard_check_out(uuid, text, date, timestamptz) from public;
revoke all on function public.employee_submit_request(uuid, text, text, date, date, text) from public;
revoke all on function public.employee_list_requests(uuid, text) from public;

grant execute on function public.admin_login(text, text) to anon, authenticated;
grant execute on function public.admin_get_profile(text) to anon, authenticated;
grant execute on function public.admin_logout(text) to anon, authenticated;
grant execute on function public.admin_list_employees(text) to anon, authenticated;
grant execute on function public.admin_save_employee(text, uuid, text, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.admin_list_attendance(text, date, date) to anon, authenticated;
grant execute on function public.admin_list_requests(text, text) to anon, authenticated;
grant execute on function public.admin_decide_request(text, uuid, text, text) to anon, authenticated;
grant execute on function public.admin_list_users(text) to anon, authenticated;
grant execute on function public.admin_save_user(text, uuid, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_delete_user(text, uuid) to anon, authenticated;
grant execute on function public.login_guard(text, text) to anon, authenticated;
grant execute on function public.get_guard_daily_attendance(uuid, text, date) to anon, authenticated;
grant execute on function public.guard_check_in(uuid, text, date, timestamptz, numeric, numeric, text) to anon, authenticated;
grant execute on function public.guard_check_out(uuid, text, date, timestamptz) to anon, authenticated;
grant execute on function public.employee_submit_request(uuid, text, text, date, date, text) to anon, authenticated;
grant execute on function public.employee_list_requests(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage selfie lama
-- ---------------------------------------------------------------------------

insert into storage.buckets(id, name, public)
values ('attendance-selfies', 'attendance-selfies', true)
on conflict (id) do update set public = true;

drop policy if exists "public can view attendance selfies" on storage.objects;
create policy "public can view attendance selfies"
on storage.objects for select
to public
using (bucket_id = 'attendance-selfies');

drop policy if exists "guards can upload attendance selfies" on storage.objects;
create policy "guards can upload attendance selfies"
on storage.objects for insert
to anon, authenticated
with check (bucket_id = 'attendance-selfies');

-- ---------------------------------------------------------------------------
-- Contoh akun admin awal
-- Segera ganti password/PIN setelah instalasi.
-- ---------------------------------------------------------------------------

insert into public.admin_users(nama, username, password_hash, role, bagian, status)
values
  (
    'Super Admin GKN',
    'superadmin',
    crypt('GKN-Super-2026!', gen_salt('bf', 10)),
    'super_admin',
    'Semua',
    'aktif'
  ),
  (
    'Admin Umum GKN',
    'adminumum',
    crypt('GKN-Umum-2026!', gen_salt('bf', 10)),
    'admin_umum',
    'Semua',
    'aktif'
  ),
  (
    'Admin Bagian Satpam',
    'adminsatpam',
    crypt('Satpam-2026!', gen_salt('bf', 10)),
    'admin_bagian',
    'Satpam',
    'aktif'
  ),
  (
    'Admin Bagian Teknisi',
    'adminteknisi',
    crypt('Teknisi-2026!', gen_salt('bf', 10)),
    'admin_bagian',
    'Teknisi',
    'aktif'
  )
on conflict (lower(username)) do nothing;
