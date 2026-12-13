import {
  CostPeriod,
  GlobalOperationalCost,
  getPricing,
  Ingredient,
  OperationalCost,
  Outlet,
  Overhead,
  PricingProfileId,
  Product,
  ProductOutletPricing,
  Recipe,
  RecipeItem,
  RoundPriceTo,
} from "./types";

export const KPI_THRESHOLDS = {
  foodCost: { good: 35, warning: 45 },
  grossMargin: { good: 60, warning: 45 },
  netMargin: { good: 20, warning: 10 },
};

export const PRICING_PROFILES: { id: PricingProfileId; label: string; targetFoodCost: number }[] = [
  { id: "warung", label: "Warung", targetFoodCost: 40 },
  { id: "cafe", label: "Cafe", targetFoodCost: 35 },
  { id: "coffee_shop", label: "Coffee Shop", targetFoodCost: 30 },
  { id: "premium_cafe", label: "Premium Cafe", targetFoodCost: 27 },
  { id: "restaurant", label: "Restaurant", targetFoodCost: 30 },
  { id: "premium_restaurant", label: "Premium Restaurant", targetFoodCost: 25 },
  { id: "custom", label: "Custom", targetFoodCost: 30 },
];

export const SMART_PRICE_TIERS = [
  { id: "cheap", label: "Murah", targetGrossMargin: 45, targetNetMargin: 10 },
  { id: "recommended", label: "Sedang", targetGrossMargin: 55, targetNetMargin: 15 },
  { id: "premium", label: "Eksklusif", targetGrossMargin: 65, targetNetMargin: 20 },
] as const;

function cleanNumber(value: number | undefined | null): number {
  return typeof value === "number" && isFinite(value) ? value : 0;
}

export function costPerUnit(ing: Ingredient): number {
  const hargaBeli = Math.max(0, cleanNumber(ing.hargaBeli));
  const denom = Math.max(0, cleanNumber(ing.jumlahBeli)) * Math.max(0, cleanNumber(ing.nilaiKonversi));
  if (denom <= 0) return 0;
  return hargaBeli / denom;
}

export type RecipeHPPOptions = {
  products?: Product[];
  recipes?: Recipe[];
  currentProductId?: string;
  visitedProductIds?: Set<string>;
};

function isProductRecipeItem(item: RecipeItem): boolean {
  return item.type === "product";
}

export function recipeHPP(recipe: Recipe | undefined, ingredients: Ingredient[], options: RecipeHPPOptions = {}): number {
  if (!recipe) return 0;
  const map = new Map(ingredients.map((i) => [i.id, i]));
  const products = options.products || [];
  const recipes = options.recipes || [];
  const currentProductId = options.currentProductId || recipe.productId;
  const visitedProductIds = new Set(options.visitedProductIds || []);
  if (currentProductId) visitedProductIds.add(currentProductId);
  let total = 0;
  for (const item of recipe.items) {
    const qty = Math.max(0, cleanNumber(item.qty));
    if (isProductRecipeItem(item)) {
      const productId = item.ingredientId;
      if (!productId || visitedProductIds.has(productId)) continue;
      if (!products.find((p) => p.id === productId)) continue;
      const productRecipe = recipes.find((r) => r.productId === productId);
      const productCost = recipeHPP(productRecipe, ingredients, {
        products,
        recipes,
        currentProductId: productId,
        visitedProductIds,
      });
      total += productCost * qty;
      continue;
    }
    const ing = map.get(item.ingredientId);
    if (ing) total += costPerUnit(ing) * qty;
  }
  return total;
}

export function foodCostPct(recipeCost: number, hargaJual: number): number {
  if (hargaJual <= 0) return 0;
  return (Math.max(0, recipeCost) / hargaJual) * 100;
}

export function grossProfit(recipeCost: number, hargaJual: number): number {
  return hargaJual - Math.max(0, recipeCost);
}

export function marginPct(cost: number, hargaJual: number): number {
  if (hargaJual <= 0) return 0;
  return ((hargaJual - Math.max(0, cost)) / hargaJual) * 100;
}

export function idealPriceByFoodCost(recipeCost: number, targetFoodCostPct: number): number {
  if (targetFoodCostPct <= 0) return 0;
  return Math.max(0, recipeCost) / (targetFoodCostPct / 100);
}

