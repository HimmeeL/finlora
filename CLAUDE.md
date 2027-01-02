# CLAUDE.md: aturan kerja AI di proyek Finlora

Dibaca Claude Code di awal setiap sesi. Penjelasan lengkap tiap bagian ada di `README.md`.

## Proyek ini

Finlora adalah aplikasi pencatat keuangan pribadi, gratis dan terbuka untuk semua orang. Semuanya ditulis dalam TypeScript:
server (Node.js tanpa framework), halaman di browser, aplikasi HP, dan aplikasi Windows. Datanya di PostgreSQL (Supabase),
situsnya di Render. Susunan foldernya ada di `README.md`, bagian *Try it, change it*.

**Finote tetap hidup dan terpisah sepenuhnya** (`README.md`, bagian *Finlora and Finote*):

- Repo, layanan Render, database, dan aplikasi Windows milik Finote tidak diubah dan tidak dibaca dari sini.
- Finlora punya proyek Supabase dan akun-akunnya sendiri. Jangan pernah menyambungkannya ke database Finote.
- Di dalam kode, nama lama sengaja tetap: cookie, simpanan browser, header `X-Finote-*`, objek JavaScript `Finote`.

## Cara bekerja

1. Tanyakan dulu kalau ada yang bisa berarti dua hal. Jangan menebak keinginan pengguna.
2. Kerjakan di salinan (clone), bukan di folder utama.
3. Buktikan masalahnya dulu, baru perbaiki. Setelah itu buktikan bahwa masalahnya hilang.
4. Laporkan apa adanya: tes yang gagal ditulis gagal, yang belum dicoba ditulis belum dicoba.
5. **Push ke `main` adalah rilis.** Minta izin dulu, dan satu izin hanya untuk satu rilis.
6. Setiap rilis: naikkan `VERSION` dan `RELEASED` di `src/server/config.ts` dan versi di `package.json`, tambah satu baris di
   tabel *Versions* di `README.md`, dan pastikan aplikasi HP dan Windows tetap sama dengan situs. Folder kerja, `git push`,
   dan pemeriksaan sesudahnya selalu di repo Finlora, bukan di repo Finote.
7. Push dulu sebagai cabang dan tunggu pemeriksaan otomatis di GitHub (`.github/workflows/check.yml`). Kalau merah, perbaiki.
   Kalau hijau, commit yang sama dikirim ke `main`: Render merilisnya sendiri dalam kira-kira satu menit. Kalau tidak:
   Render → finlora → *Manual Deploy* → *Deploy latest commit*. Sesudahnya buka situsnya dan pastikan versinya benar.

## Kode

- **Hitungan uang hanya di `src/server/finance.ts`**, dan aturan mencatatnya di `entries.ts`. Saldo tidak pernah disimpan, selalu
  dihitung dari riwayat. Halaman tidak pernah menghitung sendiri.
- **Rupiah punya dua desimal (sen)**, dan tampil hanya kalau ada: `money()`. Hasil hitungan seperti rata-rata selalu bulat
  (`moneyAbout()`), dan selisih dihitung dengan `minus()`: 0,3 - 0,1 harus tepat 0,2.
- Setiap query memakai prepared statement (`db.ts`) dan menyebut pemiliknya (`user_id = ?`).
- Halaman ditulis dengan `` html`...` `` (`html.ts`): apa pun yang dimasukkan ke dalamnya otomatis aman. Jangan menyusun HTML
  dari teks biasa, dan pakai `raw()` hanya untuk teks buatan sendiri.
- Setiap form memakai kunci form (CSRF). Penyimpanannya dibungkus `saveOnce()` supaya tidak pernah tersimpan dua kali. Yang
  memindahkan uang memakai `saveMoney()`: tidak ada akun yang boleh berakhir di bawah nol. Yang tidak bisa disimpan dilempar
  sebagai `Refused` dengan alasannya.
- Setiap `Promise` ditunggu (`await`). Yang terlupa membuat tulisan "[object Promise]" atau data yang tidak tersimpan.
- `assets/js/`, `sw.js`, `desktop/main.js`, dan `dist/` dibuat dari `src/` saat dibutuhkan dan tidak ikut ke Git. Jangan mengubahnya.
- Halaman berubah di tempat tanpa dimuat ulang (`src/page/live.ts`), dan perubahan dari tempat lain langsung sampai lewat jalur
  langsung (`src/server/live.ts`). Kartu atau baris berulang yang tidak punya id diberi `data-key`, grafik dibuat dengan
  `chart()`, dan yang menyimpan data di luar form memanggil `markChanged()`: tanpa itu perubahannya tidak muncul di perangkat lain.
- Teks baru ditulis dalam bahasa Inggris lewat `t()`, terjemahannya di `src/server/id/`.
- Tabel baru ditambahkan di `database/tables.sql` dengan `IF NOT EXISTS` dan Row Level Security, lalu dibuat sendiri saat server
  mulai. Tabel yang sudah berisi hanya boleh ditambah: kolom baru yang boleh kosong, ditulis di bawah tabelnya sebagai
  `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ... NULL`, juga dibuat sendiri.
