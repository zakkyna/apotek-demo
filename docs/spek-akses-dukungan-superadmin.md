# Spek: akses dukungan (superadmin)

Status: **rancangan untuk versi terpasang**. Ditulis 14 Desember 2026. Prototype punya versi sederhananya; bedanya ada di bawah.

## Tujuan

Tiap web app apotek punya satu superadmin, dipakai pengembang aplikasi untuk:
- melacak error dan melihat analitik pemakaian;
- membantu pemilik saat persiapan awal atau saat ada kendala.

Pemilik harus tetap percaya bahwa datanya aman. Karena itu akses ini terbatas, tercatat, dan terlihat oleh pemilik.

## Error dan analitik dikumpulkan di satu tempat

Error dan kejadian pemakaian dari semua apotek dikirim ke satu layanan (misalnya Sentry) dengan tanda nama apotek, versi aplikasi, dan kode perangkat.
Pengembang tidak perlu masuk ke tiap apotek untuk melacak masalah.

- Yang dikirim: pesan error, halaman, versi, perangkat, dan hitungan pemakaian fitur.
- Yang tidak dikirim: nama dan nomor pelanggan, isi transaksi, nilai uang, PIN, dan kunci.
- Saat offline, catatan menunggu di perangkat. Antrean ini sudah ada (`src/platform/clientLog.ts`, paling banyak 200 catatan), sekarang hanya terkirim ke server induk apotek.

## Wewenang

| Tindakan | Superadmin |
| --- | --- |
| Persiapan awal, pengaturan, printer | boleh |
| Reset PIN pemilik dan karyawan | boleh, pemilik diberi tahu |
| Melihat catatan error dan pemeriksaan data | boleh |
| Melihat penjualan, uang, dan pelanggan | perlu izin pemilik |
| Mengunduh atau memulihkan cadangan | perlu izin pemilik, karena berisi semua data |
| Mengubah transaksi, harga, stok, atau pembukuan | tidak bisa |

Izin pemilik memakai alur minta izin yang sudah ada: superadmin mengirim permintaan beserta alasannya, pemilik menyetujui dari layarnya.
Izin berlaku terbatas (usulan: 2 jam) dan bisa dicabut kapan saja.

Pengecualian yang perlu diputuskan: bila pemilik lupa PIN, ia tidak bisa menyetujui dari aplikasi. Usulan: pemilik dihubungi lewat nomor yang tercatat di kontrak sebelum PIN-nya direset.

## Tercatat dan terlihat

- Setiap kali superadmin masuk, keluar, dan mengubah sesuatu, catatannya masuk ke Aktivitas yang sama dengan karyawan.
- Pemilik bisa menyaring khusus kegiatan superadmin.
- Superadmin tidak bisa menghapus atau mengubah catatan itu.

## Cara masuk

- Kata sandi kuat ditambah 2FA (kode dari aplikasi di HP), bukan PIN.
- Diperiksa di server, dengan batas percobaan.
- Kata sandi berbeda untuk tiap apotek, supaya satu yang bocor tidak membuka semuanya.
- Sesi berakhir sendiri setelah 30 menit tidak dipakai.

## Desktop dan mini server

Pemasangan ini sering tidak tersambung internet. Superadmin hanya bisa bekerja saat ada koneksi, di tempat, atau lewat aplikasi kendali jarak jauh.
**TBD**: aplikasi yang dipakai dan cara pemilik mengizinkannya tiap kali.

## Di kontrak

Disebutkan bahwa: pengembang punya akses dukungan; untuk apa saja; data apa yang dikirim ke layanan error; dan pemilik bisa melihat semua catatannya.

## Beda dengan prototype sekarang

| | Prototype | Versi terpasang |
| --- | --- | --- |
| Wewenang | semua yang pemilik bisa, ditambah Perawatan | terbatas seperti tabel di atas |
| Masuk | satu kunci panjang, diperiksa di browser | kata sandi + 2FA, diperiksa di server |
| Error | dilihat di perangkat itu | terkumpul di satu tempat |
| Data penjualan dan cadangan | langsung terbuka | perlu izin pemilik |
| Dari jauh | tidak bisa; klien mengirim file data | bisa, selama ada koneksi |

Pemeriksaan di browser cukup untuk demo berisi data percobaan, tetapi tidak cukup untuk data apotek sungguhan.
