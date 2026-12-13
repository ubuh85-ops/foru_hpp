export type Outlet = string;

export type Ingredient = {
  id: string;
  nama: string;
  kategori: string;
  supplier: string;
  satuanBeli: string; // e.g. kg
  jumlahBeli: number; // e.g. 1
  hargaBeli: number; // IDR
  satuanPakai: string; // e.g. gram
  nilaiKonversi: number; // qty of satuanPakai per satuanBeli (e.g. 1000 g per kg)
  outlet: Outlet;
};

export type ProductOutletPricing = {
  available: boolean;
  hargaJual: number;
  targetFoodCost: number; // percent 0-100
  targetMargin: number; // percent 0-100
};

export type Product = {
  id: string;
  nama: string;
  kategori: string;
  // Per-outlet pricing. A product is global; visibility & price differ per outlet.
  prices: Partial<Record<Outlet, ProductOutletPricing>>;
  imageUrl?: string;
};

export type RecipeItemType = "ingredient" | "product";

export type RecipeItem = {
  ingredientId: string;
  qty: number;
  type?: RecipeItemType;
};

export type Recipe = {
  productId: string;
  items: RecipeItem[];
};

export type CostPeriod = "daily" | "weekly" | "monthly" | "yearly";

export type AllocationMethod = "per_product" | "per_transaction" | "revenue" | "food_cost" | "manual";

export type PricingProfileId =
  | "warung"
  | "cafe"
  | "coffee_shop"
  | "premium_cafe"
  | "restaurant"
  | "premium_restaurant"
  | "custom";

export type RoundPriceTo = 0 | 100 | 500 | 1000;

export type OperationalCostCalculationType = "FIXED" | "PERCENTAGE_OF_REVENUE";

export type CalculationVersion = "LEGACY_WITH_OVERHEAD" | "DIRECT_COST_ONLY";

export type GlobalCostCategory =
  | "LEADER_SALARY"
  | "ADMIN_SALARY"
  | "ASSET_INSTALLMENT"
  | "SOFTWARE"
  | "MARKETING"
  | "OTHER";

export type GlobalCostPeriod = "MONTHLY" | "ONE_TIME";

export type GlobalCostAllocationMethod = "EQUAL" | "CUSTOM" | "UNALLOCATED";

export type GlobalOperationalCost = {
  id: string;
  name: string;
  category: GlobalCostCategory;
  amount: number;
  period: GlobalCostPeriod;
  allocationMethod: GlobalCostAllocationMethod;
  allocations?: Partial<Record<Outlet, number>>;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  assetName?: string;
  installmentAmount?: number;
  totalInstallments?: number;
  paidInstallments?: number;
  startDate?: string;
};

export type OperationalCost = {
  id: string;
  outletId?: Outlet;
  category?: string;
  nama: string;
  name?: string;
  nominal: number;
  amount?: number;
  calculationType?: OperationalCostCalculationType;
  percentage?: number;
  periode: CostPeriod;
  period?: CostPeriod;
  startDate?: string;
  endDate?: string;
  notes?: string;
  isActive?: boolean;
};

export type Overhead = {
  sewa: number;
  gaji: number;
  listrik: number;
  air: number;
  internet: number;
  marketing: number;
  lain: number;
  targetSalesPerMonth: number;
  outlet: Outlet;
  costs?: OperationalCost[];
  allocationMethod?: AllocationMethod;
  roundPriceTo?: RoundPriceTo;
  pricingProfile?: PricingProfileId;
  customTargetFoodCost?: number;
  manualOverheadPerProduct?: number;
  projectedRevenue?: number;
  targetMonthlyProfit?: number;
  totalInitialInvestment?: number;
  userTargetRevenue?: number;
};

export type BazarCosts = {
  sewa: number;
  deposit: number;
  listrik: number;
  transportasi: number;
  parkir: number;
  gajiStaff: number;
  freelancer: number;
  promosi: number;
  dekorasi: number;
  banner: number;
  perlengkapan: number;
  lainnya: number;
};

export type BazarScenarioInput = { txPerDay: number; avgSpending: number };

export type BazarProductMixItem = { productId: string; qty: number };

export type BazarEvent = {
  id: string;
  nama: string;
  lokasi: string;
  tanggal: string; // ISO yyyy-mm-dd
  durasiHari: number;
  targetPengunjung: number;
  jamOperasional: string;
  outlet: Outlet; // which outlet's pricing to use
  costs: BazarCosts;
  scenarios: {
    low: BazarScenarioInput;
    medium: BazarScenarioInput;
    high: BazarScenarioInput;
  };
  productMix: BazarProductMixItem[];
  targetProfit: number;
  conversionRates: { conservative: number; normal: number; aggressive: number };
  status: "planning" | "completed";
  actualRevenue?: number;
  actualCost?: number;
};

