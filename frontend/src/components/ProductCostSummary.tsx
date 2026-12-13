import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { repo } from '../data/repo';
import { Ingredient, Product, Recipe, Overhead } from '../data/types';
import { computeProductMetrics, recipeHPP } from '../data/compute';
import { productCost } from '../data/operations';
import { formatIDR, formatPct } from '../data/format';
import { COLORS } from '../theme';
import { Card, SecondaryButton } from './ui';

export function ProductCostSummary({ productId, onEdit, onRecipe }: { productId: string; onEdit: () => void; onRecipe: () => void }) {
  const [data, setData] = useState<{ products: Product[]; ingredients: Ingredient[]; recipes: Recipe[]; overhead: Overhead | null; outlet: string }>();
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(true);
  useFocusEffect(useCallback(() => {
    let active = true;
    setError('');
    (async () => {
      const outlet = await repo.getActiveOutlet();
      const [products, ingredients, recipes, overhead] = await Promise.all([repo.listProducts(), repo.listIngredients(), repo.listRecipes(), repo.getOverhead(outlet)]);
      if (!products.some(p => p.id === productId)) throw new Error('Produk tidak ditemukan.');
      if (active) setData({ products, ingredients, recipes, overhead, outlet });
    })().catch(e => { if (active) setError(String(e.message || e)); });
    return () => { active = false; };
  }, [productId]));
  if (error) return <Text style={s.error}>{error}</Text>;
  if (!data) return <Text>Memuat ringkasan…</Text>;
  const product = data.products.find(p => p.id === productId);
  if (!product) return <Text>Produk tidak ditemukan.</Text>;
  const recipe = data.recipes.find(r => r.productId === productId);
  let invalid = '';
  try { productCost(productId, data); } catch (e) { invalid = String((e as Error).message); }
  const m = computeProductMetrics(product, data.outlet, recipe, data.ingredients, data.overhead, 0, data.products, data.recipes);
  const available = m.pricing.available && m.pricing.hargaJual > 0;
  const rows = (recipe?.items || []).map((item, index) => {
    const ingredient = data.ingredients.find(i => i.id === item.ingredientId);
    const nested = item.type === 'product';
    return { key: String(index), name: nested ? data.products.find(p => p.id === item.ingredientId)?.nama || 'Produk tidak ditemukan' : ingredient?.nama || 'Bahan tidak ditemukan',
      qty: `${item.qty.toLocaleString('id-ID')} ${nested ? 'porsi' : ingredient?.satuanPakai || ''}`,
      packaging: !nested && /^(kemasan|packaging)$/i.test(ingredient?.kategori.trim() || ''),
      cost: recipeHPP({ productId, items: [item] }, data.ingredients, { products: data.products, recipes: data.recipes, currentProductId: productId }) };
  });
  const money = (n: number) => invalid ? '—' : formatIDR(n);
  const line = (label: string, value: string, emphasis = false) => <View style={s.row}><Text style={[s.label, emphasis && s.bold]}>{label}</Text><Text style={[s.value, emphasis && s.bold]}>{value}</Text></View>;
  return <View style={{ gap: 16 }}>
    <View><Text style={s.name}>{product.nama}</Text><Text style={s.meta}>{product.kategori} · {data.outlet || 'Belum ada outlet aktif'}</Text></View>
    <Card>
      <Text style={s.label}>Harga Jual Offline</Text>
      <Text style={s.price}>{available ? formatIDR(m.pricing.hargaJual) : 'Belum diatur'}</Text>
      {!available && <Text style={s.note}>Aktifkan produk dan atur harga untuk outlet ini di Edit Produk.</Text>}
      <View style={s.rule} />
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={s.row}>
        <Text style={s.bold}>Rincian biaya per porsi</Text><Text style={s.link}>{expanded ? 'Tutup −' : 'Lihat +'}</Text>
      </TouchableOpacity>
      {invalid ? <Text style={s.error}>Lengkapi resep: {invalid}</Text> : <>
        {[false, true].map(packaging => <View key={String(packaging)}>
          {line(packaging ? 'HPP Kemasan' : 'HPP Bahan', money(rows.filter(r => r.packaging === packaging).reduce((sum, r) => sum + r.cost, 0)), true)}
          {expanded && rows.filter(r => r.packaging === packaging).map(r => <View key={r.key} style={s.branch}><View style={{ flex: 1 }}><Text style={s.item}>{r.name}</Text><Text style={s.note}>{r.qty}</Text></View><Text style={s.value}>{formatIDR(r.cost)}</Text></View>)}
        </View>)}
        {expanded && <Text style={s.note}>Kemasan mengikuti kategori bahan “Kemasan” atau “Packaging”. Resep turunan ditampilkan per porsi.</Text>}
      </>}
      <View style={s.rule} />
      {line('HPP Dasar', money(m.recipeCost), true)}
      {line('Estimasi overhead / porsi', available ? money(m.estimatedFullCost - m.recipeCost) : '—')}
      {line('HPP + overhead (informasi)', available ? money(m.estimatedFullCost) : '—', true)}
      <Text style={s.note}>{data.overhead ? 'Overhead mengikuti pengaturan outlet dan target penjualan.' : 'Overhead outlet belum diatur; biaya operasional belum diperhitungkan.'}</Text>
      <View style={s.rule} />
      <View style={[s.profit, { backgroundColor: m.netProfit < 0 ? COLORS.badBg : COLORS.goodBg }]}>
        <Text style={s.label}>Final profit / porsi</Text>
        <Text style={[s.amount, { color: m.netProfit < 0 ? COLORS.badText : COLORS.goodText }]}>{available ? money(m.netProfit) : '—'}</Text>
      </View>
      {line('Final margin (HPP saja)', available && !invalid ? formatPct(m.netMargin) : '—', true)}
      {line('Rasio HPP terhadap harga', available && !invalid ? formatPct(m.recipeCost / m.pricing.hargaJual * 100) : '—')}
      <Text style={s.note}>Profit = harga jual − HPP. Overhead dan beban global dicatat terpisah; harga jual tidak berubah otomatis.</Text>
    </Card>
    <SecondaryButton label="Edit Produk & Harga" onPress={onEdit} />
    <SecondaryButton label="Edit Resep" onPress={onRecipe} />
  </View>;
}

