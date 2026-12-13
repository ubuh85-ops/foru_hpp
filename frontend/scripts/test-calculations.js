const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const assert = require("assert");

const root = path.resolve(__dirname, "..");
const cache = {};

function loadTs(relPath) {
  const abs = path.join(root, relPath);
  if (cache[abs]) return cache[abs].exports;
  const source = fs.readFileSync(abs, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  cache[abs] = module;
  const localRequire = (id) => {
    if (id === "./types") return loadTs("src/data/types.ts");
    return require(id);
  };
  new Function("require", "module", "exports", output)(localRequire, module, module.exports);
  return module.exports;
}

const calc = loadTs("src/data/compute.ts");

function approx(actual, expected, message) {
  assert(Math.abs(actual - expected) < 0.0001, `${message}: expected ${expected}, got ${actual}`);
}

function finite(value, message) {
  assert(Number.isFinite(value), `${message}: expected finite, got ${value}`);
}

const ingredients = [
  { id: "coffee", nama: "Coffee", kategori: "", supplier: "", satuanBeli: "kg", jumlahBeli: 1, hargaBeli: 100000, satuanPakai: "g", nilaiKonversi: 1000, outlet: "A" },
  { id: "milk", nama: "Milk", kategori: "", supplier: "", satuanBeli: "l", jumlahBeli: 1, hargaBeli: 20000, satuanPakai: "ml", nilaiKonversi: 1000, outlet: "A" },
];
const recipe = { productId: "p1", items: [{ ingredientId: "coffee", qty: 20 }, { ingredientId: "milk", qty: 100 }] };
const product = { id: "p1", nama: "Latte", kategori: "Coffee", prices: { A: { available: true, hargaJual: 25000, targetFoodCost: 30, targetMargin: 70 } } };
const fixedOverhead = {
  outlet: "A",
  sewa: 0, gaji: 0, listrik: 0, air: 0, internet: 0, marketing: 0, lain: 0,
  targetSalesPerMonth: 1000,
  costs: [
    { id: "sewa", nama: "Sewa", nominal: 2000000, periode: "monthly", calculationType: "FIXED", isActive: true },
  ],
};
const mixedOverhead = {
  ...fixedOverhead,
  costs: [
    { id: "sewa", nama: "Sewa", nominal: 2000000, periode: "monthly", calculationType: "FIXED", isActive: true },
    { id: "rent-share", nama: "Bagi hasil", nominal: 0, periode: "monthly", calculationType: "PERCENTAGE_OF_REVENUE", percentage: 10, isActive: true },
  ],
  projectedRevenue: 25000000,
  targetMonthlyProfit: 3000000,
  totalInitialInvestment: 50000000,
};

const recipeCost = calc.recipeHPP(recipe, ingredients);
approx(recipeCost, 4000, "1 HPP hanya bahan tanpa overhead");
approx(calc.recipeHPP({ productId: "p", items: [{ ingredientId: "coffee", qty: 20 }] }, ingredients), 2000, "2 HPP bahan parsial");
approx(calc.foodCostPct(recipeCost, 25000), 16, "3 Food Cost");
approx(calc.marginPct(recipeCost, 25000), 84, "3 Gross Margin");
approx(calc.totalOperationalCost(fixedOverhead, 25000000), 2000000, "4 Fixed operational cost");

const mixedBreakdown = calc.operationalCostBreakdown(mixedOverhead, 25000000);
approx(mixedBreakdown.percentageCost, 2500000, "5 Percentage operational cost");
approx(mixedBreakdown.totalCost, 4500000, "6 Fixed + percentage operational cost");

const positive = calc.outletProfitAnalysis({ projectedRevenue: 25000000, averageFoodCostPercentage: 16, overhead: mixedOverhead, totalInitialInvestment: 50000000 });
assert(positive.netProfit > 0, "7 Net profit positif");
const negative = calc.outletProfitAnalysis({ projectedRevenue: 2000000, averageFoodCostPercentage: 110, overhead: mixedOverhead, totalInitialInvestment: 50000000 });
assert(negative.netProfit < 0, "8 Net profit negatif");
assert(positive.breakEvenRevenue > 0, "9 BEP valid");

const invalidBep = calc.outletProfitAnalysis({
  projectedRevenue: 1000000,
  averageFoodCostPercentage: 95,
  overhead: { ...mixedOverhead, costs: [{ id: "pct", nama: "Pct", nominal: 0, periode: "monthly", calculationType: "PERCENTAGE_OF_REVENUE", percentage: 10, isActive: true }] },
});
assert.strictEqual(invalidBep.breakEvenRevenue, null, "10 BEP tidak valid saat contribution margin <= 0");
assert(positive.targetRevenue >= positive.breakEvenRevenue, "11 Target omzet tidak di bawah BEP");
assert(positive.roi !== null, "12 ROI dengan investasi valid");
assert.strictEqual(calc.outletProfitAnalysis({ projectedRevenue: 25000000, averageFoodCostPercentage: 16, overhead: mixedOverhead }).roi, null, "13 ROI investasi kosong");
assert(positive.paybackPeriodMonths !== null, "14 Payback laba positif");
assert.strictEqual(negative.paybackPeriodMonths, null, "15 Payback laba negatif");
approx(calc.overheadPerProduct(fixedOverhead, 25000000), 2000, "16 Alokasi overhead per unit");
approx(calc.overheadPerProduct({ ...fixedOverhead, targetSalesPerMonth: 0 }, 25000000), 0, "17 Estimasi penjualan nol");

const metrics = calc.computeProductMetrics(product, "A", recipe, ingredients, mixedOverhead, 25000000);
approx(metrics.hpp, recipeCost, "18 Produk legacy tidak menambah overhead ke HPP");
assert(metrics.estimatedFullCost > metrics.recipeCost, "18 Estimated full cost tetap tersedia");

for (const value of [metrics.hpp, metrics.foodCost, metrics.grossMargin, metrics.netMargin, positive.breakEvenRevenue || 0, positive.targetRevenue]) {
  finite(value, "19 Tidak ada NaN/Infinity");
}
assert.strictEqual(metrics.grossMargin, metrics.netMargin, "Final margin excludes overhead");
approx(metrics.netProfit, 21000, "Final product profit excludes overhead");
approx(calc.profitPreview(25000, recipeCost, mixedOverhead).netProfit, 21000, "Preview excludes overhead");
approx(positive.netProfit, 21000000, "Outlet final profit excludes overhead");

const outlets = ["A", "B"];
const globalLeader = {
  id: "g1",
  name: "Gaji leader",
  category: "LEADER_SALARY",
  amount: 3000000,
  period: "MONTHLY",
  allocationMethod: "EQUAL",
  isActive: true,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};
const globalCustom = {
  ...globalLeader,
  id: "g2",
  name: "Admin pusat",
  allocationMethod: "CUSTOM",
  allocations: { A: 1800000, B: 1200000 },
};
const invalidCustom = { ...globalCustom, allocations: { A: 1000000, B: 1000000 } };
const activeInstallment = {
  id: "g3",
  name: "Cicilan mesin",
  category: "ASSET_INSTALLMENT",
  amount: 0,
  installmentAmount: 1000000,
  totalInstallments: 12,
  paidInstallments: 4,
  period: "MONTHLY",
  allocationMethod: "EQUAL",
  isActive: true,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};
const doneInstallment = { ...activeInstallment, id: "g4", paidInstallments: 12 };

assert.strictEqual(calc.validateGlobalCostAllocation(globalLeader, outlets), null, "21 Membuat biaya global valid");
approx(calc.allocatedGlobalCostForOutlet([globalLeader], "A", outlets), 1500000, "22 Bagi rata ke semua outlet");
approx(calc.allocatedGlobalCostForOutlet([globalCustom], "A", outlets), 1800000, "23 Alokasi custom");
assert(calc.validateGlobalCostAllocation(invalidCustom, outlets), "24 Menolak custom allocation yang tidak sesuai");
approx(calc.globalCostMonthlyAmount(activeInstallment), 1000000, "25 Cicilan aktif masuk bulanan");
approx(calc.globalCostMonthlyAmount(doneInstallment), 0, "26 Cicilan selesai tidak dihitung");

const allocatedGlobal = calc.allocatedGlobalCostForOutlet([globalLeader], "A", outlets);
const withGlobal = calc.outletProfitAnalysis({ projectedRevenue: 25000000, averageFoodCostPercentage: 16, overhead: fixedOverhead, extraFixedOperationalCost: allocatedGlobal });
approx(withGlobal.operationalCost, 2000000, "Global does not increase outlet operating cost");
const withoutGlobal = calc.outletProfitAnalysis({ projectedRevenue: 25000000, averageFoodCostPercentage: 16, overhead: fixedOverhead });
for (const key of ['netProfit', 'netMargin', 'breakEvenRevenue', 'targetRevenue', 'roi', 'paybackPeriodMonths']) {
  assert.strictEqual(withGlobal[key], withoutGlobal[key], `${key} unaffected by global allocation`);
}
const businessWithGlobal = calc.businessOperationalSummary([globalLeader, activeInstallment], 2000000, 25000000, 4000000);
const businessWithoutGlobal = calc.businessOperationalSummary([], 2000000, 25000000, 4000000);
approx(businessWithGlobal.estimatedBusinessNetProfit, 21000000, "Final profit uses only direct HPP");
assert.strictEqual(businessWithGlobal.estimatedBusinessNetProfit, businessWithoutGlobal.estimatedBusinessNetProfit);
assert(businessWithGlobal.totalGlobalCost > 0, "Global cost still recorded separately");
approx(calc.recipeHPP(recipe, ingredients), recipeCost, "HPP unchanged");

console.log("Calculation tests passed");
