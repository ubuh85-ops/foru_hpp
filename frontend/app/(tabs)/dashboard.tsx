import { View, Text, ScrollView, StyleSheet, RefreshControl, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Header } from "@/src/components/Header";
import { Card, KpiCard, Row, Section, StatusBadge } from "@/src/components/ui";
import { COLORS, SPACE } from "@/src/theme";
import { repo } from "@/src/data/repo";
import { GlobalOperationalCost, Ingredient, isAvailableAt, Outlet, Overhead, Product, Recipe } from "@/src/data/types";
import { allocatedGlobalCostForOutlet, businessOperationalSummary, computeProductMetrics, outletHealthScore, outletProfitAnalysis, ProductMetrics, totalOperationalCost } from "@/src/data/compute";
import { formatIDR, formatPct } from "@/src/data/format";

const KPI_HELP = {
  foodCost: "Persentase biaya bahan dan kemasan langsung terhadap harga jual.",
  grossMargin: "Margin produk sebelum dikurangi biaya operasional outlet.",
  operationalCost: "Total biaya operasional outlet per bulan.",
  globalCost: "Beban global dicatat terpisah dan tidak mengurangi final profit, margin, BEP, atau ROI outlet.",
  netMargin: "Margin dari omzet dikurangi HPP; overhead dan beban global dicatat terpisah.",
  bep: "Minimal omzet bulanan agar outlet tidak rugi.",
  target: "Omzet yang dibutuhkan untuk mencapai target laba.",
  roi: "Estimasi tingkat pengembalian modal berdasarkan laba bersih tahunan.",
};

