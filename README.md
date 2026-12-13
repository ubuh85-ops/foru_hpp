# FORU HPP

## Harga Platform (Offline)

Buka **Produk → Edit Produk → Harga Platform** untuk mengatur fee, simulasi promo, dan menerapkan rekomendasi harga produk. Simpan produk baru terlebih dahulu. Fitur SOP sudah dihapus.

Perubahan resep/bahan menghitung ulang rekomendasi tanpa otomatis mengganti harga jual. Backup versi 3 menyertakan platform, harga, dan audit; backup lama tetap dapat diimpor. Data SOP dari backup lama dipertahankan sebagai data pasif. Detail ada di [PLATFORM_PRICING_IMPLEMENTATION.md](PLATFORM_PRICING_IMPLEMENTATION.md).

Tes fitur: jalankan `npm run test:operations` dari `frontend`.

FORU HPP sekarang bisa jalan dalam dua mode:

- Pure APK/offline: kosongkan `frontend/.env`, data tersimpan di HP.
- Online MVP: isi `EXPO_PUBLIC_API_URL`, data tersimpan di backend FastAPI + PostgreSQL.

Untuk APK siap pakai tanpa backend, gunakan mode pure APK/offline.

## Build APK Pure Offline

Pastikan `frontend/.env` kosong atau tidak berisi `EXPO_PUBLIC_API_URL`.

```powershell
cd "C:\Users\sbh\Documents\Codex\2026-06-02\review-code-berikut\work\app\frontend"
yarn install
cd android
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"
$env:PATH="$env:JAVA_HOME\bin;$env:PATH"
.\gradlew.bat assembleDebug -PreactNativeArchitectures=arm64-v8a -PnewArchEnabled=false
```

APK debug ada di:

```text
frontend\android\app\build\outputs\apk\debug\app-debug.apk
```

## AI Analysis

Untuk versi sementara, AI Analysis bisa berjalan di pure APK/offline dengan model BYOK (Bring Your Own Key):

- User mengisi OpenAI API key di tab `Tenant Fee`.
- Key disimpan lokal di SecureStore perangkat.
- Key tidak masuk source code, `.env`, Git, atau APK build.
- Aplikasi mengirim snapshot kalkulasi final ke OpenAI dari perangkat.
- OpenAI hanya memberi analisis, rekomendasi, risiko, dan poin negosiasi.
- Tidak ada teks WhatsApp dari OpenAI.

Jika nanti ingin mode produksi yang lebih aman, AI Analysis bisa dipindah ke backend agar API key hanya disimpan di server.

## Jalankan Online di Lokal

1. Nyalakan PostgreSQL:

```powershell
docker compose up -d postgres
```

2. Siapkan backend:

```powershell
cd backend
copy .env.example .env
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn server:app --host 0.0.0.0 --port 8000 --reload
```

Jika memakai `docker-compose.yml` bawaan, Postgres expose ke port host `5433`, jadi isi `backend/.env`:

```env
DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5433/foru_hpp
```

3. Tes API:

```powershell
Invoke-WebRequest -UseBasicParsing http://localhost:8000/api/
```

4. Isi `frontend/.env`.

Untuk emulator Android Studio:

```env
EXPO_PUBLIC_API_URL=http://10.0.2.2:8000/api
```

Untuk HP fisik satu Wi-Fi dengan PC, ganti dengan IP PC:

```env
EXPO_PUBLIC_API_URL=http://192.168.x.x:8000/api
```

5. Jalankan app:

```powershell
cd ..\frontend
yarn start
```

## Build APK Online

Pastikan `frontend/.env` berisi URL backend yang bisa diakses HP. Untuk APK yang dipakai di HP luar jaringan lokal, backend harus dipasang di server/domain publik.

```powershell
cd frontend\android
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"
.\gradlew.bat assembleDebug -PreactNativeArchitectures=arm64-v8a
```

APK debug biasanya ada di:

```text
frontend\android\app\build\outputs\apk\debug\app-debug.apk
```

## Catatan MVP

- MVP ini belum memakai login/user account.
- Cocok untuk satu bisnis/satu database dulu.
- Data online memakai API saat `EXPO_PUBLIC_API_URL` diisi.
- Kalau API mati, app online akan menampilkan error dari request. Kosongkan env untuk mode offline.

## Event Tenant Fee Calculator

Fitur Tenant Fee ada di `Bazar/Event -> Detail Event -> Tenant Fee`.

- Pada mode pure APK, kalkulasi finansial utama dihitung lokal di perangkat.
- Product mix Bazar/Event dipakai sebagai sumber AOV dan HPP. Jika product mix belum valid, pakai manual override dengan alasan.
- Hasil menyimpan `productMixSnapshot` dan `formulaVersion` agar kalkulasi historis tidak berubah saat master produk berubah.
- Skenario Tenant Fee ikut masuk export/import database aplikasi.
