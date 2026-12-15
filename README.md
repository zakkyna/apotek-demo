# Apotek Kasir

Kasir dan manajemen apotek. Satu basis kode, empat cara pakai:

| Mode | Data utama | Untuk |
| --- | --- | --- |
| Demo (`npm run build`) | hanya di browser | link demo ke klien, tanpa server |
| Desktop (`npm run desktop:dist`) | SQLite di PC kasir | apotek kecil, tanpa langganan server |
| Mini server (`npm run server`) | SQLite di PC/mini PC apotek | banyak kasir + HP/PDA di Wi-Fi apotek, tanpa internet |
| Cloud (`deploy/`) | SQLite di VPS | owner pantau dari mana saja, tanpa server di apotek |

Semua perangkat menyimpan salinan kerja di IndexedDB, jadi kasir tetap bisa jualan dan cetak struk saat
server atau internet putus. Saat tersambung lagi, perangkat mengirim perubahan dan menarik perubahan
perangkat lain. Rincian keputusan ada di spec (Claude Doc "Spec sistem apotek"), bagian
"Pilihan pemasangan dan lisensi".

## Perintah

```
npm install
npm run dev            # demo, mode pengembangan
npm run dev:app        # tampilan mode terpasang (jalankan juga npm run server)
npm run check          # cek tipe (tampilan + server) dan semua tes otomatis
npm run build          # demo: dist/index.html
npm run build:app      # tampilan mode terpasang: dist-app/ (menjalankan check dulu)
npm run server         # mini server di http://<ip-pc>:5180  (data di ./data)
npm run desktop:dev    # buka aplikasi desktop dari kode
npm run desktop:dist   # buat installer untuk sistem operasi mesin ini (release/)
```

Demo mulai dari data kosong. Superadmin (pengembang) menyiapkan apoteknya di layar pertama (`src/pages/Setup.tsx`): nama apotek,
PIN sendiri, authenticator, lalu username pemilik dan karyawan. Mereka membuat PIN 6 angka sendiri saat pertama masuk.

Semua masuk dengan username + PIN; superadmin ditambah kode authenticator. Superadmin bisa semua yang pemilik bisa, ditambah halaman
Perawatan dan reset PIN pemilik. Kalau terkunci di demo: "Reset data" di layar masuk (menghapus semua data di perangkat itu).

Tiap perangkat punya kode (dipakai di nomor struk, tetap) dan nama (otomatis, mis. `chrome1-windows`, bisa diganti). Pemilik dan
superadmin melihat semua perangkat dan akun yang masuk di halaman Perangkat. Di demo hanya perangkat itu sendiri yang terlihat.

Butuh Node 22.13 ke atas (Node 24 disarankan; server memakai `node:sqlite` bawaan Node).

## Struktur

```
shared/schema.mjs     skema 31 tabel, dipakai tampilan (Dexie) dan server
src/                  tampilan React (sama untuk semua mode)
  platform/           satu-satunya tempat kode bertanya "jalan di mana": alamat server, jembatan desktop, log error
  sync/               mesin sinkron (push/pull) dan langkah awal: cek server, lisensi, sambung perangkat
  pages/Connect.tsx   layar aktivasi lisensi, sambung perangkat, server tidak terjangkau
  pages/SyncPanel.tsx status sinkron, kode sambung, daftar perangkat, backup, pemeriksaan data, log
server/               server induk (tanpa dependensi npm)
  app.mjs             HTTP API + melayani tampilan dist-app
  store-sqlite.mjs    penyimpanan dokumen JSON per tabel + hitung ulang stok & utang
  store-postgres.mjs  kerangka untuk cloud banyak apotek (belum dibuat)
  migrations.mjs      migrasi skema berversi, jalan otomatis saat server mulai
  validate.mjs        validasi semua kiriman perangkat
  integrity.mjs       pemeriksaan data harian: jurnal seimbang, stok = mutasi
  license.mjs         lisensi Ed25519 terikat perangkat
  log.mjs             log JSON per baris, file per hari, simpan 30 hari
desktop/              Electron: main.mjs (menjalankan server di PC), preload.cjs (jembatan aman)
tools/license/        keygen.mjs (sekali), issue.mjs (terbitkan kunci per klien)
deploy/               Docker Compose + Caddy untuk VPS, panduan, backup.sh, contoh service mini server
tests/                tes otomatis (vitest)
```

## Lisensi (desktop dan mini server)

1. Sekali saja, di laptop Anda: `npm run license:keygen -- --out ~/rahasia/apotek-license`.
   Kunci publik otomatis tertanam ke `server/license-key.mjs`. Simpan `private.pem` di luar repo.
   Kunci yang tertanam sekarang masih kunci uji: ganti dengan langkah ini sebelum build dibagikan ke klien.
2. Klien membuka aplikasi, layar aktivasi menampilkan kode perangkat, mis. `APT-7K2Q-9MXD-4HVA`.
3. Anda menerbitkan kunci:
   `npm run license:issue -- --key ~/rahasia/apotek-license/private.pem --device APT-7K2Q-9MXD-4HVA --customer "Apotek Sehat" --modes desktop,lan --devices 5 --expires 2027-12-31`
4. Klien menempel kunci di layar aktivasi. Kunci hanya sah untuk PC itu, dicek tanpa internet.

`--devices` membatasi jumlah HP/PDA/PC yang bisa disambungkan. `--expires` boleh dikosongkan (seumur hidup).
Lisensi seperti ini menyulitkan penyalinan biasa, tapi tidak mustahil dibobol oleh orang yang membongkar
aplikasinya. Pemeriksaan online berkala dirancang tapi belum dinyalakan (TBD).

## Membuat installer desktop

- Linux: `npm run desktop:dist:linux` di mesin Linux (sudah dicoba: build `linux-unpacked` jalan).
- Windows (.exe): `npm run desktop:dist:win` di PC Windows. Belum dicoba.
- macOS (.dmg): `npm run desktop:dist:mac` di Mac. Belum dicoba.
- Atau dorong tag `v0.2.0` ke GitHub: `.github/workflows/ci.yml` membuat ketiganya.

Installer belum ditandatangani sertifikat (Windows SmartScreen dan macOS Gatekeeper akan memberi
peringatan). Sertifikat tanda tangan kode: TBD.

Data desktop ada di folder data pengguna (Windows: `%APPDATA%\Apotek Kasir\data`): `apotek.db`,
`license.key`, `logs/`, `backup/`. Tombol "Buka folder data" ada di Pengaturan.

## Uji asap aplikasi desktop

```
APOTEK_SMOKE=/tmp/shot npx electron .      # simpan /tmp/shot.png dan /tmp/shot.txt lalu tutup
```

## Akun demo

| Akun | Peran | PIN |
| --- | --- | --- |
| Rina | Pemilik | 909090 |
| Dimas | Apoteker | 202020 |
| Sari | Kasir | 101010 |
| Andi | Kasir + Apoteker | 303030 |

## Printer dan offline di demo

Di halaman pratinjau Claude, service worker, dialog print, kamera dan Bluetooth/USB diblokir oleh frame.
Hosting `dist/` di HTTPS lalu buka di Chrome/Edge untuk mencoba semuanya. Di aplikasi desktop, printer
bisa lewat Bluetooth/USB (ESC/POS) atau printer Windows/macOS yang terpasang driver (cetak tanpa dialog).
