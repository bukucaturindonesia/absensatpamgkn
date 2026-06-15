# ABSENSI GKN MAMUJU

Aplikasi absensi statis berbasis HTML, CSS, JavaScript, dan Supabase untuk:

- Pramubakti
- Cleaning Service
- Satpam
- Teknisi

Aplikasi mendukung login pegawai, GPS, selfie, absen masuk/pulang, pengajuan izin/sakit/cuti, laporan, export, dan multi-admin berbasis role.

## Role Admin

### Super Admin

- Melihat seluruh bagian.
- Mengelola seluruh pegawai.
- Menyetujui/menolak seluruh pengajuan.
- Membuka laporan dan export.
- Menambah, mengedit, menonaktifkan, dan menghapus admin.

### Admin Umum

- Melihat absensi dan pengajuan seluruh bagian.
- Menyetujui/menolak pengajuan.
- Membuka laporan dan export.
- Tidak dapat mengubah pegawai atau admin.

### Admin Bagian

- Hanya menerima data bagian yang ditugaskan dari Supabase.
- Melihat absensi dan pengajuan bagiannya.
- Menyetujui/menolak pengajuan bagiannya.
- Tidak dapat membuka export atau manajemen admin.

Pembatasan tidak hanya dilakukan pada tombol. Semua operasi admin memakai RPC Supabase dengan token sesi dan pemeriksaan role/bagian di database.

## Instalasi Supabase

1. Buat atau buka project Supabase.
2. Buka **SQL Editor**.
3. Jalankan seluruh isi `supabase-setup.sql`.
4. Buka `supabase.js`.
5. Isi hanya Project URL dan anon/publishable key:

```js
export const SUPABASE_URL = "https://PROJECT.supabase.co";
export const SUPABASE_ANON_KEY = "ANON_PUBLIC_KEY";
```

Jangan pernah memasukkan `service_role` key ke file frontend.

SQL tersebut aman dijalankan pada basis aplikasi lama: tabel `guards` dan `attendance` dipertahankan, lalu kolom `bagian` serta tabel baru ditambahkan.

## Akun Admin Awal

| Role | Username | Password/PIN |
|---|---|---|
| Super Admin | `superadmin` | `GKN-Super-2026!` |
| Admin Umum | `adminumum` | `GKN-Umum-2026!` |
| Admin Bagian Satpam | `adminsatpam` | `Satpam-2026!` |
| Admin Bagian Teknisi | `adminteknisi` | `Teknisi-2026!` |

Segera login sebagai Super Admin dan ganti password/PIN akun awal. Database menyimpan hash bcrypt pada kolom `password_hash`, bukan password/PIN asli.

## Mode Demo

Buka:

```text
index.html?demo=1
```

Akun pegawai demo:

```text
Budi Santoso / 1234
```

Keempat akun admin awal di atas juga tersedia pada mode demo. Data demo disimpan di browser.

## Struktur File

```text
index.html            Pemilih Login Pegawai atau Login Admin
login.html            Login pegawai
absen.html            Absensi dan pengajuan pegawai
admin.html            Login serta dashboard multi-admin
script.js             Logika portal pegawai
admin.js              Logika dashboard dan role admin
supabase.js           Konfigurasi anon key dan layanan RPC
supabase-setup.sql     Tabel, RLS, RPC, storage, dan data admin awal
style.css              Tampilan responsif
```

## Keamanan

- Tabel data tidak dapat dibaca langsung oleh anon/authenticated.
- Login admin menghasilkan token acak dengan masa berlaku 8 jam.
- Hanya hash token yang disimpan di database.
- Status `nonaktif` diperiksa saat login dan pada setiap permintaan.
- Super Admin tidak dapat menghapus atau menonaktifkan akun yang sedang dipakai.
- Minimal satu Super Admin aktif dipertahankan.
- Admin Bagian difilter kembali di database berdasarkan `bagian`.
- Pegawai hanya dapat membaca absensi dan pengajuannya melalui PIN yang valid.

## Menjalankan Lokal

Kamera dan GPS memerlukan HTTPS atau `localhost`. Jalankan folder melalui server lokal, jangan membuka file HTML langsung.

## Deploy GitHub Pages

1. Upload seluruh file ke repository GitHub.
2. Buka **Settings > Pages**.
3. Pilih **Deploy from a branch**.
4. Pilih branch utama dan folder `/ (root)`.

## Deploy Vercel

1. Hubungkan repository ke Vercel.
2. Pilih framework preset **Other**.
3. Kosongkan build command.
4. Gunakan root folder sebagai output.

Tidak diperlukan backend Node.js karena seluruh proses menggunakan Supabase melalui anon public key dan RPC yang sudah diamankan.