export function idealPriceByMargin(cost: number, targetMarginPct: number): number {
  const m = targetMarginPct / 100;
  if (m >= 1) return 0;
  return Math.max(0, cost) / (1 - m);
}

export function monthlyCost(nominal: number, period: CostPeriod): number {
  if (nominal <= 0) return 0;
  if (period === "daily") return nominal * 30;
  if (period === "weekly") return nominal * 4.345;
  if (period === "yearly") return nominal / 12;
  return nominal;
}

function costAmount(item: OperationalCost): number {
  return Math.max(0, cleanNumber(item.amount ?? item.nominal));
}

function costPeriod(item: OperationalCost): CostPeriod {
  return item.period ?? item.periode ?? "monthly";
}

function isActiveCost(item: OperationalCost): boolean {
  return item.isActive !== false;
}

export function operationalCostBreakdown(overhead: Overhead | null, projectedRevenue: number = 0) {
  if (!overhead) {
    return { fixedCost: 0, percentageRate: 0, percentageCost: 0, totalCost: 0 };
  }

  if (overhead.costs?.length) {
    let fixedCost = 0;
    let percentageRate = 0;
    for (const item of overhead.costs.filter(isActiveCost)) {
      if (item.calculationType === "PERCENTAGE_OF_REVENUE") {
        percentageRate += Math.max(0, Math.min(100, cleanNumber(item.percentage)));
      } else {
        fixedCost += monthlyCost(costAmount(item), costPeriod(item));
      }
    }
    const percentageCost = Math.max(0, projectedRevenue) * percentageRate / 100;
    return { fixedCost, percentageRate, percentageCost, totalCost: fixedCost + percentageCost };
  }

  const fixedCost = overhead.sewa + overhead.gaji + overhead.listrik + overhead.air +
    overhead.internet + overhead.marketing + overhead.lain;
  return { fixedCost, percentageRate: 0, percentageCost: 0, totalCost: fixedCost };
}

export function totalOperationalCost(overhead: Overhead | null, projectedRevenue: number = 0): number {
  return operationalCostBreakdown(overhead, projectedRevenue).totalCost;
}

export function globalCostMonthlyAmount(cost: GlobalOperationalCost): number {
  if (!cost.isActive) return 0;
  if (cost.category === "ASSET_INSTALLMENT") {
    const total = Math.max(0, cleanNumber(cost.totalInstallments));
    const paid = Math.max(0, cleanNumber(cost.paidInstallments));
    const remaining = Math.max(0, total - paid);
    if (remaining <= 0) return 0;
    return Math.max(0, cleanNumber(cost.installmentAmount || cost.amount));
  }
  if (cost.period === "ONE_TIME") return 0;
  return Math.max(0, cleanNumber(cost.amount));
}

export function globalCostRemainingInstallments(cost: GlobalOperationalCost): number {
  return Math.max(0, cleanNumber(cost.totalInstallments) - cleanNumber(cost.paidInstallments));
}

export function globalCostRemainingAmount(cost: GlobalOperationalCost): number {
  return globalCostRemainingInstallments(cost) * Math.max(0, cleanNumber(cost.installmentAmount || cost.amount));
}

export function allocatedGlobalCostForOutlet(costs: GlobalOperationalCost[], outlet: Outlet, activeOutlets: Outlet[]): number {
  const outlets = activeOutlets.filter(Boolean);
  return costs.reduce((sum, cost) => {
    const monthly = globalCostMonthlyAmount(cost);
    if (monthly <= 0 || cost.allocationMethod === "UNALLOCATED") return sum;
    if (cost.allocationMethod === "CUSTOM") {
      return sum + Math.max(0, cleanNumber(cost.allocations?.[outlet]));
    }
    if (!outlets.includes(outlet) || outlets.length <= 0) return sum;
    return sum + monthly / outlets.length;
  }, 0);
}

