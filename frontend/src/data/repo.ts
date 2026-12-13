import { storage } from "@/src/utils/storage";
import { BazarEvent, GlobalOperationalCost, Ingredient, OperationalCost, Outlet, Overhead, Product, Recipe, TenantFeeAiAnalysis, TenantFeeCalculation, TenantFeeCalculationInput } from "./types";
import { buildTenantFeeCalculation, generateTenantFeeAiWithOpenAI } from "./tenantFee";
import { audit, emptyOperations, OperationsState, recalculate } from './operations';
import { createOperationsRepo, mutateOperations, readOperations, writeOperations } from './operationsRepo';

const K_OUTLET = "hpp.activeOutlet";
const K_INGREDIENTS = "hpp.ingredients";
const K_PRODUCTS = "hpp.products";
const K_RECIPES = "hpp.recipes";
const K_OVERHEADS = "hpp.overheads";
const K_EVENTS = "hpp.bazarEvents";
const K_GLOBAL_COSTS = "hpp.globalOperationalCosts";
const K_TENANT_FEES = "hpp.tenantFeeCalculations";
const K_TENANT_AI = "hpp.tenantFeeAiAnalyses";
const K_OPENAI_API_KEY = "hpp.openaiApiKey";

type DataKey =
  | typeof K_INGREDIENTS
  | typeof K_PRODUCTS
  | typeof K_RECIPES
  | typeof K_OVERHEADS
  | typeof K_EVENTS
  | typeof K_GLOBAL_COSTS
  | typeof K_TENANT_FEES
  | typeof K_TENANT_AI;

export type HppDatabaseBackup = {
  app: "FORU HPP";
  version: 1 | 2 | 3;
  exportedAt: string;
  data: {
    activeOutlet: Outlet;
    ingredients: Ingredient[];
    products: Product[];
    recipes: Recipe[];
    overheads: Overhead[];
    events: BazarEvent[];
    globalOperationalCosts: GlobalOperationalCost[];
    tenantFeeCalculations?: TenantFeeCalculation[];
    tenantFeeAiAnalyses?: TenantFeeAiAnalysis[];
    operations?: OperationsState;
  };
};

type BackupRepo = {
  resetSeed(): Promise<void>;
  getActiveOutlet(): Promise<Outlet>;
  setActiveOutlet(outlet: Outlet): Promise<void>;
  listIngredients(): Promise<Ingredient[]>;
  saveIngredient(item: Ingredient): Promise<void>;
  listProducts(): Promise<Product[]>;
  saveProduct(item: Product): Promise<void>;
  listRecipes(): Promise<Recipe[]>;
  saveRecipe(item: Recipe): Promise<void>;
  listOverheads(): Promise<Overhead[]>;
  saveOverhead(item: Overhead): Promise<void>;
  listEvents(): Promise<BazarEvent[]>;
  saveEvent(item: BazarEvent): Promise<void>;
  listGlobalOperationalCosts(): Promise<GlobalOperationalCost[]>;
  saveGlobalOperationalCost(item: GlobalOperationalCost): Promise<void>;
  listAllTenantFees?(): Promise<TenantFeeCalculation[]>;
  saveTenantFee?(eventId: string, input: TenantFeeCalculationInput, calculationId?: string): Promise<TenantFeeCalculation>;
  listAllTenantFeeAiAnalyses?(): Promise<TenantFeeAiAnalysis[]>;
  saveTenantFeeAiAnalysis?(item: TenantFeeAiAnalysis): Promise<void>;
};

async function readList<T>(key: DataKey): Promise<T[]> {
  const raw = await storage.getItem(key, "[]");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as T[] : [];
  } catch {
    return [];
  }
}

