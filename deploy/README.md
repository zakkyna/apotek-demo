# Pasang versi cloud di VPS

Hasilnya: aplikasi di `https://<domain-anda>`, HTTPS otomatis (Caddy + Let's Encrypt), data di `deploy/data/`.

## Yang disiapkan

- VPS Linux dengan Docker dan Docker Compose (spesifikasi minimum TBD, diukur setelah uji beban).
- Domain atau subdomain yang DNS-nya (record A) mengarah ke IP VPS.
- Port 80 dan 443 terbuka di firewall VPS.

## Langkah

```sh
git clone <repo> /opt/apotek && cd /opt/apotek/deploy
cp .env.contoh .env
nano .env                      # isi DOMAIN, boleh isi PAIR_KEY
docker compose up -d --build   # build menjalankan semua tes; build gagal bila ada tes gagal
docker compose logs app | grep "kode sambung"
```

Buka `https://<domain>` di PC/HP kasir, masukkan kode sambung, beri nama perangkat. Perangkat pertama
mengisi data awal (untuk prototype: data contoh; alur "mulai kosong" masih TBD).

## Sehari-hari

| Perlu | Perintah |
| --- | --- |
| Lihat log server (JSON per baris) | `docker compose logs -f app` atau `deploy/data/logs/server-YYYY-MM-DD.log` |
| Cek kesehatan | `curl https://<domain>/api/health` |
| Pemeriksaan data (jurnal, stok) | Menu Pengaturan → Periksa sekarang (owner) |
| Update versi | `git pull && docker compose up -d --build` (migrasi database jalan otomatis saat mulai) |
| Backup | otomatis tiap hari di `data/backup/` (14 terakhir); salin ke luar VPS dengan `backup.sh` + cron |
| Pulihkan backup | `docker compose stop app`, ganti `data/apotek.db` dengan file backup, hapus `apotek.db-wal`/`-shm`, `docker compose start app` |

Backup yang hanya ada di VPS yang sama ikut hilang bila VPS rusak. Tujuan salinan di luar VPS (rclone ke
Google Drive, S3, atau server lain) masih TBD dan perlu Anda pilih.

## Mini server di apotek (tanpa internet)

Pilihan A, Docker di mini PC Linux: pakai file yang sama, tapi ganti `APOTEK_MODE: cloud` menjadi `lan` di
`docker-compose.yml`, hapus layanan `caddy`, buka port `5180:8080`, dan tambahkan volume `/etc/machine-id:/etc/machine-id:ro`
supaya kode perangkat untuk lisensi tidak berubah saat container dibuat ulang.

Pilihan B, tanpa Docker (Linux): pasang Node 24, salin `server/`, `shared/`, `dist-app/`, `package.json` ke
`/opt/apotek`, lalu pakai `apotek-mini.service`. Windows: jalankan `node server/cli.mjs --mode lan` sebagai
service (cara memasang service di Windows TBD, mis. NSSM), atau cukup pakai aplikasi desktop dengan
"Izinkan HP dan PDA di Wi-Fi apotek".

Mode `lan` meminta lisensi. Kode perangkat tampil di halaman aplikasi saat pertama dibuka.
