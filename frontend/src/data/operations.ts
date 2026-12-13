import { Ingredient, Product, Recipe } from './types';
import { recipeHPP } from './compute';

export type LocalRole = 'Owner' | 'Leader' | 'Crew';
export type PlatformConfig = {
  id: string; name: string; outlet: string; active: boolean;
  commission: number; additionalFee: number; discount: number; merchantShare: number;
  minimumMargin: number; targetMargin: number; rounding: number;
};
export type PriceRecord = {
  id: string; productId: string; platformId: string; outlet: string; packaging: number;
  currentPrice: number; minimumSafePrice: number; recommendedPrice: number; promoSafePrice: number;
  fingerprint: string; calculatedAt: string; requiresReview: boolean; error?: string;
};
export type Audit = { id: string; at: string; actor: string; action: string; oldValue: unknown; newValue: unknown };
export type OperationsState = { version: 1; sops?: unknown[]; // Legacy backup payload; no active SOP feature.
 platforms: PlatformConfig[]; prices: PriceRecord[]; audit: Audit[] };
export type Master = { products: Product[]; recipes: Recipe[]; ingredients: Ingredient[] };
export const emptyOperations = (): OperationsState => ({ version: 1, platforms: [], prices: [], audit: [] });
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const check = (condition: boolean, message: string) => { if (!condition) throw new Error(message); };
const nonnegative = (n: number) => Number.isFinite(n) && n >= 0;
export function authorize(role: LocalRole, _action: 'pricing') {
  check(role === 'Owner', 'Tindakan ini hanya tersedia untuk Owner.');
}

export class PricingEngine {
  static validate(c: PlatformConfig) {
    [c.commission, c.additionalFee, c.discount, c.merchantShare, c.minimumMargin, c.targetMargin].forEach(n => check(nonnegative(n) && n <= 100, 'Persentase harus 0–100.'));
    check(c.targetMargin < 100 && c.minimumMargin <= c.targetMargin, 'Margin minimum harus ≤ target, dan target < 100%.');
    check(Number.isInteger(c.rounding) && c.rounding >= 1, 'Pembulatan harus bilangan bulat ≥ Rp1.');
    check(c.commission + c.additionalFee + c.discount * c.merchantShare / 100 < 100, 'Fee dan promo menghabiskan seluruh pendapatan.');
  }
  static simulate(hpp: number, packaging: number, price: number, c: PlatformConfig) {
    this.validate(c);
    [hpp, packaging, price].forEach(n => check(nonnegative(n), 'Biaya dan harga harus angka valid ≥ 0.'));
    const platformFee = price * c.commission / 100;
    const additionalFee = price * c.additionalFee / 100;
    const merchantPromoCost = price * c.discount / 100 * c.merchantShare / 100;
    const netRevenue = price - platformFee - additionalFee - merchantPromoCost;
    const profit = netRevenue - hpp - packaging;
    const margin = netRevenue > 0 ? profit / netRevenue * 100 : null;
    return { customerPays: price * (1 - c.discount / 100), platformFee, additionalFee, merchantPromoCost,
      netRevenue, hpp, packaging, profit, margin,
      status: profit <= 0 ? 'Loss' : margin !== null && margin + 1e-9 >= c.targetMargin ? 'Healthy' : 'Warning' };
  }
  static recommend(hpp: number, packaging: number, c: PlatformConfig) {
    this.validate(c);
    check(nonnegative(hpp) && nonnegative(packaging) && hpp + packaging > 0, 'Lengkapi HPP sebelum menghitung harga.');
    const retained = 1 - (c.commission + c.additionalFee) / 100;
    const cost = hpp + packaging;
    const round = (margin: number, retention: number) => {
      const raw = cost / ((1 - margin / 100) * retention);
      let price = Math.ceil(raw / c.rounding) * c.rounding;
      // Verify after rounding so floating-point noise cannot yield an unsafe price.
      if ((price * retention - cost) / (price * retention) * 100 + 1e-9 < margin) price += c.rounding;
      check(Number.isSafeInteger(price), 'Harga di luar rentang yang didukung.');
      return price;
    };
    return { minimumSafePrice: round(c.minimumMargin, retained), recommendedPrice: round(c.targetMargin, retained),
      promoSafePrice: round(c.targetMargin, retained - c.discount * c.merchantShare / 10000) };
  }
}

export function validateRecipe(productId: string, master: Master, visited = new Set<string>()) {
  check(!visited.has(productId), 'Resep memiliki referensi berulang.');
  const next = new Set(visited).add(productId);
  const recipe = master.recipes.find(r => r.productId === productId);
  check(!!recipe?.items.length, 'Resep belum memiliki bahan.');
  for (const item of recipe!.items) {
    check(nonnegative(item.qty) && item.qty > 0, 'Kuantitas bahan harus > 0.');
    if (item.type === 'product') {
      check(master.products.some(p => p.id === item.ingredientId), 'Produk resep tidak ditemukan.');
      validateRecipe(item.ingredientId, master, next);
    } else {
      const ingredient = master.ingredients.find(i => i.id === item.ingredientId);
      check(!!ingredient && nonnegative(ingredient.hargaBeli) && ingredient.jumlahBeli > 0 && ingredient.nilaiKonversi > 0, 'Bahan atau konversi resep belum valid.');
    }
  }
}
export function productCost(productId: string, master: Master) {
  validateRecipe(productId, master);
  return recipeHPP(master.recipes.find(r => r.productId === productId), master.ingredients, { products: master.products, recipes: master.recipes });
}
export function audit(state: OperationsState, actor: string, action: string, oldValue: unknown, newValue: unknown) {
  const snapshot = (value: unknown) => JSON.parse(JSON.stringify(value ?? null, (key, entry) => (key === 'image' || key === 'photo') && typeof entry === 'string' ? `[foto ${entry.length} karakter]` : entry));
  state.audit.push({ id: uid(), at: new Date().toISOString(), actor, action, oldValue: snapshot(oldValue), newValue: snapshot(newValue) });
}
export function recalculate(state: OperationsState, master: Master, actor: string) {
  for (const price of state.prices) {
    const config = state.platforms.find(p => p.id === price.platformId);
    if (!config) continue;
    try {
      const hpp = productCost(price.productId, master);
      const fingerprint = JSON.stringify([hpp, price.packaging, config]);
      if (price.fingerprint !== fingerprint || price.error) {
        const before = clone(price);
        Object.assign(price, PricingEngine.recommend(hpp, price.packaging, config), { fingerprint, calculatedAt: new Date().toISOString(), requiresReview: true, error: undefined });
        audit(state, actor, 'Pricing recalculated / review required', before, price);
      }
    } catch (error) {
      price.error = (error as Error).message; price.requiresReview = true;
    }
  }
}