async function writeList<T>(key: DataKey, items: T[]): Promise<void> {
  const previous = await readList(key);
  if (!await storage.setItem(key, JSON.stringify(items))) throw new Error('Data gagal disimpan.');
  if ([K_INGREDIENTS, K_PRODUCTS, K_RECIPES].includes(key) && JSON.stringify(previous) !== JSON.stringify(items)) {
    const master = { products: await readList<Product>(K_PRODUCTS), recipes: await readList<Recipe>(K_RECIPES), ingredients: await readList<Ingredient>(K_INGREDIENTS) };
    await mutateOperations(state => {
      audit(state, 'Owner lokal', key === K_RECIPES ? 'Recipe changed' : key === K_INGREDIENTS ? 'Ingredient cost changed' : 'Product / outlet price changed', previous, items);
      recalculate(state, master, 'Perangkat lokal');
    });
  }
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function parseBackup(value: unknown): HppDatabaseBackup {
  const backup = value as Partial<HppDatabaseBackup> | null;
  if (!backup || backup.app !== "FORU HPP" || ![1, 2, 3].includes(backup.version || 0) || !backup.data) {
    throw new Error("File backup tidak valid atau bukan backup FORU HPP.");
  }
  return {
    app: "FORU HPP",
    version: backup.version || 1,
    exportedAt: backup.exportedAt || new Date().toISOString(),
    data: {
      activeOutlet: backup.data.activeOutlet || "",
      ingredients: asArray<Ingredient>(backup.data.ingredients),
      products: asArray<Product>(backup.data.products),
      recipes: asArray<Recipe>(backup.data.recipes),
      overheads: asArray<Overhead>(backup.data.overheads).map(migrateOverhead),
      events: asArray<BazarEvent>(backup.data.events),
      globalOperationalCosts: asArray<GlobalOperationalCost>(backup.data.globalOperationalCosts),
      tenantFeeCalculations: asArray<TenantFeeCalculation>(backup.data.tenantFeeCalculations),
      tenantFeeAiAnalyses: asArray<TenantFeeAiAnalysis>(backup.data.tenantFeeAiAnalyses),
      operations: backup.data.operations,
    },
  };
}

async function exportDatabaseFrom(repo: BackupRepo): Promise<HppDatabaseBackup> {
  const [activeOutlet, ingredients, products, recipes, overheads, events, globalOperationalCosts, tenantFeeCalculations, tenantFeeAiAnalyses] = await Promise.all([
    repo.getActiveOutlet(),
    repo.listIngredients(),
    repo.listProducts(),
    repo.listRecipes(),
    repo.listOverheads(),
    repo.listEvents(),
    repo.listGlobalOperationalCosts(),
    repo.listAllTenantFees ? repo.listAllTenantFees() : Promise.resolve([]),
    repo.listAllTenantFeeAiAnalyses ? repo.listAllTenantFeeAiAnalyses() : Promise.resolve([]),
  ]);
  return {
    app: "FORU HPP",
    version: 3,
    exportedAt: new Date().toISOString(),
    data: {
      activeOutlet,
      ingredients,
      products,
      recipes,
      overheads,
      events,
      globalOperationalCosts,
      tenantFeeCalculations,
      tenantFeeAiAnalyses,
      operations: shouldUseRemoteRepo() ? undefined : await readOperations(),
    },
  };
}

async function importDatabaseTo(repo: BackupRepo, rawBackup: unknown): Promise<HppDatabaseBackup> {
  const backup = parseBackup(rawBackup);
  const operations = backup.data.operations;
  if (operations && (operations.version !== 1 || ![operations.platforms, operations.prices, operations.audit].every(Array.isArray))) throw new Error('Backup harga platform tidak valid.');
  await repo.resetSeed();
  for (const overhead of backup.data.overheads) await repo.saveOverhead(overhead);
  for (const ingredient of backup.data.ingredients) await repo.saveIngredient(ingredient);
  for (const product of backup.data.products) await repo.saveProduct(product);
  for (const recipe of backup.data.recipes) await repo.saveRecipe(recipe);
  for (const cost of backup.data.globalOperationalCosts) await repo.saveGlobalOperationalCost(cost);
  for (const event of backup.data.events) await repo.saveEvent(event);
  if (repo.saveTenantFee) {
    for (const calculation of backup.data.tenantFeeCalculations || []) {
      await repo.saveTenantFee(calculation.bazarEventId, calculation, calculation.id);
    }
  }
  if (repo.saveTenantFeeAiAnalysis) {
    for (const analysis of backup.data.tenantFeeAiAnalyses || []) {
      await repo.saveTenantFeeAiAnalysis(analysis);
    }
  }
  await repo.setActiveOutlet(backup.data.activeOutlet || backup.data.overheads[0]?.outlet || "");
  if (!shouldUseRemoteRepo()) await writeOperations(operations || emptyOperations());
  return backup;
}

function byName<T extends { nama: string }>(a: T, b: T) {
  return a.nama.localeCompare(b.nama);
}

function replaceById<T extends { id: string }>(items: T[], next: T): T[] {
  const exists = items.some((item) => item.id === next.id);
  if (!exists) return [...items, next];
  return items.map((item) => item.id === next.id ? next : item);
}

const API_URL = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/$/, "");

