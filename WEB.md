# FORU HPP Web

Versi web melanjutkan source Expo Android yang sama. Navigasi sidebar tersedia mulai lebar 1000 px; layar kecil memakai tab. Bahan, produk, resep, harga platform, simulasi, biaya outlet/global, bazar dan Tenant Fee menggunakan perhitungan yang sudah ada. SOP tidak diaktifkan kembali.

## Menjalankan

Dari folder `frontend`:

```powershell
npm run build:web
npm run serve:web
```

Buka http://localhost:8088. Build ada di `outputs/foru-hpp-web/web` pada root workspace. Untuk pengembangan gunakan `npm run web`.

Tanpa `EXPO_PUBLIC_API_URL`, data disimpan di browser pada alamat yang digunakan. Data APK tidak otomatis tersinkron. Export backup JSON dari APK lalu buka **Laporan & backup → Import Backup** di web. Import mengganti data setelah konfirmasi. Download backup secara berkala sebelum menghapus data browser atau mengganti alamat aplikasi.

CSV laporan/bahan dan backup JSON diunduh sebagai file. Impor memakai pemilih file browser. Dialog konfirmasi tersedia untuk simpan, hapus, impor dan reset. Web tidak menyimpan API key OpenAI; AI Analysis web memerlukan implementasi backend dan belum diaktifkan. Perhitungan Tenant Fee tetap berfungsi.

Dengan konfigurasi backend, perilaku data mengikuti mode remote existing; harga platform offline memerlukan mode lokal. Server preview hanya mendengarkan localhost dan bukan server produksi.

## Validasi

```powershell
npx tsc --noEmit
npm run test:calc
npm run test:operations
npm run test:tenant-fee
npm run test:web
```
