import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Card, Field, Input, PrimaryButton, SecondaryButton } from './ui';
import { COLORS } from '../theme';
import { operationsRepo, repo } from '../data/repo';
import { clone, emptyOperations, Master, OperationsState, PlatformConfig, PriceRecord, PricingEngine, productCost, uid } from '../data/operations';

const money = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
const initialConfig = (): PlatformConfig => ({ id: uid(), name: '', outlet: '', active: true, commission: 0, additionalFee: 0, discount: 0, merchantShare: 0, minimumMargin: 10, targetMargin: 40, rounding: 500 });

/** Product-scoped pricing, embedded inside Edit Produk. No product selector. */
export function ProductPlatformPricing({ productId }: { productId: string }) {
  const role = 'Owner' as const;
  const [actor, setActor] = useState('Owner lokal');
  const [state, setState] = useState<OperationsState>(emptyOperations());
  const [master, setMaster] = useState<Master>({ products: [], recipes: [], ingredients: [] });
  const [outlet, setOutlet] = useState('');
  const [config, setConfig] = useState<PlatformConfig>(initialConfig);
  const [packaging, setPackaging] = useState('0');
  const [selling, setSelling] = useState('25000');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmation, setConfirmation] = useState<{ text: string; run: () => Promise<void> } | null>(null);
  const load = useCallback(async () => {
    const [data, products, recipes, ingredients, activeOutlet] = await Promise.all([operationsRepo.load(), repo.listProducts(), repo.listRecipes(), repo.listIngredients(), repo.getActiveOutlet()]);
    const current = products.find(p => p.id === productId);
    const enabled = Object.keys(current?.prices || {}).filter(o => current?.prices[o]?.available);
    setState(data); setMaster({ products, recipes, ingredients });
    setOutlet(previous => enabled.includes(previous) ? previous : enabled.includes(activeOutlet) ? activeOutlet : enabled[0] || '');
  }, [productId]);
  useEffect(() => { load().catch(e => setError(e.message)).finally(() => setLoading(false)); }, [load]);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const product = master.products.find(p => p.id === productId);
  const outlets = Object.keys(product?.prices || {}).filter(o => product?.prices[o]?.available);
  const priceRows = state.prices.filter(p => p.productId === productId && p.outlet === outlet);
  const selectPlatform = (platform: PlatformConfig) => {
    setConfig(clone(platform)); setConfirmation(null);
    const row = priceRows.find(p => p.platformId === platform.id);
    setPackaging(String(row?.packaging ?? 0));
    setSelling(String(row?.currentPrice || product?.prices[outlet]?.hargaJual || 25000));
  };
  let hpp = 0; let costError = product ? '' : 'Produk belum tersimpan.';
  try { if (product) hpp = productCost(productId, master); } catch (e) { costError = (e as Error).message; }
  let simulation: ReturnType<typeof PricingEngine.simulate> | null = null;
  let pricingError = costError;
  try { if (!costError) simulation = PricingEngine.simulate(hpp, Number(packaging), Number(selling), config); } catch (e) { pricingError = (e as Error).message; }
  const apply = (row: PriceRecord, level: 'minimumSafePrice' | 'recommendedPrice' | 'promoSafePrice') => setConfirmation({
    text: `Terapkan ${money(row[level])} sebagai harga ${state.platforms.find(c => c.id === row.platformId)?.name} untuk ${product?.nama}, outlet ${outlet}?`,
    run: async () => operationsRepo.apply(row.id, level, row[level], role, actor, true),
  });
  if (loading) return <Text>Memuat harga platform…</Text>;
  if (!product) return <Text style={styles.error}>{error || 'Produk tidak ditemukan.'}</Text>;
  return <View testID="product-platform-pricing" style={styles.content}>
    <Text style={styles.heading}>Harga Platform • {product.nama}</Text>
    <Text style={styles.hint}>Atur harga online untuk produk ini. Nama dan outlet mengikuti data produk yang sudah disimpan. Pilih outlet, konfigurasi fee, lalu hitung dan setujui rekomendasi.</Text>
    <View style={styles.row}>{outlets.map(o => <SecondaryButton key={o} label={`${outlet === o ? '● ' : ''}${o}`} onPress={() => { setOutlet(o); setConfig(initialConfig()); setPackaging('0'); setSelling(String(product.prices[o]?.hargaJual || 25000)); setConfirmation(null); }} />)}</View>
    {!outlets.length && <Text>Simpan produk dengan minimal satu outlet aktif terlebih dahulu.</Text>}
    <Field label="Nama pencatat"><Input value={actor} onChangeText={setActor} /></Field>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {busy && <Text>Menyimpan…</Text>}
    {confirmation && <Card><Text style={styles.label}>{confirmation.text}</Text><PrimaryButton disabled={busy} label="Ya, terapkan harga" onPress={() => { const action = confirmation.run; setConfirmation(null); void run(action); }} /><SecondaryButton label="Batal" onPress={() => setConfirmation(null)} /></Card>}
    <>
      <Text style={styles.heading}>Platform & What-if Simulator</Text>
      <Text style={styles.hint}>Konfigurasi fee dipakai bersama oleh semua produk pada cakupan outlet platform. Rekomendasi dan persetujuan harga di bawah khusus untuk produk ini.</Text>
      <View style={styles.row}>{state.platforms.filter(p => !p.outlet || p.outlet === outlet).map(p => <SecondaryButton key={p.id} label={p.name + (p.active ? '' : ' (nonaktif)')} onPress={() => selectPlatform(p)} />)}<SecondaryButton label="+ Platform baru" onPress={() => setConfig(initialConfig())} /></View>
      <Card><Field label="Nama platform"><Input placeholder="GoFood / GrabFood / ShopeeFood / Dine In" value={config.name} onChangeText={name => setConfig({ ...config, name })} /></Field><View style={styles.row}><SecondaryButton label={config.outlet ? `Khusus ${config.outlet}` : 'ALL OUTLETS'} onPress={() => setConfig({ ...config, outlet: config.outlet ? '' : outlet })} /><SecondaryButton label={config.active ? 'Aktif' : 'Nonaktif'} onPress={() => setConfig({ ...config, active: !config.active })} /></View>
        {([['commission', 'Komisi platform (%)'], ['additionalFee', 'Fee tambahan (%)'], ['discount', 'Diskon pelanggan (%)'], ['merchantShare', 'Porsi diskon ditanggung merchant (%)'], ['minimumMargin', 'Margin minimum (%)'], ['targetMargin', 'Target margin (%)'], ['rounding', 'Pembulatan ke atas (Rp)']] as const).map(([key, label]) => <Field key={key} label={label}><Input keyboardType="decimal-pad" value={String(config[key])} onChangeText={v => setConfig({ ...config, [key]: Number(v.replace(',', '.')) })} /></Field>)}
        <Text style={styles.hint}>Komisi dan fee tambahan dihitung dari harga jual sebelum diskon. Margin = profit ÷ net revenue. Sesuaikan dengan perjanjian platform.</Text>
        <PrimaryButton disabled={busy} label="Simpan konfigurasi platform" onPress={() => void run(() => operationsRepo.platform(config, role, actor))} />
      </Card>
      <Card><Text style={styles.heading}>{product?.nama} • HPP {money(hpp)}</Text><Text style={styles.hint}>HPP sudah mencakup semua bahan Recipe Master. Masukkan hanya kemasan tambahan yang belum masuk resep.</Text><Field label="Kemasan tambahan per porsi (Rp)"><Input keyboardType="numeric" value={packaging} onChangeText={setPackaging} /></Field><Field label="Simulasi harga jual (Rp)"><Input keyboardType="numeric" value={selling} onChangeText={setSelling} /></Field>
        {!!pricingError && <Text style={styles.error}>{pricingError}</Text>}
        {simulation && !pricingError && <>{([['Customer Pays', simulation.customerPays], ['Platform Fee', simulation.platformFee], ['Additional Fee', simulation.additionalFee], ['Merchant Promo Cost', simulation.merchantPromoCost], ['Net Revenue', simulation.netRevenue], ['HPP', simulation.hpp], ['Packaging', simulation.packaging], ['Estimated Profit', simulation.profit]] as const).map(([label, value]) => <View key={label} style={styles.row}><Text style={styles.grow}>{label}</Text><Text>{money(value)}</Text></View>)}<Text style={styles.heading}>{simulation.status} · Margin {simulation.margin?.toFixed(2) ?? '—'}%</Text></>}
        <PrimaryButton disabled={busy || !!pricingError || !productId || !outlet} label="Hitung rekomendasi dari konfigurasi tersimpan" onPress={() => void run(async () => { const saved = state.platforms.find(p => p.id === config.id); if (JSON.stringify(saved) !== JSON.stringify(config)) throw new Error('Simpan konfigurasi platform sebelum menghitung rekomendasi.'); await operationsRepo.calculate(productId, config.id, outlet, Number(packaging), role, actor); })} />
      </Card>
      <Text style={styles.heading}>Perbandingan harga • {outlet}</Text><Text>Harga outlet tersimpan: {money(product?.prices[outlet]?.hargaJual || 0)}</Text>
      {priceRows.map(row => { const c = state.platforms.find(p => p.id === row.platformId)!; let result = null; try { if (!row.error) result = PricingEngine.simulate(hpp, row.packaging, row.currentPrice, c); } catch { /* error is shown below */ }
        return <Card key={row.id}><Text style={styles.heading}>{c.name}</Text><Text>Harga tersimpan: {money(row.currentPrice)} {row.requiresReview ? '• Perlu review' : '• Disetujui'}</Text>{row.error ? <Text style={styles.error}>{row.error}</Text> : <><Text>Minimum {money(row.minimumSafePrice)} · Normal {money(row.recommendedPrice)} · Promo {money(row.promoSafePrice)}</Text>{result && row.currentPrice > 0 && <Text>Net {money(result.netRevenue)} · Profit {money(result.profit)} · Margin {result.margin?.toFixed(2)}% · {result.status}</Text>}<View style={styles.row}><SecondaryButton label="Terapkan minimum" onPress={() => apply(row, 'minimumSafePrice')} /><SecondaryButton label="Terapkan rekomendasi" onPress={() => apply(row, 'recommendedPrice')} /><SecondaryButton label="Terapkan harga promo" onPress={() => apply(row, 'promoSafePrice')} /></View></>}<Text style={styles.hint}>Dihitung {new Date(row.calculatedAt).toLocaleString('id-ID')}</Text></Card>;
      })}
      <Text style={styles.hint}>Harga platform disimpan setelah konfirmasi Terapkan. Perubahan nama dan harga outlet disimpan dengan tombol Simpan Produk.</Text>
    </>
  </View>;
}
const styles = StyleSheet.create({
  content: { gap: 12, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginVertical: 4 }, grow: { flex: 1 },
  heading: { fontSize: 18, fontWeight: '700', marginBottom: 8, color: COLORS.textPrimary },
  label: { fontWeight: '600', fontSize: 16, marginVertical: 8 }, hint: { color: COLORS.textSecondary, lineHeight: 20 },
  error: { color: COLORS.badText, backgroundColor: COLORS.badBg, padding: 10, marginVertical: 8 },
});
