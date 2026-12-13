import { productMixMetrics } from "./bazar";
import { roundToNearest } from "./format";
import {
  BazarEvent,
  Ingredient,
  Overhead,
  Product,
  Recipe,
  TenantFeeCalculation,
  TenantFeeAiAnalysis,
  TenantFeeAiOutput,
  TenantFeeCalculationInput,
  TenantFeeDerivedResult,
  TenantFeeOfferStatus,
  TenantFeeProductMixSnapshot,
} from "./types";

export const TENANT_FEE_FORMULA_VERSION = "tenant-fee-v1.2-local";
export const TENANT_FEE_AI_PROMPT_VERSION = "tenant-fee-ai-v1-local";

function cleanNumber(value: number | undefined | null): number {
  return typeof value === "number" && isFinite(value) ? value : 0;
}

function round4(value: number): number {
  return Math.round(cleanNumber(value) * 10000) / 10000;
}

function buildProductMixSnapshot(
  event: BazarEvent,
  products: Product[],
  recipes: Recipe[],
  ingredients: Ingredient[],
  overhead: Overhead | null,
): TenantFeeProductMixSnapshot {
  const mix = productMixMetrics(event, event.outlet, products, recipes, ingredients, overhead);
  const recipeMap = new Map(recipes.map((item) => [item.productId, item]));
  const rows = mix.rows
    .filter((row) => row.qty > 0)
    .map((row) => ({
      productId: row.productId,
      nama: row.nama,
      qty: round4(row.qty),
      hargaJual: round4(row.hargaJual),
      hppPerUnit: round4(row.hpp),
      totalRevenue: round4(row.revenue),
      totalHpp: round4(row.totalHpp),
    }));
  const missingRecipeProducts = rows
    .filter((row) => !recipeMap.get(row.productId)?.items.length)
    .map((row) => row.nama)
    .sort((a, b) => a.localeCompare(b));
  return {
    source: "PRODUCT_MIX",
    rows,
    totalQty: round4(rows.reduce((sum, row) => sum + row.qty, 0)),
    totalRevenue: round4(rows.reduce((sum, row) => sum + row.totalRevenue, 0)),
    totalHpp: round4(rows.reduce((sum, row) => sum + row.totalHpp, 0)),
    missingRecipeProducts,
  };
}

function resolveAovHpp(input: TenantFeeCalculationInput, snapshot: TenantFeeProductMixSnapshot) {
  if (input.aovHppSource === "PRODUCT_MIX" && snapshot.totalQty > 0 && snapshot.totalRevenue > 0) {
    return {
      averageOrderValue: snapshot.totalRevenue / snapshot.totalQty,
      hppRate: snapshot.totalHpp / snapshot.totalRevenue,
      source: "PRODUCT_MIX" as const,
    };
  }
  if (!input.averageOrderValue || input.averageOrderValue <= 0 || input.hppRate == null) {
    throw new Error("Product mix belum valid. Isi AOV, HPP, dan alasan manual override.");
  }
  if (!input.manualOverrideReason?.trim()) {
    throw new Error("Alasan manual override wajib diisi.");
  }
  if (input.hppRate < 0 || input.hppRate > 1) {
    throw new Error("HPP harus berada di antara 0 dan 100%.");
  }
  return {
    averageOrderValue: input.averageOrderValue,
    hppRate: input.hppRate,
    source: "MANUAL" as const,
  };
}

