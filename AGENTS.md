# Apotek Barokah (prototype)

## Tujuan
- Untuk siapa: pemilik, apoteker, dan kasir Apotek Barokah.
- Hasil yang dicari: prototype kasir dan manajemen apotek yang bisa dicoba klien lewat link demo, direvisi sampai disetujui.
- Bukan tujuan (sampai prototype disetujui): menulis PRD, orkestrasi Codex, rilis produksi.

## Aturan proyek
- Satu repo untuk satu prototype, bukan monorepo.
- Push hanya ke remote demo `git@github.com:zakkyna/apotek-demo.git` (public): cek rahasia sebelum push. Repo `apotek-production` (private) untuk kode produksi nanti, jangan push prototype ke sana.
- Cek: `npm run check` (cek tipe + semua tes).
- Demo: `npm run build`, lalu
  `wrangler pages deploy dist --project-name apotek-demo --branch main --force`
  ke https://apotek-demo.pages.dev