export type TenantFeeScenarioType = "CONSERVATIVE" | "MODERATE" | "OPTIMISTIC" | "CUSTOM";
export type TenantFeeOfferStatus = "LAYAK" | "PERTIMBANGKAN" | "TIDAK_LAYAK" | "NO_OFFER";
export type TenantFeeBudgetValidationStatus = "KONSERVATIF" | "REALISTIS" | "MELEBIHI_BUDGET" | "BELUM_DINILAI";
export type FreeConsumptionType = "NONE" | "WATER" | "SNACK" | "MEAL";

export type TenantFeeCalculationInput = {
  id?: string;
  invitedGuests: number;
  attendanceRate: number;
  purchaseRate: number;
  transactionsPerBuyer: number;
  tenantCount: number;
  visitorSpendingBudget?: number;
  averageOrderValue?: number;
  hppRate?: number;
  aovHppSource: "PRODUCT_MIX" | "MANUAL";
  manualOverrideReason?: string;
  operationalCost: number;
  targetProfit: number;
  offeredRent?: number;
  freeConsumptionType: FreeConsumptionType;
  premiumAdjustmentRate: number;
  premiumFacilitiesNotes?: string;
  scenarioType: TenantFeeScenarioType;
  notes?: string;
};

export type TenantFeeProductMixSnapshot = {
  source: "PRODUCT_MIX" | "MANUAL";
  rows: {
    productId: string;
    nama: string;
    qty: number;
    hargaJual: number;
    hppPerUnit: number;
    totalRevenue: number;
    totalHpp: number;
  }[];
  totalQty: number;
  totalRevenue: number;
  totalHpp: number;
  missingRecipeProducts: string[];
};

export type TenantFeeDerivedResult = {
  potentialAttendance: number;
  buyers: number;
  buyersPerTenant: number;
  totalTransactions: number;
  transactionsPerTenant: number;
  estimatedSpendPerBuyer: number;
  budgetUtilizationRate?: number | null;
  totalPotentialVisitorBudget?: number | null;
  totalProjectedEventRevenue: number;
  budgetVariance?: number | null;
  budgetValidationStatus: TenantFeeBudgetValidationStatus;
  revenuePerTenant: number;
  hppAmount: number;
  grossProfit: number;
  breakEvenRent: number;
  fairRentAnalytical: number;
  fairRentDisplay: number;
  conservativeRentLow: number;
  conservativeRentHigh: number;
  fairRentLow: number;
  fairRentHigh: number;
  premiumMaxRent: number;
  offeredRentProfit?: number | null;
  offerStatus: TenantFeeOfferStatus;
  averageTransactionsPerDay: number;
  averageRevenuePerDay: number;
  rounded: Record<string, number>;
};

export type TenantFeeCalculation = TenantFeeCalculationInput & {
  id: string;
  bazarEventId: string;
  eventNameSnapshot: string;
  eventDateSnapshot?: string | null;
  durationDays: number;
  averageOrderValue: number;
  hppRate: number;
  productMixSnapshot: TenantFeeProductMixSnapshot;
  derivedResult: TenantFeeDerivedResult;
  formulaVersion: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type TenantFeeAiAnalysis = {
  id: string;
  tenantFeeCalculationId: string;
  inputSnapshot: Record<string, unknown>;
  outputJson?: TenantFeeAiOutput | null;
  model: string;
  promptVersion: string;
  providerResponseId?: string | null;
  usageJson?: Record<string, unknown> | null;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  errorCode?: string | null;
  errorMessage?: string | null;
  calculationFingerprint?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TenantFeeAiOutput = {
  summary: string;
  recommendation: "PROCEED" | "NEGOTIATE" | "REJECT";
  keyFactors: string[];
  risks: { title: string; severity: "LOW" | "MEDIUM" | "HIGH"; mitigation: string }[];
  negotiationPoints: string[];
  disclaimer: string;
};

export function defaultBazarCosts(): BazarCosts {
  return { sewa: 0, deposit: 0, listrik: 0, transportasi: 0, parkir: 0, gajiStaff: 0, freelancer: 0, promosi: 0, dekorasi: 0, banner: 0, perlengkapan: 0, lainnya: 0 };
}

export function defaultPricing(): ProductOutletPricing {
  return { available: false, hargaJual: 0, targetFoodCost: 30, targetMargin: 70 };
}

export function getPricing(p: Product, outlet: Outlet): ProductOutletPricing {
  return p.prices[outlet] || defaultPricing();
}

export function isAvailableAt(p: Product, outlet: Outlet): boolean {
  return p.prices[outlet]?.available === true;
}