export function calculateTenantFee(input: TenantFeeCalculationInput, snapshot: TenantFeeProductMixSnapshot, durationDays: number): {
  averageOrderValue: number;
  hppRate: number;
  source: "PRODUCT_MIX" | "MANUAL";
  result: TenantFeeDerivedResult;
} {
  if (input.invitedGuests <= 0) throw new Error("Undangan harus lebih dari 0.");
  if (input.attendanceRate < 0 || input.attendanceRate > 1) throw new Error("Kehadiran harus 0-100%.");
  if (input.purchaseRate < 0 || input.purchaseRate > 1) throw new Error("Pembelian harus 0-100%.");
  if (input.transactionsPerBuyer < 0 || input.transactionsPerBuyer > 10) throw new Error("Transaksi per pembeli harus 0-10.");
  if (input.tenantCount <= 0) throw new Error("Jumlah tenant harus lebih dari 0.");
  if (input.operationalCost < 0 || input.targetProfit < 0) throw new Error("Biaya dan target laba tidak boleh negatif.");
  if (input.premiumAdjustmentRate < 0 || input.premiumAdjustmentRate > 0.1) throw new Error("Premium adjustment maksimal 10%.");
  if (input.premiumAdjustmentRate > 0 && !input.premiumFacilitiesNotes?.trim()) {
    throw new Error("Catatan fasilitas premium wajib diisi jika premium adjustment > 0.");
  }

  const resolved = resolveAovHpp(input, snapshot);
  const potentialAttendance = input.invitedGuests * input.attendanceRate;
  const buyers = potentialAttendance * input.purchaseRate;
  const buyersPerTenant = buyers / input.tenantCount;
  const totalTransactions = buyers * input.transactionsPerBuyer;
  const transactionsPerTenant = totalTransactions / input.tenantCount;
  const estimatedSpendPerBuyer = input.transactionsPerBuyer * resolved.averageOrderValue;
  const visitorBudget = input.visitorSpendingBudget && input.visitorSpendingBudget > 0 ? input.visitorSpendingBudget : null;
  const budgetUtilizationRate = visitorBudget ? (estimatedSpendPerBuyer / visitorBudget) * 100 : null;
  const totalPotentialVisitorBudget = visitorBudget ? buyers * visitorBudget : null;
  const totalProjectedEventRevenue = totalTransactions * resolved.averageOrderValue;
  const budgetVariance = totalPotentialVisitorBudget == null ? null : totalPotentialVisitorBudget - totalProjectedEventRevenue;
  const budgetValidationStatus = !visitorBudget
    ? "BELUM_DINILAI"
    : budgetUtilizationRate! <= 80
      ? "KONSERVATIF"
      : budgetUtilizationRate! <= 100
        ? "REALISTIS"
        : "MELEBIHI_BUDGET";
  const revenuePerTenant = transactionsPerTenant * resolved.averageOrderValue;
  const hppAmount = revenuePerTenant * resolved.hppRate;
  const grossProfit = revenuePerTenant - hppAmount;
  const breakEvenRent = grossProfit - input.operationalCost;
  const fairRentAnalytical = breakEvenRent - input.targetProfit;
  const fairRentDisplay = Math.max(0, fairRentAnalytical);
  const premiumMaxRent = fairRentDisplay * (1 + input.premiumAdjustmentRate);
  const offeredRent = input.offeredRent ?? null;
  const offeredRentProfit = offeredRent == null ? null : grossProfit - input.operationalCost - offeredRent;

  let offerStatus: TenantFeeOfferStatus = "NO_OFFER";
  if (offeredRent != null) {
    if (fairRentAnalytical >= 0 && offeredRent <= fairRentAnalytical) offerStatus = "LAYAK";
    else if (offeredRent <= breakEvenRent) offerStatus = "PERTIMBANGKAN";
    else offerStatus = "TIDAK_LAYAK";
  } else if (fairRentAnalytical < 0) {
    offerStatus = "TIDAK_LAYAK";
  }

  const days = Math.max(1, durationDays || 1);
  return {
    averageOrderValue: round4(resolved.averageOrderValue),
    hppRate: round4(resolved.hppRate),
    source: resolved.source,
    result: {
      potentialAttendance: round4(potentialAttendance),
      buyers: round4(buyers),
      buyersPerTenant: round4(buyersPerTenant),
      totalTransactions: round4(totalTransactions),
      transactionsPerTenant: round4(transactionsPerTenant),
      estimatedSpendPerBuyer: round4(estimatedSpendPerBuyer),
      budgetUtilizationRate: budgetUtilizationRate == null ? null : round4(budgetUtilizationRate),
      totalPotentialVisitorBudget: totalPotentialVisitorBudget == null ? null : round4(totalPotentialVisitorBudget),
      totalProjectedEventRevenue: round4(totalProjectedEventRevenue),
      budgetVariance: budgetVariance == null ? null : round4(budgetVariance),
      budgetValidationStatus,
      revenuePerTenant: round4(revenuePerTenant),
      hppAmount: round4(hppAmount),
      grossProfit: round4(grossProfit),
      breakEvenRent: round4(breakEvenRent),
      fairRentAnalytical: round4(fairRentAnalytical),
      fairRentDisplay: round4(fairRentDisplay),
      conservativeRentLow: round4(fairRentDisplay * 0.85),
      conservativeRentHigh: round4(fairRentDisplay * 0.9),
      fairRentLow: round4(fairRentDisplay * 0.9),
      fairRentHigh: round4(fairRentDisplay),
      premiumMaxRent: round4(premiumMaxRent),
      offeredRentProfit: offeredRentProfit == null ? null : round4(offeredRentProfit),
      offerStatus,
      averageTransactionsPerDay: round4(totalTransactions / days),
      averageRevenuePerDay: round4(revenuePerTenant / days),
      rounded: {
        fairRentDisplay: roundToNearest(fairRentDisplay, 10000),
        commercialFairRent: roundToNearest(fairRentDisplay, 50000),
        premiumMaxRent: roundToNearest(premiumMaxRent, 50000),
      },
    },
  };
}