export function validateGlobalCostAllocation(cost: GlobalOperationalCost, activeOutlets: Outlet[]): string | null {
  if (!cost.name.trim()) return "Nama biaya wajib diisi";
  if (cost.category === "ASSET_INSTALLMENT") {
    if ((cost.installmentAmount || 0) <= 0) return "Nilai cicilan harus lebih dari 0";
    if ((cost.totalInstallments || 0) <= 0) return "Jumlah cicilan harus lebih dari 0";
  } else if ((cost.amount || 0) <= 0) {
    return "Nominal harus lebih dari 0";
  }
  if (cost.allocationMethod === "UNALLOCATED") return null;
  if (activeOutlets.length <= 0) return "Minimal satu outlet aktif diperlukan";
  if (cost.allocationMethod === "CUSTOM") {
    const total = activeOutlets.reduce((sum, outlet) => sum + Math.max(0, cleanNumber(cost.allocations?.[outlet])), 0);
    if (Math.round(total) !== Math.round(globalCostMonthlyAmount(cost))) return "Total alokasi custom harus sama dengan nominal biaya global";
  }
  return null;
}

export function businessOperationalSummary(costs: GlobalOperationalCost[], outletOperationalCost: number, projectedRevenue: number, estimatedCOGS: number) {
  const totalGlobalCost = costs.reduce((sum, cost) => sum + globalCostMonthlyAmount(cost), 0);
  const totalOperationalCostValue = Math.max(0, outletOperationalCost) + totalGlobalCost;
  return {
    totalOutletOperationalCost: Math.max(0, outletOperationalCost),
    totalGlobalCost,
    totalOperationalCost: totalOperationalCostValue,
    estimatedBusinessNetProfit: Math.max(0, projectedRevenue) - Math.max(0, estimatedCOGS) ,
  };
}

export function getRoundPriceTo(overhead: Overhead | null): RoundPriceTo {
  return overhead?.roundPriceTo ?? 500;
}

export function getProfileTargetFoodCost(overhead: Overhead | null): number {
  if (!overhead) return 30;
  if (overhead.pricingProfile === "custom") return overhead.customTargetFoodCost || 30;
  return PRICING_PROFILES.find((profile) => profile.id === overhead.pricingProfile)?.targetFoodCost || 30;
}

export function roundPrice(value: number, step: RoundPriceTo): number {
  if (!isFinite(value) || value <= 0) return 0;
  if (step <= 0) return value;
  return Math.ceil(value / step) * step;
}

export function overheadPerProduct(overhead: Overhead | null, projectedRevenue: number = 0): number {
  if (!overhead) return 0;
  if (overhead.allocationMethod === "manual") return Math.max(0, overhead.manualOverheadPerProduct || 0);
  if (overhead.targetSalesPerMonth <= 0) return 0;
  return operationalCostBreakdown(overhead, projectedRevenue).fixedCost / overhead.targetSalesPerMonth;
}

export function estimatedFullCostPerUnit(recipeCost: number, overhead: Overhead | null, sellingPrice: number = 0, projectedRevenue: number = 0): number {
  const breakdown = operationalCostBreakdown(overhead, projectedRevenue);
  const allocatedFixed = overheadPerProduct(overhead, projectedRevenue);
  const percentageCostPerUnit = Math.max(0, sellingPrice) * breakdown.percentageRate / 100;
  return Math.max(0, recipeCost) + allocatedFixed + percentageCostPerUnit;
}

export function priceByTargetFoodCost(recipeCost: number, targetFoodCostPct: number, roundStep: RoundPriceTo): number {
  return roundPrice(idealPriceByFoodCost(recipeCost, targetFoodCostPct), roundStep);
}

export function smartPricingRecommendations(recipeCost: number, estimatedCost: number, roundStep: RoundPriceTo) {
  return SMART_PRICE_TIERS.map((tier) => ({
    ...tier,
    grossPrice: roundPrice(idealPriceByMargin(recipeCost, tier.targetGrossMargin), roundStep),
    netPrice: roundPrice(idealPriceByMargin(estimatedCost, tier.targetNetMargin), roundStep),
  }));
}

export function profitPreview(hargaJual: number, recipeCost: number, overhead: Overhead | null, projectedRevenue: number = 0) {
  const estimatedCost = estimatedFullCostPerUnit(recipeCost, overhead, hargaJual, projectedRevenue);
  const grossProfitPerUnit = grossProfit(recipeCost, hargaJual);
  const netProfitPerUnit = hargaJual - recipeCost;
  return {
    hargaJual,
    recipeCost,
    overheadPerUnit: Math.max(0, estimatedCost - recipeCost),
    estimatedFullCost: estimatedCost,
    grossProfit: grossProfitPerUnit,
    grossMargin: marginPct(recipeCost, hargaJual),
    netProfit: netProfitPerUnit,
    foodCost: foodCostPct(recipeCost, hargaJual),
    netMargin: marginPct(recipeCost, hargaJual),
    status: marginStatus(marginPct(recipeCost, hargaJual)),
  };
}

