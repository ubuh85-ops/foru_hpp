import { View, Text, StyleSheet, ScrollView, TouchableOpacity, KeyboardAvoidingView, Platform, Alert, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Card, Field, Input, PrimaryButton, Row, Section } from "@/src/components/ui";
import { COLORS, SPACE } from "@/src/theme";
import { repo } from "@/src/data/repo";
import { AllocationMethod, CostPeriod, OperationalCost, Outlet, Overhead, PricingProfileId, RoundPriceTo } from "@/src/data/types";
import { formatIDR, parseNumber } from "@/src/data/format";
import { getProfileTargetFoodCost, operationalCostBreakdown, overheadPerProduct, PRICING_PROFILES } from "@/src/data/compute";

const PERIODS: { value: CostPeriod; label: string }[] = [
  { value: "daily", label: "Harian" },
  { value: "weekly", label: "Mingguan" },
  { value: "monthly", label: "Bulanan" },
  { value: "yearly", label: "Tahunan" },
];

const ALLOCATIONS: { value: AllocationMethod; label: string }[] = [
  { value: "per_product", label: "Per Produk" },
  { value: "per_transaction", label: "Per Transaksi" },
  { value: "revenue", label: "Revenue" },
  { value: "food_cost", label: "Food Cost" },
  { value: "manual", label: "Manual" },
];

const ROUND_OPTIONS: { value: RoundPriceTo; label: string }[] = [
  { value: 0, label: "None" },
  { value: 100, label: "100" },
  { value: 500, label: "500" },
  { value: 1000, label: "1000" },
];

function normalizeCosts(oh: Overhead | null): OperationalCost[] {
  return oh?.costs || [];
}