export function buildTenantFeeCalculation(params: {
  event: BazarEvent;
  input: TenantFeeCalculationInput;
  products: Product[];
  recipes: Recipe[];
  ingredients: Ingredient[];
  overhead: Overhead | null;
  id?: string;
  createdAt?: string;
}): TenantFeeCalculation {
  const snapshot = buildProductMixSnapshot(params.event, params.products, params.recipes, params.ingredients, params.overhead);
  const calculated = calculateTenantFee(params.input, snapshot, params.event.durasiHari);
  const now = new Date().toISOString();
  return {
    ...params.input,
    id: params.id || params.input.id || `tfee-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    bazarEventId: params.event.id,
    eventNameSnapshot: params.event.nama,
    eventDateSnapshot: params.event.tanggal,
    durationDays: Math.max(1, params.event.durasiHari || 1),
    averageOrderValue: calculated.averageOrderValue,
    hppRate: calculated.hppRate,
    aovHppSource: calculated.source,
    manualOverrideReason: calculated.source === "MANUAL" ? params.input.manualOverrideReason : undefined,
    productMixSnapshot: { ...snapshot, source: calculated.source },
    derivedResult: calculated.result,
    formulaVersion: TENANT_FEE_FORMULA_VERSION,
    createdBy: "local-device",
    createdAt: params.createdAt || now,
    updatedAt: now,
  };
}

export function buildTenantFeeAiInput(calculation: TenantFeeCalculation) {
  return {
    event: {
      name: calculation.eventNameSnapshot,
      date: calculation.eventDateSnapshot,
      durationDays: calculation.durationDays,
    },
    inputs: {
      invitedGuests: calculation.invitedGuests,
      attendanceRate: calculation.attendanceRate,
      purchaseRate: calculation.purchaseRate,
      transactionsPerBuyer: calculation.transactionsPerBuyer,
      tenantCount: calculation.tenantCount,
      visitorSpendingBudget: calculation.visitorSpendingBudget,
      averageOrderValue: calculation.averageOrderValue,
      hppRate: calculation.hppRate,
      operationalCost: calculation.operationalCost,
      targetProfit: calculation.targetProfit,
      offeredRent: calculation.offeredRent,
      calculationId: calculation.id,
      formulaVersion: calculation.formulaVersion,
      calculatedAt: calculation.updatedAt,
      freeConsumptionType: calculation.freeConsumptionType,
      premiumAdjustmentRate: calculation.premiumAdjustmentRate,
    },
    derivedResult: calculation.derivedResult,
    productMixSummary: {
      source: calculation.productMixSnapshot.source,
      totalQty: calculation.productMixSnapshot.totalQty,
      totalRevenue: calculation.productMixSnapshot.totalRevenue,
      totalHpp: calculation.productMixSnapshot.totalHpp,
      products: calculation.productMixSnapshot.rows.slice(0, 12).map((row) => ({
        nama: row.nama,
        qty: row.qty,
        hargaJual: row.hargaJual,
        hppPerUnit: row.hppPerUnit,
      })),
    },
    formulaVersion: calculation.formulaVersion,
  };
}

export function tenantFeeFingerprint(calculation: TenantFeeCalculation): string {
  const result = calculation.derivedResult;
  return JSON.stringify({
    calculationId: calculation.id,
    formulaVersion: calculation.formulaVersion,
    offeredRent: calculation.offeredRent ?? null,
    invitedGuests: calculation.invitedGuests,
    attendanceRate: calculation.attendanceRate,
    purchaseRate: calculation.purchaseRate,
    transactionsPerBuyer: calculation.transactionsPerBuyer,
    tenantCount: calculation.tenantCount,
    visitorSpendingBudget: calculation.visitorSpendingBudget ?? null,
    averageOrderValue: calculation.averageOrderValue,
    hppRate: calculation.hppRate,
    operationalCost: calculation.operationalCost,
    targetProfit: calculation.targetProfit,
    premiumAdjustmentRate: calculation.premiumAdjustmentRate,
    estimatedSpendPerBuyer: result.estimatedSpendPerBuyer,
    budgetUtilizationRate: result.budgetUtilizationRate ?? null,
    totalPotentialVisitorBudget: result.totalPotentialVisitorBudget ?? null,
    totalProjectedEventRevenue: result.totalProjectedEventRevenue,
    budgetValidationStatus: result.budgetValidationStatus,
    fairRentDisplay: result.fairRentDisplay,
    breakEvenRent: result.breakEvenRent,
    offerStatus: result.offerStatus,
  });
}

const tenantFeeAiOutputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "recommendation", "keyFactors", "risks", "negotiationPoints", "disclaimer"],
  properties: {
    summary: { type: "string" },
    recommendation: { type: "string", enum: ["PROCEED", "NEGOTIATE", "REJECT"] },
    keyFactors: {
      type: "array",
      minItems: 2,
      maxItems: 5,
      items: { type: "string" },
    },
    risks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "severity", "mitigation"],
        properties: {
          title: { type: "string" },
          severity: { type: "string", enum: ["LOW", "MEDIUM", "HIGH"] },
          mitigation: { type: "string" },
        },
      },
    },
    negotiationPoints: {
      type: "array",
      items: { type: "string" },
    },
    disclaimer: { type: "string" },
  },
};

function extractResponseText(response: any): string {
  if (typeof response?.output_text === "string") return response.output_text;
  for (const item of response?.output || []) {
    for (const content of item?.content || []) {
      if (typeof content?.text === "string") return content.text;
    }
  }
  return "";
}

function validateTenantFeeAiOutput(value: unknown): TenantFeeAiOutput {
  const output = value as TenantFeeAiOutput;
  if (!output || typeof output.summary !== "string") throw new Error("AI_SCHEMA_INVALID");
  if (!["PROCEED", "NEGOTIATE", "REJECT"].includes(output.recommendation)) throw new Error("AI_SCHEMA_INVALID");
  if (!Array.isArray(output.keyFactors) || output.keyFactors.length < 2) throw new Error("AI_SCHEMA_INVALID");
  if (!Array.isArray(output.risks)) throw new Error("AI_SCHEMA_INVALID");
  if (!Array.isArray(output.negotiationPoints)) throw new Error("AI_SCHEMA_INVALID");
  if (typeof output.disclaimer !== "string") throw new Error("AI_SCHEMA_INVALID");
  return output;
}

function friendlyOpenAiError(code: string): string {
  if (code.startsWith("OPENAI_HTTP_401")) return "API key OpenAI tidak valid atau sudah tidak aktif.";
  if (code.startsWith("OPENAI_HTTP_429")) return "Limit/rate limit OpenAI tercapai. Coba lagi nanti atau cek billing.";
  if (code.startsWith("OPENAI_HTTP_5")) return "Server OpenAI sedang bermasalah. Coba lagi nanti.";
  if (code === "AI_SCHEMA_INVALID") return "Respons AI tidak sesuai format yang dibutuhkan aplikasi.";
  return "AI gagal. Cek API key dan koneksi internet perangkat.";
}

export async function generateTenantFeeAiWithOpenAI(calculation: TenantFeeCalculation, apiKey: string): Promise<TenantFeeAiAnalysis> {
  const now = new Date().toISOString();
  const inputSnapshot = {
    ...buildTenantFeeAiInput(calculation),
    calculationId: calculation.id,
    calculatedAt: calculation.updatedAt,
    calculationFingerprint: tenantFeeFingerprint(calculation),
  };
  const base: TenantFeeAiAnalysis = {
    id: `tfai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    tenantFeeCalculationId: calculation.id,
    inputSnapshot,
    model: "gpt-4.1-mini",
    promptVersion: TENANT_FEE_AI_PROMPT_VERSION,
    status: "PENDING",
    calculationFingerprint: tenantFeeFingerprint(calculation),
    createdAt: now,
    updatedAt: now,
  };

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: base.model,
        input: [
          {
            role: "system",
            content: "Anda analis finansial event tenant F&B. Jangan hitung ulang atau mengubah angka. Gunakan hanya snapshot JSON, termasuk validasi Budget Jajan Pengunjung dari calculation engine. Berikan analisis singkat Bahasa Indonesia. Jangan membuat teks WhatsApp.",
          },
          { role: "user", content: JSON.stringify(inputSnapshot) },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "tenant_fee_ai_analysis",
            schema: tenantFeeAiOutputSchema,
            strict: true,
          },
        },
      }),
    });

    if (!response.ok) {
      const code = `OPENAI_HTTP_${response.status}`;
      return { ...base, status: "FAILED", errorCode: code, errorMessage: friendlyOpenAiError(code), updatedAt: new Date().toISOString() };
    }

    const json = await response.json();
    const text = extractResponseText(json);
    const output = validateTenantFeeAiOutput(JSON.parse(text));
    return {
      ...base,
      outputJson: output,
      providerResponseId: typeof json?.id === "string" ? json.id : undefined,
      usageJson: json?.usage && typeof json.usage === "object" ? json.usage : undefined,
      status: "SUCCEEDED",
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    const code = err instanceof Error && err.message === "AI_SCHEMA_INVALID" ? "AI_SCHEMA_INVALID" : "OPENAI_REQUEST_FAILED";
    return { ...base, status: "FAILED", errorCode: code, errorMessage: friendlyOpenAiError(code), updatedAt: new Date().toISOString() };
  }
}