export function outletProfitAnalysis(input: {
  projectedRevenue: number;
  averageFoodCostPercentage: number;
  overhead: Overhead | null;
  targetMonthlyProfit?: number;
  totalInitialInvestment?: number;
  userTargetRevenue?: number;
  extraFixedOperationalCost?: number;
}) {
  const projectedRevenue = Math.max(0, input.projectedRevenue);
  const averageFoodCostPercentage = Math.max(0, input.averageFoodCostPercentage);
  const rawBreakdown = operationalCostBreakdown(input.overhead, projectedRevenue);
  const extraFixedOperationalCost = Math.max(0, cleanNumber(input.extraFixedOperationalCost));
  // Global allocations are informational and never reduce outlet profit or margin.
  const breakdown = rawBreakdown;
  const estimatedCOGS = projectedRevenue * averageFoodCostPercentage / 100;
  const grossProfitOutlet = projectedRevenue - estimatedCOGS;
  const netProfit = projectedRevenue - estimatedCOGS;
  const operatingProfit = netProfit - breakdown.totalCost;
  const netMargin = projectedRevenue > 0 ? (netProfit / projectedRevenue) * 100 : 0;
  const variableCostRatio = averageFoodCostPercentage + breakdown.percentageRate;
  const contributionMarginRatio = 1 - variableCostRatio / 100;
  const breakEvenRevenue = contributionMarginRatio > 0 ? breakdown.fixedCost / contributionMarginRatio : null;
  const safeTargetRevenue = breakEvenRevenue == null ? null : breakEvenRevenue * 1.2;
  const targetMonthlyProfit = Math.max(0, cleanNumber(input.targetMonthlyProfit));
  const profitTargetRevenue = contributionMarginRatio > 0 ? (breakdown.fixedCost + targetMonthlyProfit) / contributionMarginRatio : null;
  const targetRevenue = Math.max(
    cleanNumber(breakEvenRevenue),
    cleanNumber(safeTargetRevenue),
    cleanNumber(profitTargetRevenue),
    Math.max(0, cleanNumber(input.userTargetRevenue)),
  );
  const totalInitialInvestment = Math.max(0, cleanNumber(input.totalInitialInvestment));
  const annualNetProfit = operatingProfit * 12;
  const roi = totalInitialInvestment > 0 ? annualNetProfit / totalInitialInvestment * 100 : null;
  const paybackPeriodMonths = totalInitialInvestment > 0 && operatingProfit > 0 ? totalInitialInvestment / operatingProfit : null;

  return {
    projectedRevenue,
    estimatedCOGS,
    grossProfitOutlet,
    netProfit,
    netMargin,
    variableCostRatio,
    contributionMarginRatio,
    breakEvenRevenue,
    targetRevenue,
    safeTargetRevenue,
    roi,
    paybackPeriodMonths,
    operationalCost: breakdown.totalCost,
    fixedOperationalCost: breakdown.fixedCost,
    percentageOperationalCost: breakdown.percentageCost,
    percentageOperationalRate: breakdown.percentageRate,
    extraFixedOperationalCost,
    cogsIsAverageEstimate: true,
  };
}

export function kpiStatus(kind: "foodCost" | "grossMargin" | "netMargin", value: number): "good" | "warning" | "danger" {
  const t = KPI_THRESHOLDS[kind];
  if (kind === "foodCost") {
    if (value <= t.good) return "good";
    if (value <= t.warning) return "warning";
    return "danger";
  }
  if (value >= t.good) return "good";
  if (value >= t.warning) return "warning";
  return "danger";
}