- `firebase-link/` adalah halaman di balik tautan pendek dan kode QR. Setelah diubah harus di-deploy sendiri (README, "Putting it
  online"); push ke `main` tidak menyentuhnya.
- Alamat lama dari versi PHP (`/pages/dashboard.php`) tetap dijawab: aplikasi Windows yang sudah terpasang memakainya.

## Tampilan ("Koin")

- Terang, dengan warna logo: gradasi hijau, biru, ungu, dan koin emas. Tidak ada oranye. Mode gelap (biru malam) hanya kalau
  dipilih. Warna diambil dari variabel di `assets/css/app.css` dan `theme.css`, bukan ditulis langsung.
- Koin emas menandai posisi: menu yang aktif, hari ini, dan ujung sebuah kemajuan. Bukan hiasan.
- Angka hasil hitungan (skor, perkiraan, rata-rata, saran) baru tampil kalau datanya sudah cukup. Halaman baru selalu dilihat
  juga dengan akun yang masih kosong.
- Warna punya arti tetap: hijau pemasukan, merah muda pengeluaran, biru saldo dan perkiraannya, kuning anggaran dan
  peringatan.
- Tidak ada tampilan bawaan browser: scrollbar, kotak centang, pesan bantuan, daftar pilihan, dan kalender memakai gaya
  Finlora. Daftar baru cukup diberi `class="select"`, ikon pilihannya lewat `optionLook()` (`src/page/pick.ts`).
  Formulir di layar "tidak ada koneksi" punya versi kecilnya sendiri di `src/sw/sw.ts`.
- Halaman yang sudah muat tidak boleh punya scrollbar, dan tidak boleh bisa digeser ke samping.
- Anggaran berdiri dalam bagian-bagian yang menurun ke bawah: yang masih ada sisanya (tanpa judul), *No budget yet*, *Limit*, lalu
  *Over*. Di atasnya, dipisahkan sebuah garis, uang saat ini dikurangi yang masih harus dibayar, dan sisanya besar-besar: itu yang
  dipakai untuk uang makan.
- Tidak ada kotak putus-putus "tambah satu lagi" di antara kartu: tombolnya sudah ada di atas halaman. Form pembayaran tidak
  mengisi jumlahnya sendiri, mulainya selalu 0.
- Ukuran memakai `rem`, dari HP kecil sampai monitor 4K.
- Animasi boleh berjalan terus kalau ringan: hanya digeser atau dipudarkan, dikerjakan kartu grafis (`move()` di `app.ts`), dan
  mengikuti setiap gambar layar (60, 120, atau lebih per detik). Cahaya yang lembut dan pelan cukup 30 langkah per detik
  (`calm`). Semuanya berhenti saat tidak terlihat, di balik dialog, atau setelah tiga menit tidak disentuh (`page:rest`), dan mati
  kalau perangkat meminta gerakan dikurangi.
- Yang membuat halaman tersendat: angka berjalan yang tidak ditulis lewat `write()` (`src/page/lib/dom.ts`), dan gaya yang bertanya
  ke seluruh halaman (`body:has(...)`). Pakai kelas dari skrip sebagai gantinya.
- Finlora juga harus lancar di browser yang menggambar tanpa kartu grafis (`html.no-chip`, `src/page/lib/chip.ts`): di sana tidak
  ada blur dan tidak ada bagian besar yang memudar. Mencobanya: Chrome atau Edge dengan `--disable-gpu`.
- Pilihan seperti bahasa letaknya di Pengaturan, bukan di menu samping.
- Memasang Finlora tidak boleh memunculkan peringatan, di komputer maupun di HP: browsernya sendiri yang memasang
  (`installHere()` di `src/server/apps.ts`), dan situs tidak menawarkan berkas program untuk diunduh.

## Keamanan

- Kata sandi dan kunci hanya ada di `.env` (tidak ikut ke Git) dan di pengaturan Render.
  Jangan pernah menulisnya di kode, commit, log, atau obrolan.
- Data pengguna lain tidak boleh terlihat, terubah, atau terhapus.
- Saldo dari layanan luar hanya dibaca, dan hanya untuk pemilik akunnya. Finlora tidak meminta kunci dan tidak bertransaksi.

## Menguji

- `npm run build` (semua tipe diperiksa ketat) dan `npm test` harus bersih. Kalau halaman memang sengaja berubah, `npm run accept`
  mencatat isi barunya di `tests/pages/`; baca dulu bedanya di `git diff`.
- **Jangan pernah menguji di database situs.** `npm test` dan `npm run demo` membuat database sendiri di memori.
- Aturan baru tentang uang atau keamanan mendapat ujinya sendiri di `tests/`.
- Coba juga dengan mata: komputer dan HP (lebar 390 px), tema terang dan gelap, bahasa Inggris dan Indonesia.
- Browser uji harus memakai folder profil yang sudah disiapkan. Profil kosong dihitung Windows sebagai salah
  kata sandi, dan sepuluh kali mengunci laptop selama 10 menit.