function shouldUseRemoteRepo() {
  return API_URL.length > 0;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(body || `API error ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function defaultOperationalCosts(outlet: Outlet, oh?: Partial<Overhead>): OperationalCost[] {
  const old = oh || {};
  return [
    { id: "gaji", outletId: outlet, category: "payroll", nama: "Gaji karyawan", name: "Gaji karyawan", nominal: old.gaji || 0, amount: old.gaji || 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "sewa", outletId: outlet, category: "rent", nama: "Sewa outlet tetap", name: "Sewa outlet tetap", nominal: old.sewa || 0, amount: old.sewa || 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "sewa-omzet", outletId: outlet, category: "rent", nama: "Bagi hasil sewa omzet", name: "Bagi hasil sewa omzet", nominal: 0, amount: 0, calculationType: "PERCENTAGE_OF_REVENUE", percentage: 0, periode: "monthly", period: "monthly", isActive: true },
    { id: "listrik", outletId: outlet, category: "utility", nama: "Listrik", name: "Listrik", nominal: old.listrik || 0, amount: old.listrik || 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "air", outletId: outlet, category: "utility", nama: "Air", name: "Air", nominal: old.air || 0, amount: old.air || 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "internet", outletId: outlet, category: "utility", nama: "Internet", name: "Internet", nominal: old.internet || 0, amount: old.internet || 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "transportasi", outletId: outlet, category: "transport", nama: "Transportasi", name: "Transportasi", nominal: 0, amount: 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "makan-karyawan", outletId: outlet, category: "staff", nama: "Makan karyawan", name: "Makan karyawan", nominal: 0, amount: 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "marketing", outletId: outlet, category: "marketing", nama: "Marketing", name: "Marketing", nominal: old.marketing || 0, amount: old.marketing || 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "administrasi", outletId: outlet, category: "admin", nama: "Administrasi", name: "Administrasi", nominal: 0, amount: 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "maintenance", outletId: outlet, category: "maintenance", nama: "Maintenance", name: "Maintenance", nominal: 0, amount: 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "penyusutan", outletId: outlet, category: "asset", nama: "Penyusutan aset", name: "Penyusutan aset", nominal: 0, amount: 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "subscription", outletId: outlet, category: "software", nama: "Biaya aplikasi/subscription", name: "Biaya aplikasi/subscription", nominal: 0, amount: 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
    { id: "lainnya", outletId: outlet, category: "other", nama: "Biaya lain-lain", name: "Biaya lain-lain", nominal: old.lain || 0, amount: old.lain || 0, calculationType: "FIXED", periode: "monthly", period: "monthly", isActive: true },
  ];
}

function migrateOverhead(oh: Overhead): Overhead {
  const costs = defaultOperationalCosts(oh.outlet, oh).map((base) => {
    const saved = oh.costs?.find((item) => item.id === base.id);
    if (!saved) return base;
    return {
      ...base,
      ...saved,
      outletId: saved.outletId || oh.outlet,
      name: saved.name || saved.nama || base.name,
      amount: saved.amount ?? saved.nominal ?? base.amount,
      nominal: saved.nominal ?? saved.amount ?? base.nominal,
      period: saved.period || saved.periode || base.period,
      periode: saved.periode || saved.period || base.periode,
      calculationType: saved.calculationType || "FIXED",
      isActive: saved.isActive !== false,
    };
  });
  return {
    ...oh,
    costs,
    allocationMethod: oh.allocationMethod || "per_product",
    roundPriceTo: oh.roundPriceTo ?? 500,
    pricingProfile: oh.pricingProfile || "coffee_shop",
    customTargetFoodCost: oh.customTargetFoodCost || 30,
    projectedRevenue: oh.projectedRevenue || 0,
    targetMonthlyProfit: oh.targetMonthlyProfit || 0,
    totalInitialInvestment: oh.totalInitialInvestment || 0,
    userTargetRevenue: oh.userTargetRevenue || 0,
  };
}

const localRepo = {
  async ensureSeed() {
    return;
  },

  async resetSeed() {
    await Promise.all([
      writeList<Ingredient>(K_INGREDIENTS, []),
      writeList<Product>(K_PRODUCTS, []),
      writeList<Recipe>(K_RECIPES, []),
      writeList<Overhead>(K_OVERHEADS, []),
      writeList<BazarEvent>(K_EVENTS, []),
      writeList<GlobalOperationalCost>(K_GLOBAL_COSTS, []),
      writeList<TenantFeeCalculation>(K_TENANT_FEES, []),
      writeList<TenantFeeAiAnalysis>(K_TENANT_AI, []),
      storage.setItem(K_OUTLET, ""),
    ]);
    await writeOperations(emptyOperations());
  },

  async getActiveOutlet(): Promise<Outlet> {
    const v = (await storage.getItem(K_OUTLET, "")) as string | null;
    if (v) return v;
    const outlets = await this.listOutlets();
    const first = outlets[0] || "";
    if (first) await this.setActiveOutlet(first);
    return first;
  },

  async setActiveOutlet(outlet: Outlet) {
    await storage.setItem(K_OUTLET, outlet);
  },

  async listOutlets(): Promise<Outlet[]> {
    const overheads = await this.listOverheads();
    return overheads.map((oh) => oh.outlet).filter(Boolean).sort((a, b) => a.localeCompare(b));
  },

  async createOutlet(outlet: Outlet): Promise<Overhead> {
    const name = outlet.trim();
    if (!name) throw new Error("Nama outlet wajib diisi");
    const existing = await this.getOverhead(name);
    if (existing) {
      await this.setActiveOutlet(name);
      return existing;
    }
    const item: Overhead = {
      outlet: name,
      sewa: 0,
      gaji: 0,
      listrik: 0,
      air: 0,
      internet: 0,
      marketing: 0,
      lain: 0,
      targetSalesPerMonth: 1,
      costs: defaultOperationalCosts(name),
      allocationMethod: "per_product",
      roundPriceTo: 500,
      pricingProfile: "coffee_shop",
      customTargetFoodCost: 30,
      projectedRevenue: 0,
      targetMonthlyProfit: 0,
      totalInitialInvestment: 0,
      userTargetRevenue: 0,
    };
    await this.saveOverhead(item);
    await this.setActiveOutlet(name);
    return item;
  },

  async listIngredients(): Promise<Ingredient[]> {
    return (await readList<Ingredient>(K_INGREDIENTS)).sort(byName);
  },

  async saveIngredient(ing: Ingredient) {
    const items = await readList<Ingredient>(K_INGREDIENTS);
    await writeList(K_INGREDIENTS, replaceById(items, ing));
  },

  async deleteIngredient(id: string) {
    const ingredients = await readList<Ingredient>(K_INGREDIENTS);
    const recipes = await readList<Recipe>(K_RECIPES);
    await writeList(K_INGREDIENTS, ingredients.filter((item) => item.id !== id));
    await writeList(K_RECIPES, recipes.map((recipe) => ({
      ...recipe,
      items: recipe.items.filter((item) => item.type === "product" || item.ingredientId !== id),
    })));
  },

  async listProducts(): Promise<Product[]> {
    return (await readList<Product>(K_PRODUCTS)).sort(byName);
  },

  async saveProduct(p: Product) {
    const items = await readList<Product>(K_PRODUCTS);
    await writeList(K_PRODUCTS, replaceById(items, p));
  },

  async duplicateProduct(id: string, nameSuffix: string = " Copy"): Promise<Product> {
    const products = await readList<Product>(K_PRODUCTS);
    const source = products.find((item) => item.id === id);
    if (!source) throw new Error("Produk sumber tidak ditemukan");

    const nextId = makeId("prod");
    const nextProduct: Product = {
      ...source,
      id: nextId,
      nama: `${source.nama}${nameSuffix}`,
      prices: JSON.parse(JSON.stringify(source.prices || {})),
    };
    await writeList(K_PRODUCTS, [...products, nextProduct]);

    const recipes = await readList<Recipe>(K_RECIPES);
    const sourceRecipe = recipes.find((item) => item.productId === id);
    if (sourceRecipe) {
      await writeList(K_RECIPES, [
        ...recipes,
        {
          productId: nextId,
          items: sourceRecipe.items.map((item) => ({ ...item })),
        },
      ]);
    } else {
      await writeList(K_RECIPES, [...recipes, { productId: nextId, items: [] }]);
    }

    return nextProduct;
  },

  async deleteProduct(id: string) {
    const products = await readList<Product>(K_PRODUCTS);
    const recipes = await readList<Recipe>(K_RECIPES);
    await writeList(K_PRODUCTS, products.filter((item) => item.id !== id));
    await writeList(K_RECIPES, recipes
      .filter((item) => item.productId !== id)
      .map((recipe) => ({
        ...recipe,
        items: recipe.items.filter((item) => item.type !== "product" || item.ingredientId !== id),
      })));
  },

  async listRecipes(): Promise<Recipe[]> {
    return (await readList<Recipe>(K_RECIPES)).sort((a, b) => a.productId.localeCompare(b.productId));
  },

  async getRecipe(productId: string): Promise<Recipe | undefined> {
    return (await readList<Recipe>(K_RECIPES)).find((item) => item.productId === productId);
  },

  async saveRecipe(rec: Recipe) {
    const items = await readList<Recipe>(K_RECIPES);
    const exists = items.some((item) => item.productId === rec.productId);
    await writeList(K_RECIPES, exists ? items.map((item) => item.productId === rec.productId ? rec : item) : [...items, rec]);
  },

  async listOverheads(): Promise<Overhead[]> {
    const items = (await readList<Overhead>(K_OVERHEADS)).map(migrateOverhead).sort((a, b) => a.outlet.localeCompare(b.outlet));
    await writeList(K_OVERHEADS, items);
    return items;
  },

  async getOverhead(outlet: Outlet): Promise<Overhead | null> {
    if (!outlet) return null;
    const item = (await readList<Overhead>(K_OVERHEADS)).find((x) => x.outlet === outlet) || null;
    if (!item) return null;
    const migrated = migrateOverhead(item);
    await this.saveOverhead(migrated);
    return migrated;
  },

  async saveOverhead(oh: Overhead) {
    const items = await readList<Overhead>(K_OVERHEADS);
    const exists = items.some((item) => item.outlet === oh.outlet);
    const next = migrateOverhead(oh);
    await writeList(K_OVERHEADS, exists ? items.map((item) => item.outlet === oh.outlet ? next : item) : [...items, next]);
  },

  async listGlobalOperationalCosts(): Promise<GlobalOperationalCost[]> {
    return (await readList<GlobalOperationalCost>(K_GLOBAL_COSTS)).sort((a, b) => a.name.localeCompare(b.name));
  },

  async saveGlobalOperationalCost(cost: GlobalOperationalCost) {
    const items = await readList<GlobalOperationalCost>(K_GLOBAL_COSTS);
    const now = new Date().toISOString();
    const next: GlobalOperationalCost = {
      ...cost,
      amount: Math.max(0, cost.amount || 0),
      installmentAmount: Math.max(0, cost.installmentAmount || 0),
      totalInstallments: Math.max(0, cost.totalInstallments || 0),
      paidInstallments: Math.max(0, cost.paidInstallments || 0),
      createdAt: cost.createdAt || now,
      updatedAt: now,
    };
    const exists = items.some((item) => item.id === next.id);
    await writeList(K_GLOBAL_COSTS, exists ? items.map((item) => item.id === next.id ? next : item) : [...items, next]);
  },

  async deleteGlobalOperationalCost(id: string) {
    const items = await readList<GlobalOperationalCost>(K_GLOBAL_COSTS);
    await writeList(K_GLOBAL_COSTS, items.filter((item) => item.id !== id));
  },

  async listEvents(): Promise<BazarEvent[]> {
    return (await readList<BazarEvent>(K_EVENTS)).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  },

  async getEvent(id: string): Promise<BazarEvent | undefined> {
    return (await readList<BazarEvent>(K_EVENTS)).find((item) => item.id === id);
  },

  async saveEvent(e: BazarEvent) {
    const items = await readList<BazarEvent>(K_EVENTS);
    await writeList(K_EVENTS, replaceById(items, e));
  },

  async deleteEvent(id: string) {
    const items = await readList<BazarEvent>(K_EVENTS);
    await writeList(K_EVENTS, items.filter((item) => item.id !== id));
  },

  async exportDatabase(): Promise<HppDatabaseBackup> {
    return exportDatabaseFrom(this);
  },

  async importDatabase(rawBackup: unknown): Promise<HppDatabaseBackup> {
    return importDatabaseTo(this, rawBackup);
  },

  async previewTenantFee(eventId: string, input: TenantFeeCalculationInput): Promise<TenantFeeCalculation> {
    const event = await this.getEvent(eventId);
    if (!event) throw new Error("Event tidak ditemukan.");
    const [products, recipes, ingredients, overhead] = await Promise.all([
      this.listProducts(),
      this.listRecipes(),
      this.listIngredients(),
      this.getOverhead(event.outlet),
    ]);
    return buildTenantFeeCalculation({ event, input, products, recipes, ingredients, overhead, id: input.id });
  },

  async listTenantFees(eventId: string): Promise<TenantFeeCalculation[]> {
    return (await readList<TenantFeeCalculation>(K_TENANT_FEES))
      .filter((item) => item.bazarEventId === eventId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async listAllTenantFees(): Promise<TenantFeeCalculation[]> {
    return (await readList<TenantFeeCalculation>(K_TENANT_FEES)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async saveTenantFee(eventId: string, input: TenantFeeCalculationInput, calculationId?: string): Promise<TenantFeeCalculation> {
    const event = await this.getEvent(eventId);
    if (!event) throw new Error("Event tidak ditemukan.");
    const existingItems = await readList<TenantFeeCalculation>(K_TENANT_FEES);
    const existing = calculationId ? existingItems.find((item) => item.id === calculationId) : undefined;
    const [products, recipes, ingredients, overhead] = await Promise.all([
      this.listProducts(),
      this.listRecipes(),
      this.listIngredients(),
      this.getOverhead(event.outlet),
    ]);
    const next = buildTenantFeeCalculation({
      event,
      input,
      products,
      recipes,
      ingredients,
      overhead,
      id: calculationId || input.id,
      createdAt: existing?.createdAt || (input as TenantFeeCalculation).createdAt,
    });
    await writeList(K_TENANT_FEES, replaceById(existingItems, next));
    return next;
  },

  async deleteTenantFee(eventId: string, calculationId: string): Promise<void> {
    const items = await readList<TenantFeeCalculation>(K_TENANT_FEES);
    const analyses = await readList<TenantFeeAiAnalysis>(K_TENANT_AI);
    await writeList(K_TENANT_FEES, items.filter((item) => item.id !== calculationId || item.bazarEventId !== eventId));
    await writeList(K_TENANT_AI, analyses.filter((item) => item.tenantFeeCalculationId !== calculationId));
  },

  async duplicateTenantFee(eventId: string, calculationId: string): Promise<TenantFeeCalculation> {
    const source = (await this.listTenantFees(eventId)).find((item) => item.id === calculationId);
    if (!source) throw new Error("Skenario tidak ditemukan.");
    return this.saveTenantFee(eventId, { ...source, id: undefined, notes: `Copy dari ${source.id}` });
  },

  async generateTenantFeeAiAnalysis(eventId: string, calculationId: string): Promise<TenantFeeAiAnalysis> {
    const calculation = (await this.listTenantFees(eventId)).find((item) => item.id === calculationId);
    if (!calculation) throw new Error("Skenario tidak ditemukan.");
    const apiKey = await storage.secureGet(K_OPENAI_API_KEY, "");
    if (!apiKey) throw new Error("Isi OpenAI API key dulu di bagian AI Analysis Key.");
    const analysis = await generateTenantFeeAiWithOpenAI(calculation, String(apiKey));
    await this.saveTenantFeeAiAnalysis(analysis);
    return analysis;
  },

  async getLatestTenantFeeAiAnalysis(_eventId: string, calculationId: string): Promise<TenantFeeAiAnalysis | null> {
    const rows = (await readList<TenantFeeAiAnalysis>(K_TENANT_AI))
      .filter((item) => item.tenantFeeCalculationId === calculationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows[0] || null;
  },

  async listAllTenantFeeAiAnalyses(): Promise<TenantFeeAiAnalysis[]> {
    return (await readList<TenantFeeAiAnalysis>(K_TENANT_AI)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveTenantFeeAiAnalysis(item: TenantFeeAiAnalysis): Promise<void> {
    const items = await readList<TenantFeeAiAnalysis>(K_TENANT_AI);
    await writeList(K_TENANT_AI, replaceById(items, item));
  },

  async setOpenAiApiKey(apiKey: string): Promise<void> {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      await storage.secureRemove(K_OPENAI_API_KEY);
      return;
    }
    const saved = await storage.secureSet(K_OPENAI_API_KEY, trimmed);
    if (!saved) throw new Error('API key tidak dapat disimpan dengan aman. Untuk web, AI Analysis memerlukan layanan backend.');
  },

  async hasOpenAiApiKey(): Promise<boolean> {
    return !!(await storage.secureGet(K_OPENAI_API_KEY, ""));
  },

  async removeOpenAiApiKey(): Promise<void> {
    await storage.secureRemove(K_OPENAI_API_KEY);
  },
};

const remoteRepo = {
  async ensureSeed() {
    await apiRequest<{ ok: boolean }>("/seed/ensure", { method: "POST" });
  },

  async resetSeed() {
    await apiRequest<{ ok: boolean }>("/seed/reset", { method: "POST" });
  },

  async getActiveOutlet(): Promise<Outlet> {
    const result = await apiRequest<{ outlet: Outlet }>("/active-outlet");
    if (result.outlet) return result.outlet;
    const outlets = await this.listOutlets();
    const first = outlets[0] || "";
    if (first) await this.setActiveOutlet(first);
    return first;
  },

  async setActiveOutlet(outlet: Outlet) {
    await apiRequest<{ outlet: Outlet }>("/active-outlet", {
      method: "PUT",
      body: JSON.stringify({ outlet }),
    });
  },

  async listOutlets(): Promise<Outlet[]> {
    return apiRequest<Outlet[]>("/outlets");
  },

  async createOutlet(outlet: Outlet): Promise<Overhead> {
    const name = outlet.trim();
    if (!name) throw new Error("Nama outlet wajib diisi");
    const existing = await this.getOverhead(name);
    if (existing) {
      await this.setActiveOutlet(name);
      return existing;
    }
    const item: Overhead = {
      outlet: name,
      sewa: 0,
      gaji: 0,
      listrik: 0,
      air: 0,
      internet: 0,
      marketing: 0,
      lain: 0,
      targetSalesPerMonth: 1,
      costs: defaultOperationalCosts(name),
      allocationMethod: "per_product",
      roundPriceTo: 500,
      pricingProfile: "coffee_shop",
      customTargetFoodCost: 30,
      projectedRevenue: 0,
      targetMonthlyProfit: 0,
      totalInitialInvestment: 0,
      userTargetRevenue: 0,
    };
    await this.saveOverhead(item);
    await this.setActiveOutlet(name);
    return item;
  },

  async listIngredients(): Promise<Ingredient[]> {
    return apiRequest<Ingredient[]>("/ingredients");
  },

  async saveIngredient(ing: Ingredient) {
    await apiRequest<Ingredient>(`/ingredients/${encodeURIComponent(ing.id)}`, {
      method: "PUT",
      body: JSON.stringify(ing),
    });
  },

  async deleteIngredient(id: string) {
    await apiRequest<{ ok: boolean }>(`/ingredients/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  async listProducts(): Promise<Product[]> {
    return apiRequest<Product[]>("/products");
  },

  async saveProduct(p: Product) {
    await apiRequest<Product>(`/products/${encodeURIComponent(p.id)}`, {
      method: "PUT",
      body: JSON.stringify(p),
    });
  },

  async duplicateProduct(id: string, nameSuffix: string = " Copy"): Promise<Product> {
    const products = await this.listProducts();
    const source = products.find((item) => item.id === id);
    if (!source) throw new Error("Produk sumber tidak ditemukan");

    const nextId = makeId("prod");
    const nextProduct: Product = {
      ...source,
      id: nextId,
      nama: `${source.nama}${nameSuffix}`,
      prices: JSON.parse(JSON.stringify(source.prices || {})),
    };
    await this.saveProduct(nextProduct);

    const sourceRecipe = await this.getRecipe(id);
    await this.saveRecipe({
      productId: nextId,
      items: sourceRecipe ? sourceRecipe.items.map((item) => ({ ...item })) : [],
    });

    return nextProduct;
  },

  async deleteProduct(id: string) {
    await apiRequest<{ ok: boolean }>(`/products/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  async listRecipes(): Promise<Recipe[]> {
    return apiRequest<Recipe[]>("/recipes");
  },

  async getRecipe(productId: string): Promise<Recipe | undefined> {
    const recipe = await apiRequest<Recipe | null>(`/recipes/${encodeURIComponent(productId)}`);
    return recipe || undefined;
  },

  async saveRecipe(rec: Recipe) {
    await apiRequest<Recipe>(`/recipes/${encodeURIComponent(rec.productId)}`, {
      method: "PUT",
      body: JSON.stringify(rec),
    });
  },

  async listOverheads(): Promise<Overhead[]> {
    const items = await apiRequest<Overhead[]>("/overheads");
    return items.map(migrateOverhead).sort((a, b) => a.outlet.localeCompare(b.outlet));
  },

  async getOverhead(outlet: Outlet): Promise<Overhead | null> {
    if (!outlet) return null;
    const item = await apiRequest<Overhead | null>(`/overheads/${encodeURIComponent(outlet)}`);
    return item ? migrateOverhead(item) : null;
  },

  async saveOverhead(oh: Overhead) {
    const next = migrateOverhead(oh);
    await apiRequest<Overhead>(`/overheads/${encodeURIComponent(next.outlet)}`, {
      method: "PUT",
      body: JSON.stringify(next),
    });
  },

  async listGlobalOperationalCosts(): Promise<GlobalOperationalCost[]> {
    return apiRequest<GlobalOperationalCost[]>("/global-operational-costs");
  },

  async saveGlobalOperationalCost(cost: GlobalOperationalCost) {
    const now = new Date().toISOString();
    const next: GlobalOperationalCost = {
      ...cost,
      amount: Math.max(0, cost.amount || 0),
      installmentAmount: Math.max(0, cost.installmentAmount || 0),
      totalInstallments: Math.max(0, cost.totalInstallments || 0),
      paidInstallments: Math.max(0, cost.paidInstallments || 0),
      createdAt: cost.createdAt || now,
      updatedAt: now,
    };
    await apiRequest<GlobalOperationalCost>(`/global-operational-costs/${encodeURIComponent(next.id)}`, {
      method: "PUT",
      body: JSON.stringify(next),
    });
  },

  async deleteGlobalOperationalCost(id: string) {
    await apiRequest<{ ok: boolean }>(`/global-operational-costs/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  async listEvents(): Promise<BazarEvent[]> {
    return apiRequest<BazarEvent[]>("/bazar-events");
  },

  async getEvent(id: string): Promise<BazarEvent | undefined> {
    const event = await apiRequest<BazarEvent | null>(`/bazar-events/${encodeURIComponent(id)}`);
    return event || undefined;
  },

  async saveEvent(e: BazarEvent) {
    await apiRequest<BazarEvent>(`/bazar-events/${encodeURIComponent(e.id)}`, {
      method: "PUT",
      body: JSON.stringify(e),
    });
  },

  async deleteEvent(id: string) {
    await apiRequest<{ ok: boolean }>(`/bazar-events/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  async exportDatabase(): Promise<HppDatabaseBackup> {
    return exportDatabaseFrom(this);
  },

  async importDatabase(rawBackup: unknown): Promise<HppDatabaseBackup> {
    return importDatabaseTo(this, rawBackup);
  },

  async previewTenantFee(eventId: string, input: TenantFeeCalculationInput): Promise<TenantFeeCalculation> {
    return apiRequest<TenantFeeCalculation>(`/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations/preview`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async listTenantFees(eventId: string): Promise<TenantFeeCalculation[]> {
    return apiRequest<TenantFeeCalculation[]>(`/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations`);
  },

  async listAllTenantFees(): Promise<TenantFeeCalculation[]> {
    const events = await this.listEvents();
    const groups = await Promise.all(events.map((event) => this.listTenantFees(event.id)));
    return groups.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async saveTenantFee(eventId: string, input: TenantFeeCalculationInput, calculationId?: string): Promise<TenantFeeCalculation> {
    const path = calculationId
      ? `/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations/${encodeURIComponent(calculationId)}`
      : `/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations`;
    return apiRequest<TenantFeeCalculation>(path, {
      method: calculationId ? "PUT" : "POST",
      body: JSON.stringify(input),
    });
  },

  async deleteTenantFee(eventId: string, calculationId: string): Promise<void> {
    await apiRequest<{ ok: boolean }>(`/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations/${encodeURIComponent(calculationId)}`, { method: "DELETE" });
  },

  async duplicateTenantFee(eventId: string, calculationId: string): Promise<TenantFeeCalculation> {
    return apiRequest<TenantFeeCalculation>(`/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations/${encodeURIComponent(calculationId)}/duplicate`, { method: "POST" });
  },

  async generateTenantFeeAiAnalysis(eventId: string, calculationId: string): Promise<TenantFeeAiAnalysis> {
    return apiRequest<TenantFeeAiAnalysis>(`/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations/${encodeURIComponent(calculationId)}/ai-analysis`, { method: "POST" });
  },

  async getLatestTenantFeeAiAnalysis(eventId: string, calculationId: string): Promise<TenantFeeAiAnalysis | null> {
    return apiRequest<TenantFeeAiAnalysis | null>(`/bazar-events/${encodeURIComponent(eventId)}/tenant-fee-calculations/${encodeURIComponent(calculationId)}/ai-analysis/latest`);
  },

  async listAllTenantFeeAiAnalyses(): Promise<TenantFeeAiAnalysis[]> {
    const fees = await this.listAllTenantFees();
    const rows = await Promise.all(fees.map((fee) => this.getLatestTenantFeeAiAnalysis(fee.bazarEventId, fee.id)));
    return rows.filter((item): item is TenantFeeAiAnalysis => !!item).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveTenantFeeAiAnalysis(_item: TenantFeeAiAnalysis): Promise<void> {
    return;
  },

  async setOpenAiApiKey(apiKey: string): Promise<void> {
    await localRepo.setOpenAiApiKey(apiKey);
  },

  async hasOpenAiApiKey(): Promise<boolean> {
    return localRepo.hasOpenAiApiKey();
  },

  async removeOpenAiApiKey(): Promise<void> {
    await localRepo.removeOpenAiApiKey();
  },

};

export const repo = shouldUseRemoteRepo() ? remoteRepo : localRepo;
export const isOfflineMode = !shouldUseRemoteRepo();
export const operationsRepo = createOperationsRepo(async () => {
  if (!isOfflineMode) throw new Error('Harga Platform tersedia dalam mode APK offline.');
  return { products: await repo.listProducts(), recipes: await repo.listRecipes(), ingredients: await repo.listIngredients() };
});

export function makeId(prefix: string = "id"): string {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}
