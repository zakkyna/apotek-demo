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
| Membuat username pemilik dan karyawan | boleh, tanpa PIN-nya |
| Reset PIN pemilik dan karyawan | boleh, pemilik diberi tahu |
| Melihat catatan error dan pemeriksaan data | boleh |
| Melihat penjualan, uang, dan pelanggan | perlu izin pemilik |
| Mengunduh atau memulihkan cadangan | perlu izin pemilik, karena berisi semua data |
| Mengubah transaksi, harga, stok, atau pembukuan | tidak bisa |

Izin pemilik memakai alur minta izin yang sudah ada: superadmin mengirim permintaan beserta alasannya, pemilik menyetujui dari layarnya.
Izin berlaku terbatas (usulan: 2 jam) dan bisa dicabut kapan saja.

## Tercatat dan terlihat

- Setiap kali superadmin masuk, keluar, dan mengubah sesuatu, catatannya masuk ke Aktivitas yang sama dengan karyawan.
- Pemilik bisa menyaring khusus kegiatan superadmin.
- Superadmin tidak bisa menghapus atau mengubah catatan itu.

## Cara masuk

Semua orang masuk dengan **username + PIN 6 angka**. Layar masuk tidak menampilkan daftar akun.

- Superadmin ditambah **kode dari aplikasi authenticator** (Google Authenticator dan sejenisnya), bukan OTP email.
- Akun superadmin hanya untuk pengembang aplikasi, tidak diberikan ke pemilik atau karyawan.
- PIN yang mudah ditebak (111111, 123456) ditolak. Salah lima kali: tunggu satu menit.
- PIN dan authenticator superadmin berbeda untuk tiap apotek, supaya satu yang bocor tidak membuka semuanya.
- Di versi terpasang semuanya diperiksa di server, dan PIN disimpan teracak, bukan apa adanya.
- Sesi superadmin berakhir sendiri setelah 30 menit tidak dipakai (usulan).
- **TBD**: cara masuk bila HP berisi authenticator hilang. Usulan: kode cadangan sekali pakai yang disimpan saat pemasangan.

## Persiapan awal

Dilakukan superadmin, bukan pemilik:
1. Nama apotek. Didahulukan karena nama ini yang muncul di aplikasi authenticator, supaya superadmin yang memegang banyak apotek tidak tertukar.
2. Superadmin membuat username dan PIN-nya.
3. Scan QR dengan aplikasi authenticator, lalu ketik satu kode untuk memastikan berhasil.
4. Username pemilik.
5. Username karyawan dan tugasnya.
6. Bentuk struk.
7. Daftar username untuk dibagikan.

Superadmin tidak membuat PIN orang lain. Pemilik dan karyawan membuat PIN sendiri saat pertama masuk.

**TBD**: sebelum PIN dibuat, siapa pun yang tahu username itu bisa membuat PIN-nya lebih dulu. Usulan: kode awal sekali pakai yang diberikan bersama username.

## Ganti username dan reset PIN

- Pemilik bisa mengganti username dan PIN karyawannya, atau menghapus PIN supaya karyawan membuat yang baru.
- PIN pemilik yang lupa direset oleh superadmin. Pemilik lalu membuat PIN baru saat masuk berikutnya.
- **TBD**: cara memastikan yang meminta reset memang pemiliknya. Usulan: telepon nomor yang tercatat di kontrak sebelum mereset.
- Semuanya tercatat di Aktivitas, tanpa angka PIN-nya.

## Perangkat

- Tiap perangkat punya **kode** dan **nama**. Kode 3 huruf dipakai di nomor struk dan tidak bisa diubah.
- Nama dibuat otomatis dari browser dan sistemnya: `chrome1-macos`, `chrome2-windows`, `mozilla1-windows`. Di HP: `browser1-android`, atau `webapp1-android` bila dipasang di layar utama. Nama bisa diganti.
- Pemilik dan superadmin melihat semua perangkat, akun yang sedang dan pernah masuk di sana, dan kapan terakhir dipakai. Karyawan tidak.
- Ganti nama tercatat di Aktivitas.

## Desktop dan mini server

Pemasangan ini sering tidak tersambung internet. Superadmin hanya bisa bekerja saat ada koneksi, di tempat, atau lewat aplikasi kendali jarak jauh.
**TBD**: aplikasi yang dipakai dan cara pemilik mengizinkannya tiap kali.

## Di kontrak

Disebutkan bahwa: pengembang punya akses dukungan; untuk apa saja; data apa yang dikirim ke layanan error; dan pemilik bisa melihat semua catatannya.

## Beda dengan prototype sekarang

| | Prototype | Versi terpasang |
| --- | --- | --- |
| Wewenang | semua yang pemilik bisa, ditambah Perawatan | terbatas seperti tabel di atas |
| Masuk | username + PIN + authenticator, diperiksa di browser | sama, diperiksa di server |
| Penyimpanan PIN dan rahasia authenticator | apa adanya di browser | teracak atau terenkripsi di server |
| Reset PIN pemilik | langsung, hanya tercatat di Aktivitas | pemilik diberi tahu |
| Sesi superadmin | sampai keluar | berakhir setelah 30 menit |
| Error | dilihat di perangkat itu | terkumpul di satu tempat |
| Data penjualan dan cadangan | langsung terbuka | perlu izin pemilik |
| Daftar perangkat | hanya perangkat itu sendiri, karena datanya ada di browser | semua perangkat apotek |
| Dari jauh | tidak bisa; klien mengirim file data | bisa, selama ada koneksi |

Pemeriksaan di browser cukup untuk demo berisi data percobaan, tetapi tidak cukup untuk data apotek sungguhan.