export default function Dashboard() {
  const router = useRouter();
  const [outlet, setOutlet] = useState<Outlet>("");
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [overhead, setOverhead] = useState<Overhead | null>(null);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [globalCosts, setGlobalCosts] = useState<GlobalOperationalCost[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const o = await repo.getActiveOutlet();
    setOutlet(o);
    const [ings, prods, recs, oh, outletList, globalCostList] = await Promise.all([
      repo.listIngredients(),
      repo.listProducts(),
      repo.listRecipes(),
      repo.getOverhead(o),
      repo.listOutlets(),
      repo.listGlobalOperationalCosts(),
    ]);
    setIngredients(ings);
    setProducts(prods);
    setRecipes(recs);
    setOverhead(oh);
    setOutlets(outletList);
    setGlobalCosts(globalCostList);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { load(); }, [load]);

  const handleOutlet = async (o: Outlet) => {
    await repo.setActiveOutlet(o);
    setOutlet(o);
    setOverhead(await repo.getOverhead(o));
  };

  const projectedRevenue = overhead?.projectedRevenue || 0;
  const outletProducts = products.filter((p) => isAvailableAt(p, outlet));
  const metrics: ProductMetrics[] = outletProducts.map((p) =>
    computeProductMetrics(p, outlet, recipes.find((r) => r.productId === p.id), ingredients, overhead, projectedRevenue, products, recipes),
  );

  const totalProducts = outletProducts.length;
  const totalIngredients = ingredients.length;
  const avgFc = metrics.length ? metrics.reduce((s, m) => s + m.foodCost, 0) / metrics.length : 0;
  const avgGrossMargin = metrics.length ? metrics.reduce((s, m) => s + m.grossMargin, 0) / metrics.length : 0;
  const recipeCompleteCount = outletProducts.filter((p) => (recipes.find((r) => r.productId === p.id)?.items.length || 0) > 0).length;
  const recipeCompleteness = outletProducts.length ? recipeCompleteCount / outletProducts.length : 0;
  const analysis = outletProfitAnalysis({
    projectedRevenue,
    averageFoodCostPercentage: avgFc,
    overhead,
    targetMonthlyProfit: overhead?.targetMonthlyProfit,
    totalInitialInvestment: overhead?.totalInitialInvestment,
    userTargetRevenue: overhead?.userTargetRevenue,
  });
  const outletOpCost = totalOperationalCost(overhead, projectedRevenue);
  const allocatedGlobalCost = allocatedGlobalCostForOutlet(globalCosts, outlet, outlets);
  const totalOpCost = outletOpCost;
  const businessSummary = businessOperationalSummary(globalCosts, outletOpCost, projectedRevenue, analysis.estimatedCOGS);
  const health = outletHealthScore({
    averageFoodCost: avgFc,
    grossMargin: avgGrossMargin,
    netMargin: analysis.netMargin,
    recipeCompleteness,
    breakEvenRevenue: analysis.breakEvenRevenue,
    targetRevenue: analysis.targetRevenue,
    hasOperationalCost: totalOpCost > 0,
    hasInvestment: (overhead?.totalInitialInvestment || 0) > 0,
  });

  const highest = metrics.length ? metrics.reduce((a, b) => (a.grossMargin > b.grossMargin ? a : b)) : null;
  const lowest = metrics.length ? metrics.reduce((a, b) => (a.grossMargin < b.grossMargin ? a : b)) : null;
  const bestProfit = [...metrics].sort((a, b) => b.grossProfit - a.grossProfit).slice(0, 3);
  const needsReview = metrics.filter((m) => m.foodCost > (m.pricing.targetFoodCost || 30) || m.grossMargin < 45).sort((a, b) => b.foodCost - a.foodCost).slice(0, 3);
  const promoCandidates = metrics.filter((m) => m.grossMargin >= 55 && m.foodCost <= 35).sort((a, b) => b.grossMargin - a.grossMargin).slice(0, 3);

  const maxFc = Math.max(1, ...metrics.map((m) => m.foodCost));
  const maxMargin = Math.max(1, ...metrics.map((m) => m.grossMargin));
  const insights = [
    analysis.projectedRevenue <= 0 ? "Projected revenue belum diisi, net margin outlet belum kuat untuk analisis." : `Projected revenue bulanan ${formatIDR(analysis.projectedRevenue)}.`,
    analysis.breakEvenRevenue == null ? "BEP tidak tersedia karena biaya variabel sama dengan atau lebih besar dari omzet." : `BEP omzet ${formatIDR(analysis.breakEvenRevenue)} dan target aman ${formatIDR(analysis.targetRevenue)}.`,
    analysis.roi == null ? "Lengkapi data investasi untuk menghitung ROI." : `ROI tahunan estimasi ${formatPct(analysis.roi)}.`,
  ];

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Header title="Dashboard" outlet={outlet} onChangeOutlet={handleOutlet} rightAction={{ icon: "settings-outline", onPress: () => router.push("/overhead"), testID: "open-overhead" }} />
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={COLORS.primary} />}>
        <View style={styles.kpiRow}>
          <KpiCard label="Total Produk" value={String(totalProducts)} testID="kpi-products" />
          <KpiCard label="Total Bahan" value={String(totalIngredients)} testID="kpi-ingredients" />
        </View>
        <View style={[styles.kpiRow, { marginTop: SPACE.md }]}>
          <KpiCard label="Food Cost" value={formatPct(avgFc)} testID="kpi-foodcost" />
          <KpiCard label="Gross Margin" value={formatPct(avgGrossMargin)} accent testID="kpi-gross-margin" />
        </View>
        <View style={[styles.helpRow, { marginTop: SPACE.xs }]}>
          <Text style={styles.helpText}>{KPI_HELP.foodCost}</Text>
          <Text style={styles.helpText}>{KPI_HELP.grossMargin}</Text>
        </View>
        <View style={[styles.kpiRow, { marginTop: SPACE.md }]}>
          <KpiCard label="Operational Cost" value={formatIDR(totalOpCost)} testID="kpi-opcost" />
          <KpiCard label="Final Margin" value={formatPct(analysis.netMargin)} testID="kpi-net-margin" />
        </View>
        <View style={[styles.helpRow, { marginTop: SPACE.xs }]}>
          <Text style={styles.helpText}>{KPI_HELP.operationalCost}</Text>
          <Text style={styles.helpText}>{KPI_HELP.netMargin}</Text>
        </View>
        <View style={[styles.kpiRow, { marginTop: SPACE.md }]}>
          <KpiCard label="BEP Omzet" value={analysis.breakEvenRevenue == null ? "Belum tersedia" : formatIDR(analysis.breakEvenRevenue)} testID="kpi-bep" />
          <KpiCard label="Target Omzet" value={formatIDR(analysis.targetRevenue)} testID="kpi-target-omzet" />
        </View>
        <View style={[styles.helpRow, { marginTop: SPACE.xs }]}>
          <Text style={styles.helpText}>{KPI_HELP.bep}</Text>
          <Text style={styles.helpText}>{KPI_HELP.target}</Text>
        </View>
        <View style={[styles.kpiRow, { marginTop: SPACE.md }]}>
          <KpiCard label="ROI" value={analysis.roi == null ? "Belum tersedia" : formatPct(analysis.roi)} testID="kpi-roi" />
          <KpiCard label="Health Score" value={`${health.score}/100`} accent testID="kpi-health" />
        </View>
        <Text style={[styles.helpText, { marginTop: SPACE.xs }]}>{KPI_HELP.roi}</Text>

        <Section title="Outlet Health Score">
          <Card>
            <Text style={styles.healthValue}>{health.score}/100</Text>
            <Text style={styles.cardMeta}>{health.status}</Text>
            {health.reasons.map((reason) => <Text key={reason} style={styles.reasonText}>{reason}</Text>)}
          </Card>
        </Section>

        <Section title="Biaya Operasional Outlet">
          <Card>
            <Row label="Biaya Operasional Outlet" value={formatIDR(outletOpCost)} />
            <Row label="Alokasi Biaya Global" value={formatIDR(allocatedGlobalCost)} />
            <Text style={styles.note}>{KPI_HELP.globalCost}</Text>
            <Row label="Overhead outlet (terpisah)" value={formatIDR(totalOpCost)} accent bold />
          </Card>
        </Section>

        <Section title="Ringkasan Biaya dan Profit">
          <Card>
            <Row label="Total biaya outlet" value={formatIDR(businessSummary.totalOutletOperationalCost)} />
            <Row label="Total biaya global" value={formatIDR(businessSummary.totalGlobalCost)} />
            <Row label="Total catatan biaya (termasuk global)" value={formatIDR(businessSummary.totalOperationalCost)} bold />
            <Row label="Final profit sebelum overhead & global" value={formatIDR(businessSummary.estimatedBusinessNetProfit)} accent bold />
          </Card>
        </Section>

        <Section title="Analisis Profit Outlet">
          <Card>
            <Row label="Projected Revenue" value={formatIDR(analysis.projectedRevenue)} />
            <Row label="Estimated COGS" value={formatIDR(analysis.estimatedCOGS)} />
            <Text style={styles.note}>Estimated COGS memakai rata-rata Food Cost karena sales mix per produk belum tersedia.</Text>
            <Row label="Gross Profit Outlet" value={formatIDR(analysis.grossProfitOutlet)} />
            <Row label="Operational Cost" value={formatIDR(analysis.operationalCost)} />
            <Row label="Final Profit (HPP saja)" value={formatIDR(analysis.netProfit)} accent bold />
            <Row label="Payback Period" value={analysis.paybackPeriodMonths == null ? "Belum tersedia" : `${analysis.paybackPeriodMonths.toFixed(1)} bulan`} />
          </Card>
        </Section>

        <Section title="Gross Margin Tertinggi & Terendah">
          <View style={{ gap: SPACE.sm }}>
            {highest && (
              <Card testID="card-highest">
                <Text style={styles.cardLabel}>Gross Margin Tertinggi</Text>
                <Text style={styles.cardName}>{highest.product.nama}</Text>
                <View style={styles.cardRow}>
                  <Text style={styles.cardMeta}>Gross profit {formatIDR(highest.grossProfit)}</Text>
                  <StatusBadge margin={highest.grossMargin} />
                </View>
              </Card>
            )}
            {lowest && lowest.product.id !== highest?.product.id && (
              <Card testID="card-lowest">
                <Text style={styles.cardLabel}>Gross Margin Terendah</Text>
                <Text style={styles.cardName}>{lowest.product.nama}</Text>
                <View style={styles.cardRow}>
                  <Text style={styles.cardMeta}>Gross profit {formatIDR(lowest.grossProfit)}</Text>
                  <StatusBadge margin={lowest.grossMargin} />
                </View>
              </Card>
            )}
          </View>
        </Section>

        <Section title="Rekomendasi Produk">
          <View style={{ gap: SPACE.sm }}>
            <RecommendationCard title="Produk Paling Menguntungkan" items={bestProfit} empty="Belum ada produk." value={(m) => formatIDR(m.grossProfit)} />
            <RecommendationCard title="Perlu Review Harga" items={needsReview} empty="Tidak ada produk kritis." value={(m) => `FC ${formatPct(m.foodCost)}`} />
            <RecommendationCard title="Kandidat Promo" items={promoCandidates} empty="Belum ada kandidat promo." value={(m) => `Gross Margin ${formatPct(m.grossMargin)}`} />
          </View>
        </Section>

        <Section title="AI Insight">
          <Card>
            {insights.map((item) => (
              <Text key={item} style={styles.insightText}>{item}</Text>
            ))}
          </Card>
        </Section>

        <Section title="Food Cost per Produk">
          <Card>
            {metrics.length === 0 ? <Text style={styles.empty}>Belum ada produk untuk outlet ini.</Text> : metrics.map((m) => (
              <View key={m.product.id} style={styles.barRow}>
                <View style={styles.barRowHeader}>
                  <Text style={styles.barLabel} numberOfLines={1}>{m.product.nama}</Text>
                  <Text style={styles.barValue}>{formatPct(m.foodCost)}</Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.min(100, (m.foodCost / maxFc) * 100)}%`, backgroundColor: COLORS.secondary }]} />
                </View>
              </View>
            ))}
          </Card>
        </Section>

        <Section title="Gross Margin per Produk">
          <Card>
            {metrics.length === 0 ? <Text style={styles.empty}>-</Text> : metrics.map((m) => (
              <View key={m.product.id} style={styles.barRow}>
                <View style={styles.barRowHeader}>
                  <Text style={styles.barLabel} numberOfLines={1}>{m.product.nama}</Text>
                  <Text style={styles.barValue}>{formatPct(m.grossMargin)}</Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.min(100, (m.grossMargin / maxMargin) * 100)}%`, backgroundColor: COLORS.primary }]} />
                </View>
              </View>
            ))}
          </Card>
        </Section>

        <Section title="Pengaturan">
          <TouchableOpacity testID="overhead-link" onPress={() => router.push("/overhead")} activeOpacity={0.8}>
            <Card>
              <View style={styles.cardRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardName}>Operational Cost</Text>
                  <Text style={styles.cardMeta}>Simulasi overhead: {overhead ? formatIDR(totalOpCost / Math.max(1, overhead.targetSalesPerMonth)) : "-"} / produk</Text>
                </View>
                <Text style={{ color: COLORS.primary, fontWeight: "700" }}>Atur &gt;</Text>
              </View>
            </Card>
          </TouchableOpacity>
          <TouchableOpacity testID="global-cost-link" onPress={() => router.push("/global-costs" as any)} activeOpacity={0.8} style={{ marginTop: SPACE.sm }}>
            <Card>
              <View style={styles.cardRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardName}>Biaya Global</Text>
                  <Text style={styles.cardMeta}>Alokasi outlet ini: {formatIDR(allocatedGlobalCost)}</Text>
                </View>
                <Text style={{ color: COLORS.primary, fontWeight: "700" }}>Atur &gt;</Text>
              </View>
            </Card>
          </TouchableOpacity>
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function RecommendationCard({ title, items, empty, value }: { title: string; items: ProductMetrics[]; empty: string; value: (m: ProductMetrics) => string }) {
  return (
    <Card>
      <Text style={styles.cardLabel}>{title}</Text>
      {items.length === 0 ? <Text style={styles.emptySmall}>{empty}</Text> : items.map((item) => (
        <Row key={item.product.id} label={item.product.nama} value={value(item)} />
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { padding: SPACE.lg, paddingBottom: 120 },
  kpiRow: { flexDirection: "row", gap: SPACE.md },
  helpRow: { flexDirection: "row", gap: SPACE.md },
  helpText: { flex: 1, fontSize: 10, color: COLORS.textMuted, lineHeight: 14 },
  cardLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: "600", marginBottom: 4 },
  cardName: { fontSize: 16, fontWeight: "700", color: COLORS.textPrimary, marginBottom: 6 },
  cardRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardMeta: { fontSize: 12, color: COLORS.textSecondary },
  empty: { fontSize: 13, color: COLORS.textMuted, textAlign: "center", paddingVertical: SPACE.md },
  emptySmall: { fontSize: 12, color: COLORS.textMuted, paddingVertical: SPACE.xs },
  healthValue: { fontSize: 36, color: COLORS.primary, fontWeight: "900" },
  reasonText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 6 },
  insightText: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19, marginBottom: 8 },
  note: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16, marginVertical: SPACE.sm },
  barRow: { marginBottom: SPACE.sm },
  barRowHeader: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  barLabel: { fontSize: 13, color: COLORS.textPrimary, flex: 1, marginRight: 8 },
  barValue: { fontSize: 12, color: COLORS.textSecondary, fontWeight: "700" },
  barTrack: { height: 8, backgroundColor: COLORS.bgMuted, borderRadius: 4, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4 },
});
