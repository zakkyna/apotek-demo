#!/bin/sh
# Backup harian di VPS: salin database yang konsisten lalu kirim ke luar VPS.
# Pasang di cron:  15 2 * * *  /opt/apotek/deploy/backup.sh >> /opt/apotek/deploy/data/backup-cron.log 2>&1
# Tujuan di luar VPS (TBD: pilih salah satu, mis. rclone ke Google Drive / S3 / server lain).
set -eu
cd "$(dirname "$0")"
STAMP=$(date +%Y%m%d-%H%M)
docker compose exec -T app node -e "
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync('/data/apotek.db');
  db.prepare('VACUUM INTO ?').run('/data/backup/manual-$STAMP.db');
  console.log('backup /data/backup/manual-$STAMP.db');
"
# Contoh kirim ke luar (aktifkan setelah rclone dikonfigurasi):
# rclone copy "data/backup/manual-$STAMP.db" remote:apotek-backup/
find data/backup -name 'manual-*.db' -mtime +14 -delete
