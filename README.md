# BAYZ

Butuh Node.js 22.13 ke atas. Tidak perlu `npm install`.

    node server.js      # buka http://localhost:3000
    python3 test.py     # uji alur (opsional)

## Pertama kali
1. Saat start pertama, password `superadmin` dan `adminstok` dicetak SEKALI di terminal. Simpan, lalu ganti di menu Akun.
2. Login superadmin > Akun > Pengaturan: unggah gambar QRIS, ubah benefit paket, atur lama kunci stok (default 30 menit).
3. Menu Produk: atur stok, harga, harga reseller. Menu User: jadikan akun sebagai reseller.

## Status pesanan
menunggu_bayar -> antrean (bukti terkirim) -> diproses (di-ACC, struk terbit) -> selesai (ZIP diunggah). Atau ditolak / kadaluarsa: stok, saldo, dan voucher dikembalikan.

## Online
- Pakai VPS atau hosting yang mendukung Node.js dan penyimpanan permanen (bukan hosting statis/serverless).
- Wajib HTTPS, lalu jalankan dengan `SECURE_COOKIE=1`.
- Backup folder `data/` (database dan file) secara rutin.
- Link download `/d/...` yang dikirim via WhatsApp bisa dibuka siapa saja yang memegang link.
- Di belakang reverse proxy, batas percobaan login dihitung per username (IP terlihat sama).

## Notifikasi WhatsApp (Fonnte)
1. Daftar di fonnte.com, hubungkan nomor WA pengirim (scan QR), salin token device.
2. Super Admin > Pengaturan: isi nomor WA admin, API Key (token), dan alamat website.
3. Jika gagal, pesanan tetap diproses dan status "WA gagal" tampil di dashboard admin.