export function outletHealthScore(input: {
  averageFoodCost: number;
  grossMargin: number;
  netMargin: number;
  recipeCompleteness: number;
  breakEvenRevenue: number | null;
  targetRevenue: number;
  hasOperationalCost: boolean;
  hasInvestment: boolean;
}) {
  let score = 0;
  const reasons: string[] = [];

  if (input.averageFoodCost <= 35) score += 25;
  else if (input.averageFoodCost <= 45) { score += 15; reasons.push("Food Cost perlu dipantau"); }
  else reasons.push("Food Cost di atas 45%");

  if (input.grossMargin >= 60) score += 20;
  else if (input.grossMargin >= 45) { score += 12; reasons.push("Gross Margin belum optimal"); }
  else reasons.push("Gross Margin di bawah 45%");

  if (input.netMargin >= 20) score += 25;
  else if (input.netMargin >= 10) { score += 14; reasons.push("Net Margin masih tipis"); }
  else reasons.push("Net Margin di bawah 10%");

  score += Math.round(Math.max(0, Math.min(1, input.recipeCompleteness)) * 10);
  if (input.recipeCompleteness < 1) reasons.push("Masih ada produk tanpa resep");

  if (input.breakEvenRevenue != null && input.targetRevenue >= input.breakEvenRevenue * 1.2) score += 10;
  else if (input.breakEvenRevenue != null && input.targetRevenue >= input.breakEvenRevenue) { score += 5; reasons.push("Target omzet masih terlalu dekat dengan BEP"); }
  else reasons.push("BEP belum valid atau target omzet kurang aman");

  if (input.hasOperationalCost && input.hasInvestment) score += 10;
  else if (input.hasOperationalCost || input.hasInvestment) { score += 5; reasons.push("Data investasi atau biaya operasional belum lengkap"); }
  else reasons.push("Data operasional dan investasi belum lengkap");

  return {
    score: Math.max(0, Math.min(100, score)),
    status: score >= 85 ? "Sangat Sehat" : score >= 70 ? "Perlu Dipantau" : score >= 50 ? "Perlu Perbaikan" : "Berisiko",
    reasons: reasons.slice(0, 3),
  };
}

export function marginStatus(margin: number): "green" | "yellow" | "red" {
  if (margin >= 60) return "green";
  if (margin >= 40) return "yellow";
  return "red";
}

export type ProductMetrics = {
  product: Product;
  pricing: ProductOutletPricing;
  recipeCost: number;
  hppBahan: number;
  overhead: number;
  estimatedFullCost: number;
  finalHpp: number;
  hpp: number;
  foodCost: number;
  grossProfit: number;
  grossMargin: number;
  profit: number;
  margin: number;
  idealPrice: number;
  contributionMargin: number;
  netProfit: number;
  netMargin: number;
};

export function computeProductMetrics(
  product: Product,
  outlet: Outlet,
  recipe: Recipe | undefined,
  ingredients: Ingredient[],
  overhead: Overhead | null,
  projectedRevenue: number = 0,
  products: Product[] = [],
  recipes: Recipe[] = [],
): ProductMetrics {
  const pricing = getPricing(product, outlet);
  const recipeCost = recipeHPP(recipe, ingredients, { products, recipes, currentProductId: product.id });
  const oh = overheadPerProduct(overhead, projectedRevenue);
  const fullCost = estimatedFullCostPerUnit(recipeCost, overhead, pricing.hargaJual, projectedRevenue);
  const fc = foodCostPct(recipeCost, pricing.hargaJual);
  const gp = grossProfit(recipeCost, pricing.hargaJual);
  const gm = marginPct(recipeCost, pricing.hargaJual);
  const netProfit = pricing.hargaJual - recipeCost;
  const netMargin = marginPct(recipeCost, pricing.hargaJual);
  let ideal = 0;
  if (pricing.targetFoodCost > 0) {
    ideal = idealPriceByFoodCost(recipeCost, pricing.targetFoodCost);
  } else if (pricing.targetMargin > 0) {
    ideal = idealPriceByMargin(recipeCost, pricing.targetMargin);
  }
  return {
    product,
    pricing,
    recipeCost,
    hppBahan: recipeCost,
    overhead: oh,
    estimatedFullCost: fullCost,
    finalHpp: recipeCost,
    hpp: recipeCost,
    foodCost: fc,
    grossProfit: gp,
    grossMargin: gm,
    profit: gp,
    margin: gm,
    idealPrice: ideal,
    contributionMargin: gp,
    netProfit,
    netMargin,
  };
}
