const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const assert = require('assert/strict');
const root = path.resolve(__dirname, '..');
const cache = {};
const memory = new Map();
let failWrite = false;
let failManifest = false;
const storage = { getItem: async (k, fallback) => memory.get(k) ?? fallback, setItem: async (k, v) => { if (failWrite || (failManifest && k === 'hpp.operations.v1')) return false; memory.set(k, v); return true; }, removeItem: async k => { memory.delete(k); return true; } };
function load(file) {
  file = path.resolve(root, file);
  if (cache[file]) return cache[file].exports;
  const mod = { exports: {} }; cache[file] = mod;
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const req = id => id.includes('utils/storage') ? { storage } : id === './tenantFee' ? {} : id.startsWith('.') ? load(path.resolve(path.dirname(file), id + '.ts')) : require(id);
  new Function('require', 'module', 'exports', output)(req, mod, mod.exports);
  return mod.exports;
}
const op = load('src/data/operations.ts');
const persistence = load('src/data/operationsRepo.ts');
const c = { id: 'go', name: 'GoFood', outlet: '', active: true, commission: 20, additionalFee: 0, discount: 10, merchantShare: 50, minimumMargin: 10, targetMargin: 40, rounding: 500 };
const master = { products: [{ id: 'p', nama: 'Kopi', kategori: 'Coffee', prices: {} }], recipes: [{ productId: 'p', items: [{ ingredientId: 'milk', qty: 100 }] }], ingredients: [{ id: 'milk', nama: 'Milk', hargaBeli: 40000, jumlahBeli: 2, nilaiKonversi: 1000, satuanPakai: 'ml' }] };
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('PASS', name); }
async function main() {
  await test('fee / merchant-funded promo / net margin', () => {
    const s = op.PricingEngine.simulate(6700, 1500, 25000, c);
    assert.equal(s.customerPays, 22500); assert.equal(s.platformFee, 5000); assert.equal(s.merchantPromoCost, 1250);
    assert.equal(s.netRevenue, 18750); assert.equal(s.profit, 10550); assert(Math.abs(s.margin - 56.2666666667) < 1e-6);
  });
  await test('recommendation rounds UP and meets targets', () => {
    const r = op.PricingEngine.recommend(6700, 1500, c);
    assert.equal(r.minimumSafePrice, 11500); assert.equal(r.recommendedPrice, 17500); assert.equal(r.promoSafePrice, 18500);
    assert(op.PricingEngine.simulate(6700, 1500, r.promoSafePrice, c).margin >= 40);
    assert(op.PricingEngine.simulate(6700, 1500, r.promoSafePrice - 500, c).margin < 40);
  });
  await test('rounding invariants over varied costs and rates', () => {
    for (const cost of [1, 2000, 6700, 9876.54, 50000]) for (const fee of [0, 15, 30, 49]) for (const margin of [10, 40, 65]) {
      const cfg = { ...c, commission: fee, targetMargin: margin };
      const r = op.PricingEngine.recommend(cost, 1500, cfg);
      assert(r.promoSafePrice % cfg.rounding === 0);
      assert(op.PricingEngine.simulate(cost, 1500, r.promoSafePrice, cfg).margin + 1e-9 >= margin);
    }
  });
  await test('additional fee and fully subsidized promo', () => {
    const s = op.PricingEngine.simulate(100, 0, 1000, { ...c, additionalFee: 5, merchantShare: 0 });
    assert.equal(s.additionalFee, 50); assert.equal(s.merchantPromoCost, 0); assert.equal(s.netRevenue, 750);
  });
  await test('invalid / impossible / NaN inputs rejected', () => {
    for (const patch of [{ commission: 100 }, { discount: NaN }, { rounding: 0 }, { targetMargin: 100 }, { minimumMargin: 50 }, { additionalFee: 90 }]) assert.throws(() => op.PricingEngine.validate({ ...c, ...patch }));
    assert.throws(() => op.PricingEngine.recommend(0, 0, c)); assert.throws(() => op.PricingEngine.simulate(-1, 0, 1, c));
  });
  await test('loss, warning, healthy and zero revenue', () => {
    assert.equal(op.PricingEngine.simulate(100, 0, 0, c).margin, null);
    assert.equal(op.PricingEngine.simulate(100, 0, 100, c).status, 'Loss');
    assert.equal(op.PricingEngine.simulate(100, 0, 150, c).status, 'Warning');
    assert.equal(op.PricingEngine.simulate(100, 0, 300, c).status, 'Healthy');
  });
  await test('HPP honors purchase quantity and nested recipes', () => {
    assert.equal(op.productCost('p', master), 2000);
    const m = op.clone(master); m.products.push({ id: 'child' }); m.recipes.push({ productId: 'child', items: [{ ingredientId: 'p', type: 'product', qty: 2 }] });
    assert.equal(op.productCost('child', m), 4000);
    m.recipes[0].items = [{ ingredientId: 'child', type: 'product', qty: 1 }]; assert.throws(() => op.productCost('p', m));
  });
  await test('missing ingredients block pricing', () => { const m = op.clone(master); m.ingredients = []; assert.throws(() => op.productCost('p', m)); });
  const api = persistence.createOperationsRepo(async () => op.clone(master));
  await test('price calculation never applies selling price', async () => {
    await api.platform(c, 'Owner', 'A'); await api.calculate('p', 'go', 'HUIS', 500, 'Owner', 'A');
    const row = (await api.load()).prices[0]; assert.equal(row.currentPrice, 0); assert(row.requiresReview);
  });
  await test('approval needs owner and explicit confirmation', async () => {
    const row = (await api.load()).prices[0];
    await assert.rejects(api.apply(row.id, 'recommendedPrice', row.recommendedPrice, 'Leader', 'B', true));
    await assert.rejects(api.apply(row.id, 'recommendedPrice', row.recommendedPrice, 'Owner', 'A', false));
    await api.apply(row.id, 'recommendedPrice', row.recommendedPrice, 'Owner', 'A', true);
    assert.equal((await api.load()).prices[0].currentPrice, row.recommendedPrice);
  });
  await test('HPP change recalculates but preserves approved price', async () => {
    const before = (await api.load()).prices[0]; master.ingredients[0].hargaBeli *= 2;
    const row = (await api.load()).prices[0]; assert(row.recommendedPrice > before.recommendedPrice); assert.equal(row.currentPrice, before.currentPrice); assert(row.requiresReview);
    await assert.rejects(api.apply(row.id, 'recommendedPrice', before.recommendedPrice, 'Owner', 'A', true));
  });
  await test('config change recalculates and inactive config cannot apply', async () => {
    await api.platform({ ...c, commission: 40 }, 'Owner', 'A'); const row = (await api.load()).prices[0]; assert(row.requiresReview);
    await api.platform({ ...c, active: false }, 'Owner', 'A'); await assert.rejects(api.apply(row.id, 'recommendedPrice', row.recommendedPrice, 'Owner', 'A', true));
  });
  await test('serialized writes preserve concurrent platform changes', async () => {
    await Promise.all([api.platform({ ...c, id: 'one' }, 'Owner', 'A'), api.platform({ ...c, id: 'two' }, 'Owner', 'A')]);
    const state = await api.load(); assert(state.platforms.some(p => p.id === 'one')); assert(state.platforms.some(p => p.id === 'two'));
  });
  await test('JSON backup roundtrip includes audit and snapshots', async () => {
    const state = await api.load(); const backup = JSON.stringify(state); await persistence.writeOperations(JSON.parse(backup)); assert.deepEqual(await persistence.readOperations(), state);
    assert(state.audit.some(a => a.action === 'Selling price approved'));
  });
  await test('storage failure reported, not success', async () => { failWrite = true; await assert.rejects(api.platform(c, 'Owner', 'A')); failWrite = false; });
  const { repo, operationsRepo } = load('src/data/repo.ts');
  await test('existing repository edits trigger pricing recalculation', async () => {
    await repo.saveProduct(master.products[0]); await repo.saveIngredient(master.ingredients[0]); await repo.saveRecipe(master.recipes[0]);
    await operationsRepo.platform(c, 'Owner', 'A'); await operationsRepo.calculate('p', 'go', 'HUIS', 500, 'Owner', 'A');
    const before = (await persistence.readOperations()).prices[0].recommendedPrice;
    await repo.saveRecipe({ productId: 'p', items: [{ ingredientId: 'milk', qty: 300 }] });
    assert((await persistence.readOperations()).prices[0].recommendedPrice > before);
  });
  await test('full database backup v3 restores pricing and preserves legacy payload', async () => {
    const legacy = await persistence.readOperations(); legacy.sops = [{ id: 'legacy-sop', title: 'Old backup only' }]; await persistence.writeOperations(legacy);
    const backup = await repo.exportDatabase(); assert.equal(backup.version, 3); assert(backup.data.operations.sops.length > 0);
    await repo.importDatabase(backup); const after = await repo.exportDatabase(); assert.deepEqual(after.data.operations, backup.data.operations);
  });
  await test('legacy backup v2 remains importable', async () => {
    const backup = await repo.exportDatabase(); backup.version = 2; delete backup.data.operations;
    await repo.importDatabase(backup); assert.equal((await persistence.readOperations()).sops, undefined); assert.equal((await repo.listProducts()).length, 1);
  });
  await test('large photo snapshots use small storage rows', async () => {
    const data = await persistence.readOperations();
    data.sops = [{ id: 'legacy', photo: 'data:image/png;base64,' + 'A'.repeat(600000) }];
    await persistence.writeOperations(data);
    const manifest = JSON.parse(memory.get('hpp.operations.v1')); assert(manifest.keys.length > 3);
    for (const key of manifest.keys) assert(memory.get(key).length <= 200000);
    assert.deepEqual(await persistence.readOperations(), data);
  });
  await test('failed snapshot switch preserves committed data and cleans partial chunks', async () => {
    const before = await persistence.readOperations(); const keys = [...memory.keys()].sort();
    const next = op.clone(before); next.sops[0].title = 'Should not persist'; failManifest = true;
    await assert.rejects(persistence.writeOperations(next)); failManifest = false;
    assert.deepEqual(await persistence.readOperations(), before); assert.deepEqual([...memory.keys()].sort(), keys);
  });
  console.log(`${passed} operations tests passed`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