export default function OverheadScreen() {
  const router = useRouter();
  const [outlet, setOutlet] = useState<Outlet>("");
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [newOutlet, setNewOutlet] = useState("");
  const [costs, setCosts] = useState<OperationalCost[]>([]);
  const [target, setTarget] = useState("1");
  const [allocationMethod, setAllocationMethod] = useState<AllocationMethod>("per_product");
  const [roundPriceTo, setRoundPriceTo] = useState<RoundPriceTo>(500);
  const [pricingProfile, setPricingProfile] = useState<PricingProfileId>("coffee_shop");
  const [customTargetFoodCost, setCustomTargetFoodCost] = useState("30");
  const [manualOverhead, setManualOverhead] = useState("0");
  const [projectedRevenue, setProjectedRevenue] = useState("0");
  const [targetMonthlyProfit, setTargetMonthlyProfit] = useState("0");
  const [totalInitialInvestment, setTotalInitialInvestment] = useState("0");
  const [userTargetRevenue, setUserTargetRevenue] = useState("0");

  const loadOutlets = async () => {
    const list = await repo.listOutlets();
    setOutlets(list);
    return list;
  };

  const load = async (o: Outlet) => {
    const oh = await repo.getOverhead(o);
    setCosts(normalizeCosts(oh));
    setTarget(String(oh?.targetSalesPerMonth || 1));
    setAllocationMethod(oh?.allocationMethod || "per_product");
    setRoundPriceTo(oh?.roundPriceTo ?? 500);
    setPricingProfile(oh?.pricingProfile || "coffee_shop");
    setCustomTargetFoodCost(String(oh?.customTargetFoodCost || 30));
    setManualOverhead(String(oh?.manualOverheadPerProduct || 0));
    setProjectedRevenue(String(oh?.projectedRevenue || 0));
    setTargetMonthlyProfit(String(oh?.targetMonthlyProfit || 0));
    setTotalInitialInvestment(String(oh?.totalInitialInvestment || 0));
    setUserTargetRevenue(String(oh?.userTargetRevenue || 0));
  };

  useEffect(() => {
    (async () => {
      const list = await loadOutlets();
      const o = (await repo.getActiveOutlet()) || list[0] || "";
      setOutlet(o);
      if (o) await load(o);
    })();
  }, []);

  const updateCost = (id: string, patch: Partial<OperationalCost>) => {
    setCosts((items) => items.map((item) => {
      if (item.id !== id) return item;
      const next = { ...item, ...patch };
      next.name = next.name || next.nama;
      next.amount = next.amount ?? next.nominal;
      next.nominal = next.nominal ?? next.amount ?? 0;
      next.period = next.period || next.periode;
      next.periode = next.periode || next.period || "monthly";
      return next;
    }));
  };

  const buildOverhead = (): Overhead => {
    const byId = new Map(costs.map((item) => [item.id, item.nominal]));
    return {
      outlet,
      sewa: byId.get("sewa") || 0,
      gaji: byId.get("gaji") || 0,
      listrik: byId.get("listrik") || 0,
      air: byId.get("air") || 0,
      internet: byId.get("internet") || 0,
      marketing: byId.get("marketing") || 0,
      lain: byId.get("lainnya") || 0,
      targetSalesPerMonth: parseNumber(target),
      costs,
      allocationMethod,
      roundPriceTo,
      pricingProfile,
      customTargetFoodCost: parseNumber(customTargetFoodCost),
      manualOverheadPerProduct: parseNumber(manualOverhead),
      projectedRevenue: parseNumber(projectedRevenue),
      targetMonthlyProfit: parseNumber(targetMonthlyProfit),
      totalInitialInvestment: parseNumber(totalInitialInvestment),
      userTargetRevenue: parseNumber(userTargetRevenue),
    };
  };

  const ohPreview = buildOverhead();
  const revenue = parseNumber(projectedRevenue);
  const breakdown = operationalCostBreakdown(ohPreview, revenue);
  const perProduct = overheadPerProduct(ohPreview, revenue);
  const targetFc = getProfileTargetFoodCost(ohPreview);

  const validate = () => {
    if (parseNumber(projectedRevenue) < 0 || parseNumber(targetMonthlyProfit) < 0 || parseNumber(totalInitialInvestment) < 0 || parseNumber(userTargetRevenue) < 0) {
      Alert.alert("Input tidak valid", "Omzet, target laba, investasi, dan target omzet tidak boleh negatif.");
      return false;
    }
    const totalPct = costs.reduce((sum, item) => sum + (item.calculationType === "PERCENTAGE_OF_REVENUE" && item.isActive !== false ? parseNumber(String(item.percentage || 0)) : 0), 0);
    if (totalPct >= 100) {
      Alert.alert("Persentase terlalu besar", "Total persentase biaya variabel harus kurang dari 100% agar BEP bisa dihitung.");
      return false;
    }
    return true;
  };

  const save = async () => {
    if (!outlet.trim()) {
      Alert.alert("Outlet belum ada", "Buat outlet terlebih dahulu sebelum menyimpan operational cost.");
      return;
    }
    if (!validate()) return;
    await repo.saveOverhead(ohPreview);
    await repo.setActiveOutlet(outlet);
    router.back();
  };

  const createOutlet = async () => {
    const name = newOutlet.trim();
    if (!name) {
      Alert.alert("Nama Outlet", "Isi nama outlet terlebih dahulu.");
      return;
    }
    await repo.createOutlet(name);
    setNewOutlet("");
    const list = await loadOutlets();
    setOutlet(name);
    await load(name);
    if (!list.includes(name)) setOutlets([...list, name].sort((a, b) => a.localeCompare(b)));
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Operational Cost</Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          <Field label="Outlet">
            <View style={styles.wrap}>
              {outlets.map((o) => (
                <TouchableOpacity key={o} testID={`oh-outlet-${o}`} onPress={async () => { setOutlet(o); await repo.setActiveOutlet(o); await load(o); }} style={[styles.chip, outlet === o && styles.chipActive]}>
                  <Text style={[styles.chipText, outlet === o && { color: "#FFF" }]}>{o}</Text>
                </TouchableOpacity>
              ))}
              {outlets.length === 0 && <Text style={styles.emptyText}>Belum ada outlet. Buat outlet pertama untuk mulai.</Text>}
            </View>
          </Field>

          <Section title="Outlet Baru">
            <Field label="Nama Outlet">
              <Input testID="oh-new-outlet" value={newOutlet} onChangeText={setNewOutlet} placeholder="contoh: Outlet Kemang" />
            </Field>
            <PrimaryButton testID="oh-create-outlet" label="Buat Outlet" icon="add-outline" onPress={createOutlet} />
          </Section>

          <Section title="Operasional">
            <View style={{ flexDirection: "row", gap: SPACE.sm }}>
              <PrimaryButton testID="open-outlet-cost" label="Biaya Outlet" icon="storefront-outline" onPress={() => {}} disabled style={{ flex: 1 }} />
              <PrimaryButton testID="open-global-cost" label="Biaya Global" icon="business-outline" onPress={() => router.push("/global-costs" as any)} style={{ flex: 1 }} />
            </View>
          </Section>

          <Section title="Asumsi Outlet">
            <Field label="Projected Revenue / Omzet Bulanan">
              <Input testID="oh-projected-revenue" keyboardType="numeric" value={projectedRevenue} onChangeText={setProjectedRevenue} placeholder="0" />
            </Field>
            <Field label="Target Penjualan / Bulan">
              <Input testID="oh-target" keyboardType="numeric" value={target} onChangeText={setTarget} />
            </Field>
            <Field label="Target Profit Bulanan">
              <Input testID="oh-target-profit" keyboardType="numeric" value={targetMonthlyProfit} onChangeText={setTargetMonthlyProfit} placeholder="0" />
            </Field>
            <Field label="Total Initial Investment">
              <Input testID="oh-investment" keyboardType="numeric" value={totalInitialInvestment} onChangeText={setTotalInitialInvestment} placeholder="0" />
            </Field>
            <Field label="User Target Omzet">
              <Input testID="oh-user-target-revenue" keyboardType="numeric" value={userTargetRevenue} onChangeText={setUserTargetRevenue} placeholder="0" />
            </Field>
          </Section>

          <Section title="Biaya Operasional">
            <View style={{ gap: SPACE.sm }}>
              {costs.map((item) => {
                const isPercentage = item.calculationType === "PERCENTAGE_OF_REVENUE";
                return (
                  <Card key={item.id}>
                    <View style={styles.costHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.costName}>{item.name || item.nama}</Text>
                        <Text style={styles.costMeta}>{isPercentage ? "Persentase omzet" : "Fixed cost"}</Text>
                      </View>
                      <Switch
                        value={item.isActive !== false}
                        onValueChange={(value) => updateCost(item.id, { isActive: value })}
                        trackColor={{ false: COLORS.border, true: COLORS.primary }}
                        thumbColor="#FFF"
                      />
                    </View>
                    <View style={styles.wrap}>
                      {(["FIXED", "PERCENTAGE_OF_REVENUE"] as const).map((type) => (
                        <TouchableOpacity
                          key={type}
                          onPress={() => updateCost(item.id, { calculationType: type })}
                          style={[styles.smallChip, item.calculationType === type && styles.chipActive]}
                        >
                          <Text style={[styles.smallChipText, item.calculationType === type && { color: "#FFF" }]}>{type === "FIXED" ? "Fixed" : "% Omzet"}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {isPercentage ? (
                      <Field label="Persentase dari omzet (%)">
                        <Input
                          testID={`oh-pct-${item.id}`}
                          keyboardType="numeric"
                          value={item.percentage ? String(item.percentage) : ""}
                          onChangeText={(value) => updateCost(item.id, { percentage: Math.min(100, Math.max(0, parseNumber(value))) })}
                          placeholder="0"
                        />
                      </Field>
                    ) : (
                      <>
                        <Field label="Nominal">
                          <Input
                            testID={`oh-cost-${item.id}`}
                            keyboardType="numeric"
                            value={item.nominal ? String(item.nominal) : ""}
                            onChangeText={(value) => {
                              const n = Math.max(0, parseNumber(value));
                              updateCost(item.id, { nominal: n, amount: n });
                            }}
                            placeholder="0"
                          />
                        </Field>
                        <View style={styles.wrap}>
                          {PERIODS.map((period) => (
                            <TouchableOpacity
                              key={period.value}
                              onPress={() => updateCost(item.id, { periode: period.value, period: period.value })}
                              style={[styles.smallChip, (item.period || item.periode) === period.value && styles.chipActive]}
                            >
                              <Text style={[styles.smallChipText, (item.period || item.periode) === period.value && { color: "#FFF" }]}>{period.label}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </>
                    )}
                  </Card>
                );
              })}
            </View>
          </Section>

          <Section title="Setting Pricing">
            <Field label="Metode Alokasi Simulasi">
              <View style={styles.wrap}>
                {ALLOCATIONS.map((item) => (
                  <TouchableOpacity key={item.value} onPress={() => setAllocationMethod(item.value)} style={[styles.chip, allocationMethod === item.value && styles.chipActive]}>
                    <Text style={[styles.chipText, allocationMethod === item.value && { color: "#FFF" }]}>{item.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </Field>
            {allocationMethod === "manual" && (
              <Field label="Overhead Manual / Produk">
                <Input testID="oh-manual-overhead" keyboardType="numeric" value={manualOverhead} onChangeText={setManualOverhead} />
              </Field>
            )}
            <Field label="Pembulatan Harga">
              <View style={styles.wrap}>
                {ROUND_OPTIONS.map((item) => (
                  <TouchableOpacity key={item.value} onPress={() => setRoundPriceTo(item.value)} style={[styles.chip, roundPriceTo === item.value && styles.chipActive]}>
                    <Text style={[styles.chipText, roundPriceTo === item.value && { color: "#FFF" }]}>{item.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </Field>
            <Field label="Pricing Profile">
              <View style={styles.wrap}>
                {PRICING_PROFILES.map((profile) => (
                  <TouchableOpacity key={profile.id} onPress={() => setPricingProfile(profile.id)} style={[styles.chip, pricingProfile === profile.id && styles.chipActive]}>
                    <Text style={[styles.chipText, pricingProfile === profile.id && { color: "#FFF" }]}>{profile.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </Field>
            {pricingProfile === "custom" && (
              <Field label="Target Food Cost Custom (%)">
                <Input testID="oh-custom-fc" keyboardType="numeric" value={customTargetFoodCost} onChangeText={setCustomTargetFoodCost} />
              </Field>
            )}
            <Card>
              <Row label="Fixed Operational Cost" value={formatIDR(breakdown.fixedCost)} />
              <Row label="Variable Cost Omzet" value={`${breakdown.percentageRate.toFixed(1)}% / ${formatIDR(breakdown.percentageCost)}`} />
              <Row label="Total Operational Cost" value={formatIDR(breakdown.totalCost)} bold />
              <Row label="Estimasi overhead per porsi" value={formatIDR(perProduct)} accent bold />
              <Text style={styles.note}>Nilai overhead per porsi hanya simulasi berdasarkan target penjualan outlet dan bukan bagian dari HPP resep.</Text>
              <Row label="Target FC profile" value={`${targetFc.toFixed(0)}%`} />
            </Card>
          </Section>

          <PrimaryButton testID="oh-save" label="Simpan Operational Cost" onPress={save} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "700", color: COLORS.textPrimary },
  wrap: { flexDirection: "row", gap: SPACE.sm, flexWrap: "wrap", marginBottom: SPACE.sm },
  chip: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: COLORS.bg },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 12, color: COLORS.textPrimary, fontWeight: "600" },
  smallChip: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: COLORS.bg },
  smallChipText: { fontSize: 11, color: COLORS.textPrimary, fontWeight: "600" },
  emptyText: { fontSize: 12, color: COLORS.textMuted, paddingVertical: SPACE.sm },
  costHeader: { flexDirection: "row", alignItems: "center", marginBottom: SPACE.sm },
  costName: { fontSize: 14, color: COLORS.textPrimary, fontWeight: "800" },
  costMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  note: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16, marginVertical: SPACE.sm },
});
