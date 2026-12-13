const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const eventDetail = fs.readFileSync(path.join(root, "app", "bazar", "[id].tsx"), "utf8");
const repo = fs.readFileSync(path.join(root, "src", "data", "repo.ts"), "utf8");
const tenantFee = fs.readFileSync(path.join(root, "src", "data", "tenantFee.ts"), "utf8");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

assert(eventDetail.includes('Row label="Total pembeli event"'), "UI harus menampilkan total pembeli event.");
assert(eventDetail.includes('Row label="Pembeli per tenant"'), "UI harus menampilkan pembeli per tenant.");
assert(eventDetail.includes('Row label="Total transaksi event"'), "UI harus menampilkan total transaksi event.");
assert(eventDetail.includes("Budget jajan per pengunjung"), "UI harus menampilkan input/hasil budget jajan pengunjung.");
assert(eventDetail.includes("Estimasi belanja per pembeli"), "UI harus menampilkan estimasi belanja per pembeli.");
assert(eventDetail.includes("Proyeksi belanja per pembeli"), "UI harus menampilkan warning saat melebihi budget.");
assert(!eventDetail.includes('Row label="Estimasi pembeli"'), "Label lama Estimasi pembeli tidak boleh dipakai.");
assert(eventDetail.includes("STALE_CALCULATION"), "UI harus menandai analisis stale saat input berubah.");
assert(eventDetail.includes("STALE_AI_RESPONSE"), "UI harus menolak response AI yang tidak cocok dengan kalkulasi aktif.");
assert(eventDetail.includes("parseTenantFeeNumber(text)"), "Input Tenant Fee harus memakai parser desimal Tenant Fee.");
assert(tenantFee.includes("buyersPerTenant"), "Hasil kalkulasi harus menyimpan buyersPerTenant.");
assert(tenantFee.includes("budgetUtilizationRate"), "Hasil kalkulasi harus menyimpan budgetUtilizationRate.");
assert(tenantFee.includes("budgetValidationStatus"), "Hasil kalkulasi harus menyimpan budgetValidationStatus.");
assert(tenantFee.includes("tenantFeeFingerprint"), "Kalkulasi harus punya fingerprint deterministik untuk validasi AI.");

const frontendRuntime = `${eventDetail}\n${repo}\n${tenantFee}`;
assert(frontendRuntime.includes("https://api.openai.com/v1/responses"), "Pure APK sementara harus bisa memanggil OpenAI langsung.");
assert(frontendRuntime.includes("setOpenAiApiKey"), "Pure APK sementara harus bisa menyimpan API key OpenAI lokal.");
assert(frontendRuntime.includes("hasOpenAiApiKey"), "Pure APK sementara harus bisa mengecek API key lokal.");
assert(frontendRuntime.includes("AI Analysis Key"), "UI harus menampilkan input API key OpenAI.");

console.log("Tenant Fee source guard passed");
