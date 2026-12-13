import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, FlatList } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Header } from "@/src/components/Header";
import { Card, Field, Input, Row, Section, StatusBadge } from "@/src/components/ui";
import { COLORS, RADIUS, SPACE } from "@/src/theme";
import { repo } from "@/src/data/repo";
import { getPricing, Ingredient, isAvailableAt, Outlet, Overhead, Product, Recipe, RoundPriceTo } from "@/src/data/types";
import {
  computeProductMetrics,
  getProfileTargetFoodCost,
  getRoundPriceTo,
  idealPriceByMargin,
  overheadPerProduct,
  priceByTargetFoodCost,
  profitPreview,
  recipeHPP,
  roundPrice,
  smartPricingRecommendations,
  estimatedFullCostPerUnit,
} from "@/src/data/compute";
import { formatIDR, formatPct, parseNumber } from "@/src/data/format";

const ROUND_OPTIONS: { value: RoundPriceTo; label: string }[] = [
  { value: 0, label: "None" },
  { value: 100, label: "Rp 100" },
  { value: 500, label: "Rp 500" },
  { value: 1000, label: "Rp 1.000" },
];

export default function SimulatorScreen() {
  const [outlet, setOutlet] = useState<Outlet>("");
  const [products, setProducts] = useState<Product[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [overhead, setOverhead] = useState<Overhead | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tgtFc, setTgtFc] = useState("30");
  const [tgtMg, setTgtMg] = useState("70");
  const [roundStep, setRoundStep] = useState<RoundPriceTo>(500);

  const load = useCallback(async () => {
    const o = await repo.getActiveOutlet();
    setOutlet(o);
    const [p, i, r, oh] = await Promise.all([repo.listProducts(), repo.listIngredients(), repo.listRecipes(), repo.getOverhead(o)]);
    setProducts(p);
    setIngredients(i);
    setRecipes(r);
    setOverhead(oh);
    setRoundStep(getRoundPriceTo(oh));
    if (!selectedId) {
      const first = p.find((x) => isAvailableAt(x, o));
      if (first) {
        setSelectedId(first.id);
        const pr = getPricing(first, o);
        setTgtFc(String(pr.targetFoodCost || getProfileTargetFoodCost(oh)));
        setTgtMg(String(pr.targetMargin || 70));
      } else {
        setTgtFc(String(getProfileTargetFoodCost(oh)));
      }
    }
  }, [selectedId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const outletProducts = products.filter((p) => isAvailableAt(p, outlet));
  const selected = useMemo(() => products.find((p) => p.id === selectedId) || null, [products, selectedId]);
  const recipe = useMemo(() => recipes.find((r) => r.productId === selectedId), [recipes, selectedId]);
  const hppBahan = recipeHPP(recipe, ingredients, { products, recipes, currentProductId: selectedId || undefined });
  const oh = overheadPerProduct(overhead);
  const projectedRevenue = overhead?.projectedRevenue || 0;
  const estimatedCost = estimatedFullCostPerUnit(hppBahan, overhead, selected ? getPricing(selected, outlet).hargaJual : 0, projectedRevenue);

  const fc = parseNumber(tgtFc);
  const mg = parseNumber(tgtMg);
  const priceFromFc = priceByTargetFoodCost(hppBahan, fc, roundStep);
  const priceFromMg = roundPrice(idealPriceByMargin(hppBahan, mg), roundStep);
  const currentMetrics = selected ? computeProductMetrics(selected, outlet, recipe, ingredients, overhead, projectedRevenue, products, recipes) : null;
  const recommendations = smartPricingRecommendations(hppBahan, estimatedCost, roundStep);
  const previewPrice = currentMetrics?.pricing.hargaJual || recommendations.find((item) => item.id === "recommended")?.netPrice || priceFromFc;
  const preview = profitPreview(previewPrice, hppBahan, overhead, projectedRevenue);

  const pickProduct = (item: Product) => {
    setSelectedId(item.id);
    const pr = getPricing(item, outlet);
    setTgtFc(String(pr.targetFoodCost || getProfileTargetFoodCost(overhead)));
    setTgtMg(String(pr.targetMargin || 70));
    setPickerOpen(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Header title="Simulasi Harga Ideal" outlet={outlet} onChangeOutlet={async (o) => { await repo.setActiveOutlet(o); setOutlet(o); const next = await repo.getOverhead(o); setOverhead(next); setRoundStep(getRoundPriceTo(next)); setSelectedId(null); }} />
      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: 120 }}>
        <Section title="Pilih Produk">
          <TouchableOpacity testID="simulator-pick-product" style={styles.picker} onPress={() => setPickerOpen(true)} activeOpacity={0.8}>
            <View style={{ flex: 1 }}>
              <Text style={styles.pickerLabel}>Produk ({outlet})</Text>
              <Text style={styles.pickerValue}>{selected?.nama || "- Pilih produk -"}</Text>
            </View>
            <Ionicons name="chevron-down" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>
        </Section>

        {selected && currentMetrics && (
          <>
            <Section title="Biaya Langsung Produk">
              <Card>
                <Row label="HPP Bahan" value={formatIDR(hppBahan)} />
                <Row label="Overhead per produk" value={formatIDR(oh)} />
                <Text style={styles.note}>Overhead hanya estimasi simulasi dan bukan bagian dari HPP resep.</Text>
                <View style={styles.divider} />
                <Row label="Estimasi Total Biaya per Porsi" value={formatIDR(estimatedCost)} bold accent />
                <Row label={`Harga Jual (${outlet})`} value={formatIDR(currentMetrics.pricing.hargaJual)} />
                <Row label="Food Cost bahan" value={formatPct(preview.foodCost)} />
                <Row label="Gross Margin" value={formatPct(currentMetrics.grossMargin)} bold />
              </Card>
            </Section>

            <Section title="Smart Pricing Recommendation">
              <View style={{ gap: SPACE.sm }}>
                {recommendations.map((item) => (
                  <Card key={item.id} testID={`smart-price-${item.id}`}>
                    <Text style={styles.recoLabel}>{item.label}</Text>
                    <Row label={`Berdasarkan HPP (Gross Margin ${item.targetGrossMargin}%)`} value={formatIDR(item.grossPrice)} />
                    <Row label={`Simulasi terpisah: operasional + margin ${item.targetNetMargin}%`} value={formatIDR(item.netPrice)} />
                  </Card>
                ))}
              </View>
            </Section>

            <Section title="Target Food Cost (%)">
              <Card>
                <Field label="Target Food Cost %">
                  <Input testID="input-target-fc" keyboardType="numeric" value={tgtFc} onChangeText={setTgtFc} placeholder="contoh: 30" />
                </Field>
                <View style={styles.idealBox}>
                  <Text style={styles.idealLabel}>Harga Jual Ideal</Text>
                  <Text style={styles.idealValue} testID="ideal-price-fc">{formatIDR(priceFromFc)}</Text>
                </View>
              </Card>
            </Section>

            <Section title="Target Margin (%)">
              <Card>
                <Field label="Target Margin %">
                  <Input testID="input-target-mg" keyboardType="numeric" value={tgtMg} onChangeText={setTgtMg} placeholder="contoh: 70" />
                </Field>
                <View style={styles.idealBox}>
                  <Text style={styles.idealLabel}>Harga Jual Ideal</Text>
                  <Text style={styles.idealValue} testID="ideal-price-mg">{formatIDR(priceFromMg)}</Text>
                </View>
              </Card>
            </Section>

            <Section title="Profit Preview">
              <Card>
                <Row label="Harga Jual" value={formatIDR(preview.hargaJual)} bold />
                <Row label="HPP Produk" value={formatIDR(preview.recipeCost)} />
                <Row label="Estimasi overhead per porsi" value={formatIDR(preview.overheadPerUnit)} />
                <Row label="Estimasi Total Biaya per Porsi" value={formatIDR(preview.estimatedFullCost)} />
                <View style={styles.divider} />
                <Row label="Gross Profit" value={formatIDR(preview.grossProfit)} />
                <Row label="Gross Margin" value={formatPct(preview.grossMargin)} />
                <Row label="Final Profit" value={formatIDR(preview.netProfit)} accent bold />
                <Row label="Food Cost" value={formatPct(preview.foodCost)} />
                <Row label="Final Margin" value={formatPct(preview.netMargin)} />
                <Text style={styles.note}>Final profit dan margin hanya memakai HPP. Overhead dan beban global tidak dikurangkan.</Text>
                <View style={{ marginTop: SPACE.sm }}>
                  <StatusBadge margin={preview.netMargin} />
                </View>
              </Card>
            </Section>

            <Section title="Pembulatan">
              <View style={styles.roundWrap}>
                {ROUND_OPTIONS.map((item) => (
                  <TouchableOpacity
                    key={item.value}
                    testID={`round-${item.value}`}
                    onPress={() => setRoundStep(item.value)}
                    style={[styles.roundChip, roundStep === item.value && { backgroundColor: COLORS.primary, borderColor: COLORS.primary }]}
                  >
                    <Text style={[styles.roundChipText, roundStep === item.value && { color: "#FFF" }]}>{item.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </Section>
          </>
        )}
      </ScrollView>

      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <TouchableOpacity style={styles.backdrop} onPress={() => setPickerOpen(false)} activeOpacity={1}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Pilih Produk ({outlet})</Text>
            <FlatList
              data={outletProducts}
              keyExtractor={(p) => p.id}
              ListEmptyComponent={<Text style={{ color: COLORS.textMuted, textAlign: "center", paddingVertical: 20 }}>Belum ada produk untuk outlet ini.</Text>}
              renderItem={({ item }) => (
                <TouchableOpacity testID={`pick-product-${item.id}`} style={styles.sheetItem} onPress={() => pickProduct(item)}>
                  <Text style={styles.sheetItemText}>{item.nama}</Text>
                  {selectedId === item.id && <Ionicons name="checkmark" size={18} color={COLORS.primary} />}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  picker: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.card, padding: SPACE.md, backgroundColor: COLORS.bg },
  pickerLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: "600" },
  pickerValue: { fontSize: 15, color: COLORS.textPrimary, fontWeight: "700", marginTop: 2 },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 6 },
  idealBox: { backgroundColor: COLORS.bgMuted, padding: SPACE.md, borderRadius: RADIUS.card, alignItems: "center", marginTop: SPACE.sm },
  idealLabel: { fontSize: 11, color: COLORS.textSecondary, fontWeight: "600" },
  idealValue: { fontSize: 28, fontWeight: "900", color: COLORS.primary, marginTop: 4 },
  recoLabel: { fontSize: 14, color: COLORS.textPrimary, fontWeight: "800" },
  recoMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 3 },
  recoPrice: { fontSize: 18, color: COLORS.primary, fontWeight: "900" },
  note: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16, marginVertical: SPACE.sm },
  roundWrap: { flexDirection: "row", gap: SPACE.sm, flexWrap: "wrap" },
  roundChip: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: COLORS.bg },
  roundChipText: { fontSize: 13, color: COLORS.textPrimary, fontWeight: "600" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: { backgroundColor: COLORS.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: SPACE.lg, maxHeight: "70%" },
  sheetTitle: { fontSize: 16, fontWeight: "700", color: COLORS.textPrimary, marginBottom: SPACE.md },
  sheetItem: { paddingVertical: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderBottomColor: COLORS.border },
  sheetItemText: { fontSize: 14, color: COLORS.textPrimary },
});
