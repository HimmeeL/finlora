# CLAUDE.md: aturan kerja AI di proyek Finlora

Dibaca Claude Code di awal setiap sesi. Penjelasan lengkap tiap bagian ada di `README.md`.

## Proyek ini

Finlora adalah aplikasi pencatat keuangan pribadi, gratis dan terbuka untuk semua orang: halaman dan hitungan uang di
PHP 8 tanpa framework, yang berjalan di browser dan di aplikasi Windows ditulis dalam TypeScript, datanya di PostgreSQL
(Supabase), online di Render. Susunan foldernya ada di `README.md`, bagian *Folder layout*.

**Finote tetap hidup dan memakai database yang sama** (`README.md`, bagian *Finlora and Finote*):

- Repo, layanan Render, dan aplikasi Windows milik Finote tidak diubah dari sini.
- Tabel hanya boleh ditambah, atau diberi kolom baru yang boleh kosong. Jangan mengganti nama, menghapus, atau mengubah
  arti kolom yang sudah ada, karena Finote 1.11 masih membacanya.
- Di dalam kode, nama lama sengaja tetap: cookie, simpanan browser, tabel, `FINOTE_*`, objek JavaScript `Finote`.

## Cara bekerja

1. Tanyakan dulu kalau ada yang bisa berarti dua hal. Jangan menebak keinginan pengguna.
2. Kerjakan di salinan (clone), bukan di folder utama.
3. Buktikan masalahnya dulu, baru perbaiki. Setelah itu buktikan bahwa masalahnya hilang.
4. Laporkan apa adanya: tes yang gagal ditulis gagal, yang belum dicoba ditulis belum dicoba.
5. **Push ke `main` langsung mengganti situs.** Minta izin dulu, dan satu izin hanya untuk satu rilis.
6. Setiap rilis: naikkan `FINOTE_VERSION` dan `FINOTE_RELEASED` di `app/bootstrap.php`, tambah satu baris di
   tabel *Versions* di `README.md`, dan pastikan aplikasi HP dan Windows tetap sama dengan situs. Folder kerja, `git push`,
   dan pemeriksaan sesudahnya selalu di repo Finlora, bukan di repo Finote.
7. Setelah push, lihat hasil pemeriksaan otomatis di GitHub (`.github/workflows/check.yml`). Kalau merah, perbaiki dulu.

## Kode

- Semua hitungan uang hanya di `app/finance.php`. Saldo tidak pernah disimpan, selalu dihitung dari riwayat.
- Setiap query memakai prepared statement dan menyebut pemiliknya (`user_id = ?`).
- Setiap form memakai token CSRF. Penyimpanannya dibungkus `save_once()` supaya tidak pernah tersimpan dua
  kali, dan hasilnya disampaikan lewat `flash()`. Yang memindahkan uang memakai `save_money()`: tidak ada akun yang
  boleh berakhir di bawah nol.
- **TypeScript ada di `src/`.** `assets/js/*.js`, `sw.js`, `desktop/main.js`, dan `docker/live.mjs` adalah hasil jadinya: jangan
  diubah dengan tangan. Setelah mengubah `src/`, jalankan `npm run build` (memeriksa semua tipe, lalu membuat hasilnya) dan
  masukkan keduanya ke commit yang sama.
- Halaman berubah di tempat tanpa dimuat ulang (`src/page/live.ts`), dan perubahan dari tempat lain sampai dalam setengah
  detik lewat jalur langsung (`src/server/live.mts`, `app/live.php`). Kartu atau baris berulang yang tidak punya id diberi
  `data-key`, grafik dibuat dengan `chart_html()`, dan yang menyimpan data di luar form memanggil `mark_changed()`:
  tanpa itu perubahannya tidak muncul di perangkat lain.
- Teks baru ditulis dalam bahasa Inggris lewat `t()` atau `te()`, terjemahannya di `app/lang/id/`.
- Tabel baru dibuat lewat `auto_table_create()`, dengan Row Level Security di Supabase.

## Tampilan ("Aurora")

- Terang, dengan hijau sebagai warna utama. Tidak ada oranye. Mode gelap hanya kalau dipilih.
- Warna punya arti tetap: hijau pemasukan, merah muda pengeluaran, biru saldo dan perkiraannya, kuning anggaran dan
  peringatan.
- Tidak ada tampilan bawaan browser: scrollbar, kotak centang, pesan bantuan, daftar pilihan, dan kalender memakai gaya
  Finlora. Daftar baru cukup diberi `class="select"`, ikon pilihannya lewat `option_look()` (`src/page/pick.ts`).
  Formulir di layar "tidak ada koneksi" punya versi kecilnya sendiri di `src/sw/sw.ts`.
- Halaman yang sudah muat tidak boleh punya scrollbar, dan tidak boleh bisa digeser ke samping.
- Ukuran memakai `rem`, dari HP kecil sampai monitor 4K.
- Animasi boleh berjalan terus kalau ringan: hanya digeser atau dipudarkan, 30 kali per detik dengan irama yang
  sama, berhenti saat tidak terlihat atau di balik dialog, dan mati kalau perangkat meminta gerakan dikurangi.
- Pilihan seperti bahasa letaknya di Pengaturan, bukan di menu samping.

## Keamanan

- Kata sandi dan kunci hanya ada di `config/local.php` (tidak ikut ke Git) dan di pengaturan Render.
  Jangan pernah menulisnya di kode, commit, log, atau obrolan.
- Data pengguna lain tidak boleh terlihat, terubah, atau terhapus.
- Saldo dari layanan luar hanya dibaca, dan hanya untuk pemilik akunnya. Finlora tidak meminta kunci dan tidak bertransaksi.

## Menguji

- Jangan pernah menguji di database situs. Pakai MySQL lokal dengan database terpisah dan data contoh.
  `database/schema.sql` membuat database `finote` sendiri, jadi jangan diimpor ke database tes.
- Coba di komputer dan HP (lebar 390 px), tema terang dan gelap, bahasa Inggris dan Indonesia.
- `php -l` untuk setiap berkas PHP dan `npm run build` (tipe diperiksa ketat) harus bersih.
- Perubahan pada tabel atau tanda perubahan diuji juga dengan Finote 1.11 di database uji yang sama.
- Browser uji harus memakai folder profil yang sudah disiapkan. Profil kosong dihitung Windows sebagai salah
  kata sandi, dan sepuluh kali mengunci laptop selama 10 menit.