const s = StyleSheet.create({
  name: { fontSize: 24, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 14, color: COLORS.textSecondary, marginTop: 6 },
  label: { fontSize: 14, color: COLORS.textSecondary, flexShrink: 1 },
  price: { fontSize: 36, fontWeight: '800', color: COLORS.textPrimary, marginTop: 8, fontVariant: ['tabular-nums'] },
  rule: { borderBottomWidth: 1, borderStyle: 'dashed', borderColor: COLORS.border, marginVertical: 18 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 9 },
  value: { fontSize: 14, color: COLORS.textPrimary, fontVariant: ['tabular-nums'], textAlign: 'right' },
  bold: { fontSize: 15, fontWeight: '700', color: COLORS.textPrimary, flexShrink: 1 },
  link: { color: COLORS.primary, fontWeight: '600' },
  branch: { flexDirection: 'row', alignItems: 'center', gap: 12, borderLeftWidth: 2, borderLeftColor: COLORS.border, paddingLeft: 12, marginLeft: 4, paddingVertical: 6 },
  item: { fontSize: 14, color: COLORS.textSecondary },
  note: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 18, marginTop: 4 },
  error: { color: COLORS.badText, lineHeight: 22, paddingVertical: 12 },
  profit: { padding: 16, borderRadius: 12, marginBottom: 8 },
  amount: { fontSize: 28, fontWeight: '800', marginTop: 6, fontVariant: ['tabular-nums'] },
});
