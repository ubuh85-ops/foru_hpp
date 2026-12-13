import { storage } from '../utils/storage';
import { audit, authorize, clone, emptyOperations, LocalRole, Master, OperationsState, PlatformConfig, PriceRecord, PricingEngine, productCost, recalculate, uid } from './operations';

export const OPERATIONS_KEY = 'hpp.operations.v1';
let pending: Promise<unknown> = Promise.resolve();
async function readSnapshot(): Promise<OperationsState> {
  const raw = await storage.getItem(OPERATIONS_KEY, '');
  if (!raw) return emptyOperations();
  let state = JSON.parse(raw);
  // Each AsyncStorage row stays small, including legacy backup data. The manifest
  // switches only after all chunks are written, preserving the previous snapshot.
  if (state.storageVersion === 2) {
    const parts = await Promise.all(state.keys.map((key: string) => storage.getItem(key, '')));
    if (parts.some((part: unknown) => typeof part !== 'string' || !part)) throw new Error('Data lokal tidak lengkap. Pulihkan backup.');
    state = JSON.parse(parts.join(''));
  }
  if (state.version !== 1 || !['platforms', 'prices', 'audit'].every(k => Array.isArray(state[k]))) throw new Error('Data harga platform tidak valid. Pulihkan backup.');
  return state;
}
async function writeSnapshot(state: OperationsState) {
  const previous = await storage.getItem(OPERATIONS_KEY, '');
  const serialized = JSON.stringify(state); const keys: string[] = []; const revision = uid();
  try {
    for (let offset = 0; offset < serialized.length; offset += 200000) {
      const key = `${OPERATIONS_KEY}.${revision}.${keys.length}`; keys.push(key);
      if (!await storage.setItem(key, serialized.slice(offset, offset + 200000))) throw new Error('Data gagal disimpan. Periksa ruang penyimpanan.');
    }
    if (!await storage.setItem(OPERATIONS_KEY, JSON.stringify({ storageVersion: 2, keys }))) throw new Error('Data gagal disimpan. Periksa ruang penyimpanan.');
  } catch (error) {
    await Promise.all(keys.map(key => storage.removeItem(key))); throw error;
  }
  if (previous) {
    const old = JSON.parse(previous);
    if (old.storageVersion === 2) await Promise.all(old.keys.map((key: string) => storage.removeItem(key)));
  }
}
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = pending.then(fn);
  pending = run.catch(() => undefined);
  return run;
}
export function readOperations(): Promise<OperationsState> { return enqueue(readSnapshot); }
export function writeOperations(state: OperationsState): Promise<void> { return enqueue(() => writeSnapshot(state)); }
export function mutateOperations<T>(fn: (state: OperationsState) => T | Promise<T>): Promise<T> {
  return enqueue(async () => { const state = await readSnapshot(); const before = JSON.stringify(state); const result = await fn(state); if (JSON.stringify(state) !== before) await writeSnapshot(state); return result; });
}
export function createOperationsRepo(master: () => Promise<Master>) {
  return {
    async load() {
      const data = await master();
      return mutateOperations(state => { recalculate(state, data, 'Perangkat lokal'); return clone(state); });
    },
    async platform(config: PlatformConfig, role: LocalRole, actor: string) {
      authorize(role, 'pricing'); PricingEngine.validate(config);
      if (!config.name.trim()) throw new Error('Nama platform wajib diisi.');
      const data = await master();
      return mutateOperations(state => { const old = state.platforms.find(p => p.id === config.id); state.platforms = [...state.platforms.filter(p => p.id !== config.id), clone(config)]; audit(state, actor, 'Platform fee changed', old, config); recalculate(state, data, actor); });
    },
    async calculate(productId: string, platformId: string, outlet: string, packaging: number, role: LocalRole, actor: string) {
      authorize(role, 'pricing'); const data = await master(); const hpp = productCost(productId, data);
      return mutateOperations(state => {
        const config = state.platforms.find(p => p.id === platformId && p.active && (!p.outlet || p.outlet === outlet));
        if (!config) throw new Error('Platform tidak aktif atau tidak berlaku untuk outlet ini.');
        const old = state.prices.find(p => p.productId === productId && p.platformId === platformId && p.outlet === outlet);
        const row: PriceRecord = { id: old?.id || uid(), productId, platformId, outlet, packaging,
          currentPrice: old?.currentPrice ?? 0, ...PricingEngine.recommend(hpp, packaging, config),
          calculatedAt: new Date().toISOString(), fingerprint: JSON.stringify([hpp, packaging, config]), requiresReview: true };
        state.prices = [...state.prices.filter(p => p.id !== row.id), row]; audit(state, actor, 'Price recommendation', old, row);
      });
    },
    async apply(id: string, level: 'minimumSafePrice' | 'recommendedPrice' | 'promoSafePrice', expectedPrice: number, role: LocalRole, actor: string, confirmed: boolean) {
      authorize(role, 'pricing'); if (!confirmed) throw new Error('Konfirmasi Owner diperlukan.');
      const data = await master();
      return mutateOperations(state => {
        recalculate(state, data, actor);
        const price = state.prices.find(p => p.id === id);
        const config = state.platforms.find(p => p.id === price?.platformId);
        if (!price || price.error || !config?.active || (config.outlet && config.outlet !== price.outlet) || price[level] !== expectedPrice) throw new Error('Rekomendasi berubah atau tidak valid. Tinjau kembali.');
        const old = clone(price); price.currentPrice = price[level]; price.requiresReview = false;
        audit(state, actor, 'Selling price approved', old, price);
      });
    },
  };
}
