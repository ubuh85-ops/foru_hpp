# Harga Platform — APK Offline

Fitur tersedia langsung di Produk → Edit Produk → Harga Platform. Produk baru harus disimpan dahulu. Perhitungan dan penyimpanan berjalan lokal tanpa login atau backend. Simpan perubahan detail produk sebelum memakai harga outlet sebagai pembanding.

Fitur SOP, generator, editor, publikasi, versi, dan halaman Crew telah dihapus sesuai permintaan pengguna. Payload SOP pada backup lama hanya dipertahankan untuk kompatibilitas, tanpa akses fitur aktif.

## Perhitungan harga

Semua persentase memakai skala 0–100. Tidak ada tarif platform bawaan: masukkan tarif sesuai kontrak sendiri.

Komisi dan fee tambahan dikenakan atas harga daftar sebelum diskon. Promo merchant = harga × diskon pelanggan × porsi pendanaan merchant. Customer Pays = harga setelah diskon penuh. Net Revenue = harga − komisi − fee tambahan − bagian promo merchant. Profit = Net Revenue − HPP − kemasan tambahan. Margin = Profit / Net Revenue.

**Kemasan tambahan hanya biaya yang belum masuk Recipe Master**, agar cup/lid yang sudah masuk HPP tidak dihitung dua kali.

- Minimum Safe Price: margin minimum konfigurasi, tanpa campaign.
- Recommended Price: target margin konfigurasi, tanpa campaign.
- Promo Safe Price: target margin setelah campaign yang dikonfigurasi.
- Seluruh rekomendasi dibulatkan **ke atas** ke kelipatan konfigurasi, agar target tidak terlewati ke bawah.
- Fee dan promo yang menghabiskan seluruh pendapatan, target margin 100%, angka tidak valid, serta HPP kosong ditolak.
- Simulator dan perbandingan harga memakai campaign konfigurasi masing-masing platform. Harga normal dapat berada di bawah target jika promo diaktifkan; gunakan promo-safe untuk campaign tersebut.
- Perubahan bahan/resep atau fee menghitung ulang rekomendasi dan menandai perlu review. Harga yang disetujui tetap sama sampai Owner mengonfirmasi Apply.
- Harga platform disimpan terpisah dari harga outlet existing. Tidak ada integrasi POS/platform eksternal.

## Penyimpanan dan pengujian

Penyimpanan lokal memakai mutasi berurutan dan potongan data agar backup besar tetap terbaca. Backup versi 1/2/3 dapat diimpor. Backup baru tanpa payload SOP juga valid. Impor mengganti database lokal; reset menghapus data lokal.

Jalankan `npm run test:operations` untuk 20 pengujian rumus, rekomendasi, penerapan harga, perubahan master, penyimpanan, dan kompatibilitas backup.
