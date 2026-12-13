import { View, Text, StyleSheet, ScrollView, TouchableOpacity, KeyboardAvoidingView, Platform, Alert, Modal, FlatList, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Card, Field, Input, PrimaryButton, SecondaryButton, Section, Row, KpiCard } from "@/src/components/ui";
import { COLORS, RADIUS, SPACE } from "@/src/theme";
import { repo } from "@/src/data/repo";
import { BazarEvent, isAvailableAt, Outlet, Product, Recipe, Ingredient, Overhead, TenantFeeAiAnalysis, TenantFeeCalculation, TenantFeeCalculationInput } from "@/src/data/types";
import { avgFoodCostPct, bepRevenue, computeScenario, eventCostBreakdown, eventTotalCost, ingredientRequirementReport, productMixMetrics, targetOmzet, visitorProjection } from "@/src/data/bazar";
import { formatIDR, formatPct, parseNumber } from "@/src/data/format";
import { tenantFeeFingerprint } from "@/src/data/tenantFee";

export default function EventDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [event, setEvent] = useState<BazarEvent | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [overhead, setOverhead] = useState<Overhead | null>(null);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [activeTab, setActiveTab] = useState<"overview" | "tenantFee">("overview");
  const [tenantFees, setTenantFees] = useState<TenantFeeCalculation[]>([]);
  const [tenantFeeDraft, setTenantFeeDraft] = useState<TenantFeeCalculationInput>(defaultTenantFeeInput());
  const [tenantFeePreview, setTenantFeePreview] = useState<TenantFeeCalculation | null>(null);
  const [selectedTenantFeeId, setSelectedTenantFeeId] = useState<string | undefined>();
  const [tenantFeeError, setTenantFeeError] = useState("");
  const [aiAnalysis, setAiAnalysis] = useState<TenantFeeAiAnalysis | null>(null);
  const [aiKeyDraft, setAiKeyDraft] = useState("");
  const [hasAiKey, setHasAiKey] = useState(false);

  useEffect(() => {
    (async () => {
      const [e, ps, rs, is, outletList] = await Promise.all([repo.getEvent(id as string), repo.listProducts(), repo.listRecipes(), repo.listIngredients(), repo.listOutlets()]);
      if (e) {
        setEvent(e);
        setOverhead(await repo.getOverhead(e.outlet));
        setTenantFeeDraft(defaultTenantFeeInput(e));
      }
      setProducts(ps); setRecipes(rs); setIngredients(is);
      setOutlets(outletList);
      setHasAiKey(await repo.hasOpenAiApiKey());
      if (e) setTenantFees(await repo.listTenantFees(e.id));
    })();
  }, [id]);

  const update = (patch: Partial<BazarEvent>) => setEvent((p) => p ? { ...p, ...patch } : p);
  const updateCost = (key: keyof BazarEvent["costs"], val: string) => setEvent((p) => p ? { ...p, costs: { ...p.costs, [key]: parseNumber(val) } } : p);
  const updateScenario = (level: "low" | "medium" | "high", key: "txPerDay" | "avgSpending", val: string) =>
    setEvent((p) => p ? { ...p, scenarios: { ...p.scenarios, [level]: { ...p.scenarios[level], [key]: parseNumber(val) } } } : p);
  const adjustDuration = (delta: number) =>
    setEvent((p) => p ? { ...p, durasiHari: Math.max(1, (p.durasiHari || 0) + delta) } : p);

  const opCost = event ? eventTotalCost(event) : 0;
  const mix = useMemo(() => event ? productMixMetrics(event, event.outlet, products, recipes, ingredients, overhead) : null, [event, products, recipes, ingredients, overhead]);
  const ingredientReport = useMemo(() => event ? ingredientRequirementReport(event, event.outlet, products, recipes, ingredients) : null, [event, products, recipes, ingredients]);
  const fcPct = useMemo(() => {
    if (!event) return 0;
    if (mix && mix.totalRevenue > 0) return (mix.totalHpp / mix.totalRevenue) * 100;
    return avgFoodCostPct(event.outlet, products, recipes, ingredients, overhead);
  }, [event, mix, products, recipes, ingredients, overhead]);
  const marginAvg = 100 - fcPct;

  const scenarios = useMemo(() => {
    if (!event) return null;
    return {
      low: computeScenario("Low", event.scenarios.low.txPerDay, event.scenarios.low.avgSpending, event.durasiHari, opCost, fcPct),
      medium: computeScenario("Medium", event.scenarios.medium.txPerDay, event.scenarios.medium.avgSpending, event.durasiHari, opCost, fcPct),
      high: computeScenario("High", event.scenarios.high.txPerDay, event.scenarios.high.avgSpending, event.durasiHari, opCost, fcPct),
    };
  }, [event, opCost, fcPct]);

  const projected = scenarios?.medium;

  const bep = bepRevenue(opCost, marginAvg);
  const avgSpendMed = event ? event.scenarios.medium.avgSpending : 0;
  const bepTx = avgSpendMed > 0 ? Math.ceil(bep / avgSpendMed) : 0;
  const bepProducts = mix && mix.totalQty > 0 && mix.totalRevenue > 0 ? Math.ceil((bep / mix.totalRevenue) * mix.totalQty) : 0;

  const reqOmzet = event ? targetOmzet(opCost, event.targetProfit, marginAvg) : 0;
  const reqTx = avgSpendMed > 0 ? Math.ceil(reqOmzet / avgSpendMed) : 0;
  const reqProducts = mix && mix.totalQty > 0 && mix.totalRevenue > 0 ? Math.ceil((reqOmzet / mix.totalRevenue) * mix.totalQty) : 0;

  const convAvgSpend = event?.scenarios.medium.avgSpending || 25000;
  const convCons = event ? visitorProjection(event.targetPengunjung, event.conversionRates.conservative, convAvgSpend) : { buyers: 0, omzet: 0 };
  const convNorm = event ? visitorProjection(event.targetPengunjung, event.conversionRates.normal, convAvgSpend) : { buyers: 0, omzet: 0 };
  const convAgg = event ? visitorProjection(event.targetPengunjung, event.conversionRates.aggressive, convAvgSpend) : { buyers: 0, omzet: 0 };

  useEffect(() => {
    if (!event || activeTab !== "tenantFee") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const preview = await repo.previewTenantFee(event.id, tenantFeeDraft);
        if (!cancelled) {
          setTenantFeePreview(preview);
          setTenantFeeError("");
          setAiAnalysis((current) => current && !isAiForActiveCalculation(current, preview)
            ? { ...current, status: "FAILED", errorCode: "STALE_CALCULATION", errorMessage: "Input kalkulasi berubah. Jalankan Analisis Ulang." }
            : current);
        }
      } catch (err) {
        if (!cancelled) {
          setTenantFeePreview(null);
          setTenantFeeError(err instanceof Error ? err.message : "Gagal menghitung tenant fee.");
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [event, activeTab, tenantFeeDraft]);

  if (!event) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.headerBar}>
          <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} /></TouchableOpacity>
          <Text style={styles.title}>Event</Text>
          <View style={{ width: 40 }} />
        </View>
        <Text style={{ padding: SPACE.lg, color: COLORS.textMuted }}>Memuat...</Text>
      </SafeAreaView>
    );
  }

  const save = async () => {
    await repo.saveEvent({ ...event, durasiHari: event.durasiHari > 0 ? event.durasiHari : 1 });
    router.back();
  };
  const remove = () => {
    Alert.alert("Hapus Event?", "Event akan dihapus permanen.", [
      { text: "Batal", style: "cancel" },
      { text: "Hapus", style: "destructive", onPress: async () => { await repo.deleteEvent(event.id); router.back(); } },
    ]);
  };
  const updateTenantFeeDraft = (patch: Partial<TenantFeeCalculationInput>) => setTenantFeeDraft((prev) => ({ ...prev, ...patch }));
  const saveTenantFee = async () => {
    try {
      const saved = await repo.saveTenantFee(event.id, tenantFeeDraft, selectedTenantFeeId);
      setSelectedTenantFeeId(saved.id);
      setTenantFeePreview(saved);
      setTenantFees(await repo.listTenantFees(event.id));
      setTenantFeeError("");
      Alert.alert("Tenant Fee tersimpan", "Skenario berhasil disimpan.");
    } catch (err) {
      Alert.alert("Gagal menyimpan", err instanceof Error ? err.message : "Tenant Fee gagal disimpan.");
    }
  };
  const selectTenantFee = async (calculation: TenantFeeCalculation) => {
    setSelectedTenantFeeId(calculation.id);
    setTenantFeeDraft({
      id: calculation.id,
      invitedGuests: calculation.invitedGuests,
      attendanceRate: calculation.attendanceRate,
      purchaseRate: calculation.purchaseRate,
      transactionsPerBuyer: calculation.transactionsPerBuyer,
      tenantCount: calculation.tenantCount,
      visitorSpendingBudget: calculation.visitorSpendingBudget,
      averageOrderValue: calculation.averageOrderValue,
      hppRate: calculation.hppRate,
      aovHppSource: calculation.aovHppSource,
      manualOverrideReason: calculation.manualOverrideReason || "",
      operationalCost: calculation.operationalCost,
      targetProfit: calculation.targetProfit,
      offeredRent: calculation.offeredRent ?? undefined,
      freeConsumptionType: calculation.freeConsumptionType,
      premiumAdjustmentRate: calculation.premiumAdjustmentRate,
      premiumFacilitiesNotes: calculation.premiumFacilitiesNotes || "",
      scenarioType: calculation.scenarioType,
      notes: calculation.notes || "",
    });
    setTenantFeePreview(calculation);
    setAiAnalysis(await repo.getLatestTenantFeeAiAnalysis(event.id, calculation.id));
  };
  const duplicateTenantFee = async (calculationId: string) => {
    try {
      const next = await repo.duplicateTenantFee(event.id, calculationId);
      await selectTenantFee(next);
      setTenantFees(await repo.listTenantFees(event.id));
    } catch (err) {
      Alert.alert("Gagal duplikasi", err instanceof Error ? err.message : "Skenario gagal diduplikasi.");
    }
  };
  const deleteTenantFee = async (calculationId: string) => {
    Alert.alert("Hapus Skenario?", "Kalkulasi tenant fee akan dihapus permanen.", [
      { text: "Batal", style: "cancel" },
      {
        text: "Hapus",
        style: "destructive",
        onPress: async () => {
          await repo.deleteTenantFee(event.id, calculationId);
          setTenantFees(await repo.listTenantFees(event.id));
          if (selectedTenantFeeId === calculationId) {
            setSelectedTenantFeeId(undefined);
            setAiAnalysis(null);
          }
        },
      },
    ]);
  };
  const generateAiAnalysis = async () => {
    if (!selectedTenantFeeId) {
      Alert.alert("Simpan dulu", "Simpan skenario sebelum membuat AI analysis.");
      return;
    }
    try {
      const result = await repo.generateTenantFeeAiAnalysis(event.id, selectedTenantFeeId);
      if (!tenantFeePreview || !isAiForActiveCalculation(result, tenantFeePreview)) {
        setAiAnalysis({ ...result, status: "FAILED", errorCode: "STALE_AI_RESPONSE", errorMessage: "Response AI tidak cocok dengan kalkulasi aktif. Jalankan Analisis Ulang." });
        return;
      }
      setAiAnalysis(result);
      if (result.status !== "SUCCEEDED") {
        Alert.alert("AI gagal", aiFailureText(result));
      }
    } catch (err) {
      Alert.alert("AI belum siap", err instanceof Error ? err.message : "Gagal menjalankan AI analysis.");
    }
  };
  const saveAiKey = async () => {
    await repo.setOpenAiApiKey(aiKeyDraft);
    setHasAiKey(!!aiKeyDraft.trim());
    setAiKeyDraft("");
    Alert.alert("API key tersimpan", "OpenAI API key disimpan lokal di perangkat ini.");
  };
  const removeAiKey = async () => {
    await repo.removeOpenAiApiKey();
    setHasAiKey(false);
    setAiKeyDraft("");
    Alert.alert("API key dihapus", "OpenAI API key sudah dihapus dari perangkat ini.");
  };
  const toggleComplete = async () => {
    update({ status: event.status === "completed" ? "planning" : "completed" });
  };
  const handleEventOutlet = async (nextOutlet: Outlet) => {
    if (nextOutlet === event.outlet) return;
    const invalidMix = event.productMix.filter((item) => {
      const p = products.find((x) => x.id === item.productId);
      return !p || !isAvailableAt(p, nextOutlet);
    });
    const applyOutlet = async (keepOnlyValid: boolean) => {
      update({
        outlet: nextOutlet,
        productMix: keepOnlyValid
          ? event.productMix.filter((item) => {
              const p = products.find((x) => x.id === item.productId);
              return !!p && isAvailableAt(p, nextOutlet);
            })
          : event.productMix,
      });
      setOverhead(await repo.getOverhead(nextOutlet));
    };

    if (invalidMix.length === 0) {
      await applyOutlet(false);
      return;
    }

    Alert.alert(
      "Ganti Outlet?",
      `${invalidMix.length} produk di product mix tidak tersedia di ${nextOutlet} dan akan dihapus dari mix.`,
      [
        { text: "Batal", style: "cancel" },
        { text: "Ganti", style: "destructive", onPress: () => { void applyOutlet(true); } },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.headerBar}>
        <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>{event.nama || "Event"}</Text>
        <TouchableOpacity testID="toggle-complete" onPress={toggleComplete} style={styles.iconBtn}>
          <Ionicons name={event.status === "completed" ? "checkmark-done-circle" : "checkmark-circle-outline"} size={22} color={event.status === "completed" ? COLORS.success : COLORS.textMuted} />
        </TouchableOpacity>
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">

          {/* Profitability Dashboard cards */}
          <View style={{ flexDirection: "row", gap: SPACE.md }}>
            <KpiCard label="Op. Cost" value={formatIDR(opCost)} testID="kpi-opcost" />
            <KpiCard label="Proj. Revenue" value={formatIDR(projected?.omzetEvent || 0)} testID="kpi-revenue" />
          </View>
          <View style={{ flexDirection: "row", gap: SPACE.md, marginTop: SPACE.md }}>
            <KpiCard label="Gross Profit" value={formatIDR(projected?.grossProfit || 0)} testID="kpi-gross" />
            <KpiCard label="Net Profit" value={formatIDR(projected?.netProfit || 0)} accent testID="kpi-net" />
          </View>
          <View style={{ flexDirection: "row", gap: SPACE.md, marginTop: SPACE.md }}>
            <KpiCard label="BEP Revenue" value={formatIDR(bep)} testID="kpi-bep" />
            <KpiCard label="ROI" value={formatPct(projected?.roiPct || 0)} testID="kpi-roi" />
          </View>

          <View style={styles.tabBar}>
            <TouchableOpacity testID="tab-overview" onPress={() => setActiveTab("overview")} style={[styles.tabButton, activeTab === "overview" && styles.tabButtonActive]}>
              <Text style={[styles.tabText, activeTab === "overview" && styles.tabTextActive]}>Overview</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="tab-tenant-fee" onPress={() => setActiveTab("tenantFee")} style={[styles.tabButton, activeTab === "tenantFee" && styles.tabButtonActive]}>
              <Text style={[styles.tabText, activeTab === "tenantFee" && styles.tabTextActive]}>Tenant Fee</Text>
            </TouchableOpacity>
          </View>

          {activeTab === "tenantFee" ? (
            <TenantFeeTab
              draft={tenantFeeDraft}
              preview={tenantFeePreview}
              calculations={tenantFees}
              selectedId={selectedTenantFeeId}
              aiAnalysis={aiAnalysis}
              aiKeyDraft={aiKeyDraft}
              hasAiKey={hasAiKey}
              error={tenantFeeError}
              onChange={updateTenantFeeDraft}
              onAiKeyChange={setAiKeyDraft}
              onSaveAiKey={saveAiKey}
              onRemoveAiKey={removeAiKey}
              onSave={saveTenantFee}
              onNew={() => { setSelectedTenantFeeId(undefined); setTenantFeeDraft(defaultTenantFeeInput(event)); setAiAnalysis(null); }}
              onSelect={selectTenantFee}
              onDuplicate={duplicateTenantFee}
              onDelete={deleteTenantFee}
              onGenerateAi={generateAiAnalysis}
            />
          ) : (
          <>
          <Section title="Informasi Event">
            <Field label="Nama Event"><Input testID="evt-nama" value={event.nama} onChangeText={(v) => update({ nama: v })} /></Field>
            <Field label="Lokasi"><Input testID="evt-lokasi" value={event.lokasi} onChangeText={(v) => update({ lokasi: v })} placeholder="contoh: SMP As Saadah" /></Field>
            <View style={{ flexDirection: "row", gap: SPACE.md }}>
              <View style={{ flex: 1 }}><Field label="Tanggal"><Input testID="evt-tanggal" value={event.tanggal} onChangeText={(v) => update({ tanggal: v })} placeholder="YYYY-MM-DD" /></Field></View>
              <View style={{ flex: 1 }}>
                <Field label="Durasi (hari)">
                  <View style={styles.dayInputRow}>
                    <TouchableOpacity testID="evt-durasi-minus" onPress={() => adjustDuration(-1)} style={styles.dayStepButton}>
                      <Ionicons name="remove" size={18} color={COLORS.textPrimary} />
                    </TouchableOpacity>
                    <Input
                      testID="evt-durasi"
                      keyboardType="numeric"
                      value={event.durasiHari ? String(event.durasiHari) : ""}
                      onChangeText={(v) => update({ durasiHari: parseNumber(v) })}
                      style={styles.dayInput}
                    />
                    <TouchableOpacity testID="evt-durasi-plus" onPress={() => adjustDuration(1)} style={styles.dayStepButton}>
                      <Ionicons name="add" size={18} color={COLORS.textPrimary} />
                    </TouchableOpacity>
                  </View>
                </Field>
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: SPACE.md }}>
              <View style={{ flex: 1 }}><Field label="Target Pengunjung"><Input testID="evt-pengunjung" keyboardType="numeric" value={String(event.targetPengunjung)} onChangeText={(v) => update({ targetPengunjung: parseNumber(v) })} /></Field></View>
              <View style={{ flex: 1 }}><Field label="Jam Operasional"><Input testID="evt-jam" value={event.jamOperasional} onChangeText={(v) => update({ jamOperasional: v })} placeholder="08:00 - 22:00" /></Field></View>
            </View>
            <Field label="Outlet (sumber harga & resep)">
              <View style={{ flexDirection: "row", gap: SPACE.sm, flexWrap: "wrap" }}>
                {outlets.map((o) => (
                  <TouchableOpacity key={o} testID={`evt-outlet-${o}`} onPress={() => { void handleEventOutlet(o); }} style={[styles.chip, event.outlet === o && styles.chipActive]}>
                    <Text style={[styles.chipText, event.outlet === o && { color: "#FFF" }]}>{o}</Text>
                  </TouchableOpacity>
                ))}
                {outlets.length === 0 && <Text style={{ color: COLORS.textMuted }}>Belum ada outlet.</Text>}
              </View>
            </Field>
          </Section>

          <Section title={`Operational Cost — Total ${formatIDR(opCost)}`}>
            <Card>
              {([
                ["sewa", "Sewa Tenant"], ["deposit", "Deposit"], ["listrik", "Listrik"],
                ["transportasi", "Transportasi"], ["parkir", "Parkir"], ["gajiStaff", "Gaji Staff"],
                ["freelancer", "Freelancer"], ["promosi", "Promosi"], ["dekorasi", "Dekorasi Booth"],
                ["banner", "Banner"], ["perlengkapan", "Perlengkapan"], ["lainnya", "Lainnya"],
              ] as [keyof BazarEvent["costs"], string][]).map(([k, label]) => (
                <View key={k} style={styles.costRow}>
                  <Text style={styles.costLabel}>{label}</Text>
                  <TextInput
                    testID={`cost-${k}`}
                    keyboardType="numeric"
                    value={String(event.costs[k] || "")}
                    onChangeText={(v) => updateCost(k, v)}
                    placeholder="0"
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.costInput}
                  />
                </View>
              ))}
            </Card>
          </Section>

          <Section title="Skenario Penjualan">
            {(["low", "medium", "high"] as const).map((lv) => {
              const s = scenarios![lv];
              const colorAccent = lv === "low" ? COLORS.warning : lv === "medium" ? COLORS.accent : COLORS.success;
              return (
                <Card key={lv} style={{ marginBottom: SPACE.sm }} testID={`scenario-${lv}`}>
                  <View style={styles.scenarioHead}>
                    <View style={[styles.scenarioDot, { backgroundColor: colorAccent }]} />
                    <Text style={styles.scenarioTitle}>{lv === "low" ? "Low Scenario" : lv === "medium" ? "Medium Scenario" : "High Scenario"}</Text>
                  </View>
                  <View style={{ flexDirection: "row", gap: SPACE.md }}>
                    <View style={{ flex: 1 }}>
                      <Field label="Tx / hari"><Input testID={`scn-${lv}-tx`} keyboardType="numeric" value={String(event.scenarios[lv].txPerDay)} onChangeText={(v) => updateScenario(lv, "txPerDay", v)} /></Field>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field label="Avg / tx (Rp)"><Input testID={`scn-${lv}-avg`} keyboardType="numeric" value={String(event.scenarios[lv].avgSpending)} onChangeText={(v) => updateScenario(lv, "avgSpending", v)} /></Field>
                    </View>
                  </View>
                  <View style={styles.divider} />
                  <Row label="Omzet harian" value={formatIDR(s.omzetHarian)} />
                  <Row label="Omzet event" value={formatIDR(s.omzetEvent)} bold accent />
                  <Row label={`COGS (FC ${formatPct(fcPct)})`} value={formatIDR(s.cogs)} />
                  <Row label="Gross Profit" value={formatIDR(s.grossProfit)} />
                  <Row label="Operational Cost" value={"- " + formatIDR(opCost)} />
                  <Row label="Net Profit" value={formatIDR(s.netProfit)} bold accent />
                  <Row label="ROI" value={formatPct(s.roiPct)} />
                </Card>
              );
            })}
          </Section>

          {/* Scenario comparison chart */}
          <Section title="Perbandingan Skenario">
            <Card>
              {(["low", "medium", "high"] as const).map((lv) => {
                const s = scenarios![lv];
                const max = Math.max(1, scenarios!.high.omzetEvent);
                return (
                  <View key={lv} style={{ marginBottom: 10 }}>
                    <View style={styles.barRowHead}>
                      <Text style={styles.barLbl}>{lv === "low" ? "Low" : lv === "medium" ? "Medium" : "High"}</Text>
                      <Text style={styles.barVal}>{formatIDR(s.omzetEvent)} • Net {formatIDR(s.netProfit)}</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width: `${(s.omzetEvent / max) * 100}%`, backgroundColor: COLORS.secondary }]} />
                    </View>
                    <View style={[styles.barTrack, { marginTop: 4 }]}>
                      <View style={[styles.barFill, { width: `${Math.max(0, (s.netProfit / max) * 100)}%`, backgroundColor: s.netProfit >= 0 ? COLORS.primary : COLORS.danger }]} />
                    </View>
                  </View>
                );
              })}
            </Card>
          </Section>

          <Section title={`Product Mix (${event.productMix.length} produk)`} action={
            <TouchableOpacity testID="add-mix-product" onPress={() => setProductPickerOpen(true)} style={styles.addBtn}>
              <Ionicons name="add" size={16} color="#FFF" />
              <Text style={styles.addBtnText}>Tambah</Text>
            </TouchableOpacity>
          }>
            {event.productMix.length === 0 ? (
              <Card><Text style={{ color: COLORS.textMuted, textAlign: "center", padding: SPACE.md }}>Belum ada produk dalam mix.</Text></Card>
            ) : mix!.rows.map((r) => (
              <View key={r.productId} style={styles.mixRow} testID={`mix-${r.productId}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.mixName}>{r.nama}</Text>
                  <Text style={styles.mixMeta}>Harga {formatIDR(r.hargaJual)} • HPP {formatIDR(r.hpp)} • Margin {formatPct(r.marginPct)}</Text>
                </View>
                <View style={{ alignItems: "center", marginHorizontal: 6 }}>
                  <TextInput
                    testID={`mix-qty-${r.productId}`}
                    keyboardType="numeric"
                    value={String(r.qty)}
                    onChangeText={(v) => update({ productMix: event.productMix.map((it) => it.productId === r.productId ? { ...it, qty: parseNumber(v) } : it) })}
                    style={styles.qtyInput}
                  />
                  <Text style={styles.qtyUnit}>pcs</Text>
                </View>
                <View style={{ alignItems: "flex-end", marginLeft: 4 }}>
                  <Text style={styles.mixRev}>{formatIDR(r.revenue)}</Text>
                  <TouchableOpacity testID={`mix-remove-${r.productId}`} onPress={() => update({ productMix: event.productMix.filter((it) => it.productId !== r.productId) })}>
                    <Ionicons name="close-circle" size={18} color={COLORS.danger} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
            {mix && event.productMix.length > 0 && (
              <Card style={{ marginTop: SPACE.sm }}>
                <Row label="Total Qty" value={String(mix.totalQty) + " pcs"} />
                <Row label="Total Revenue" value={formatIDR(mix.totalRevenue)} />
                <Row label="Total HPP" value={formatIDR(mix.totalHpp)} />
                <Row label="Gross Profit" value={formatIDR(mix.totalProfit)} bold accent />
                <Row label="Avg Margin" value={formatPct(mix.avgMargin)} />
              </Card>
            )}
          </Section>

          <Section title="Kebutuhan Bahan Baku">
            {!ingredientReport || ingredientReport.rows.length === 0 ? (
              <Card>
                <Text style={{ color: COLORS.textMuted, textAlign: "center", padding: SPACE.md }}>
                  Belum ada kebutuhan bahan. Lengkapi product mix dan resep produk terlebih dahulu.
                </Text>
              </Card>
            ) : (
              <>
                <Card style={{ marginBottom: SPACE.sm }}>
                  <Row label="Total estimasi HPP bahan" value={formatIDR(ingredientReport.totalCost)} bold accent />
                  <Row label="Jumlah bahan dibutuhkan" value={`${ingredientReport.rows.length} bahan`} />
                </Card>
                {ingredientReport.rows.map((row) => (
                  <View key={row.ingredientId} style={styles.ingredientRow} testID={`bazar-ingredient-need-${row.ingredientId}`}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ingredientName}>{row.nama}</Text>
                      <Text style={styles.ingredientMeta}>{row.kategori || "Tanpa kategori"}{row.supplier ? ` - ${row.supplier}` : ""}</Text>
                    </View>
                    <View style={{ alignItems: "flex-end", marginLeft: SPACE.sm }}>
                      <Text style={styles.ingredientQty}>{formatQty(row.qty)} {row.unit}</Text>
                      <Text style={styles.ingredientCost}>{formatIDR(row.totalCost)}</Text>
                    </View>
                  </View>
                ))}
              </>
            )}
            {!!ingredientReport?.missingRecipeProducts.length && (
              <Card style={{ marginTop: SPACE.sm }}>
                <Text style={styles.warningText}>
                  Produk tanpa resep: {ingredientReport.missingRecipeProducts.join(", ")}
                </Text>
              </Card>
            )}
          </Section>

          {/* Product Contribution chart */}
          {mix && mix.rows.length > 0 && (
            <Section title="Kontribusi Produk">
              <Card>
                {mix.rows.map((r) => (
                  <View key={r.productId} style={{ marginBottom: 8 }}>
                    <View style={styles.barRowHead}>
                      <Text style={styles.barLbl} numberOfLines={1}>{r.nama}</Text>
                      <Text style={styles.barVal}>{formatPct((r.revenue / Math.max(1, mix.totalRevenue)) * 100)}</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width: `${(r.revenue / Math.max(1, mix.totalRevenue)) * 100}%`, backgroundColor: COLORS.primary }]} />
                    </View>
                  </View>
                ))}
              </Card>
            </Section>
          )}

          <Section title="Break Even Point">
            <Card>
              <Row label={`Avg Margin (${mix && mix.totalRevenue > 0 ? "dari Mix" : "dari Outlet"})`} value={formatPct(marginAvg)} />
              <Row label="BEP Revenue" value={formatIDR(bep)} bold accent />
              <Row label={`BEP Transaksi (@${formatIDR(avgSpendMed)})`} value={`${bepTx} tx`} />
              {bepProducts > 0 && <Row label="BEP Produk (estimasi)" value={`${bepProducts} pcs`} />}
            </Card>
          </Section>

          <Section title="Target Omzet Planner">
            <Card>
              <Field label="Target Net Profit (Rp)">
                <Input testID="target-profit" keyboardType="numeric" value={String(event.targetProfit)} onChangeText={(v) => update({ targetProfit: parseNumber(v) })} />
              </Field>
              <Row label="Omzet Diperlukan" value={formatIDR(reqOmzet)} bold accent />
              <Row label={`Transaksi (@${formatIDR(avgSpendMed)})`} value={`${reqTx} tx`} />
              {reqProducts > 0 && <Row label="Produk Diperlukan" value={`${reqProducts} pcs`} />}
            </Card>
          </Section>

          <Section title="Analisis Konversi Pengunjung">
            <Card>
              <Row label="Target Pengunjung" value={`${event.targetPengunjung.toLocaleString("id-ID")} orang`} />
              <Row label={`Avg Spending`} value={formatIDR(convAvgSpend)} />
              <View style={styles.divider} />
              <ConvLine title="Konservatif" rate={event.conversionRates.conservative} buyers={convCons.buyers} omzet={convCons.omzet} onChange={(v) => update({ conversionRates: { ...event.conversionRates, conservative: parseNumber(v) } })} testID="conv-cons" />
              <ConvLine title="Normal" rate={event.conversionRates.normal} buyers={convNorm.buyers} omzet={convNorm.omzet} onChange={(v) => update({ conversionRates: { ...event.conversionRates, normal: parseNumber(v) } })} testID="conv-norm" />
              <ConvLine title="Agresif" rate={event.conversionRates.aggressive} buyers={convAgg.buyers} omzet={convAgg.omzet} onChange={(v) => update({ conversionRates: { ...event.conversionRates, aggressive: parseNumber(v) } })} testID="conv-agg" />
            </Card>
          </Section>

          <Section title="Breakdown Biaya">
            <Card>
              {eventCostBreakdown(event).map((c) => (
                <View key={c.label} style={{ marginBottom: 6 }}>
                  <View style={styles.barRowHead}>
                    <Text style={styles.barLbl}>{c.label}</Text>
                    <Text style={styles.barVal}>{formatIDR(c.value)}</Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View style={[styles.barFill, { width: `${(c.value / Math.max(1, opCost)) * 100}%`, backgroundColor: COLORS.accent }]} />
                  </View>
                </View>
              ))}
              {eventCostBreakdown(event).length === 0 && <Text style={{ color: COLORS.textMuted, textAlign: "center" }}>Belum ada biaya tercatat.</Text>}
            </Card>
          </Section>

          {event.status === "completed" && (
            <Section title="Hasil Aktual (Opsional)">
              <Card>
                <Field label="Revenue Aktual"><Input testID="actual-revenue" keyboardType="numeric" value={String(event.actualRevenue || "")} onChangeText={(v) => update({ actualRevenue: parseNumber(v) })} /></Field>
                <Field label="Op. Cost Aktual"><Input testID="actual-cost" keyboardType="numeric" value={String(event.actualCost || "")} onChangeText={(v) => update({ actualCost: parseNumber(v) })} /></Field>
              </Card>
            </Section>
          )}

          <PrimaryButton testID="evt-save" label="Simpan Event" onPress={save} style={{ marginTop: SPACE.md }} />
          <SecondaryButton testID="evt-delete" label="Hapus Event" icon="trash-outline" onPress={remove} style={{ marginTop: SPACE.sm, borderColor: COLORS.danger }} />
          </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={productPickerOpen} transparent animationType="fade" onRequestClose={() => setProductPickerOpen(false)}>
        <TouchableOpacity activeOpacity={1} style={styles.backdrop} onPress={() => setProductPickerOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Pilih Produk ({event.outlet})</Text>
            <FlatList
              data={products.filter((p) => isAvailableAt(p, event.outlet) && !event.productMix.find((m) => m.productId === p.id))}
              keyExtractor={(p) => p.id}
              ListEmptyComponent={<Text style={{ color: COLORS.textMuted, textAlign: "center", padding: 20 }}>Tidak ada produk tersedia.</Text>}
              renderItem={({ item }) => (
                <TouchableOpacity testID={`pick-mix-${item.id}`} onPress={() => { update({ productMix: [...event.productMix, { productId: item.id, qty: 10 }] }); setProductPickerOpen(false); }} style={styles.sheetItem}>
                  <Text style={styles.sheetItemText}>{item.nama}</Text>
                  <Ionicons name="add-circle" size={22} color={COLORS.primary} />
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

function defaultTenantFeeInput(event?: BazarEvent): TenantFeeCalculationInput {
  return {
    invitedGuests: event?.targetPengunjung && event.targetPengunjung > 0 ? event.targetPengunjung : 2500,
    attendanceRate: 0.85,
    purchaseRate: 0.7,
    transactionsPerBuyer: 1.2,
    tenantCount: 15,
    visitorSpendingBudget: undefined,
    aovHppSource: "PRODUCT_MIX",
    operationalCost: event ? eventTotalCost(event) || 500000 : 500000,
    targetProfit: event?.targetProfit || 500000,
    freeConsumptionType: "NONE",
    premiumAdjustmentRate: 0,
    scenarioType: "MODERATE",
  };
}

function TenantFeeTab({
  draft,
  preview,
  calculations,
  selectedId,
  aiAnalysis,
  aiKeyDraft,
  hasAiKey,
  error,
  onChange,
  onAiKeyChange,
  onSaveAiKey,
  onRemoveAiKey,
  onSave,
  onNew,
  onSelect,
  onDuplicate,
  onDelete,
  onGenerateAi,
}: {
  draft: TenantFeeCalculationInput;
  preview: TenantFeeCalculation | null;
  calculations: TenantFeeCalculation[];
  selectedId?: string;
  aiAnalysis: TenantFeeAiAnalysis | null;
  aiKeyDraft: string;
  hasAiKey: boolean;
  error: string;
  onChange: (patch: Partial<TenantFeeCalculationInput>) => void;
  onAiKeyChange: (value: string) => void;
  onSaveAiKey: () => void;
  onRemoveAiKey: () => void;
  onSave: () => void;
  onNew: () => void;
  onSelect: (item: TenantFeeCalculation) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onGenerateAi: () => void;
}) {
  const result = preview?.derivedResult;
  const sourceLabel = preview?.aovHppSource === "PRODUCT_MIX" ? "Product mix" : "Manual";
  return (
    <View>
      <Section title="Asumsi Funnel" action={<SecondaryButton testID="tenant-fee-new" label="Baru" icon="add-outline" onPress={onNew} style={{ paddingHorizontal: 12, paddingVertical: 8 }} />}>
        <Card>
          <View style={{ flexDirection: "row", gap: SPACE.md }}>
            <View style={{ flex: 1 }}><TenantNumberField label="Undangan" value={draft.invitedGuests} onChange={(v) => onChange({ invitedGuests: v })} testID="tenant-invited" /></View>
            <View style={{ flex: 1 }}><TenantNumberField label="Jumlah tenant" value={draft.tenantCount} onChange={(v) => onChange({ tenantCount: v })} testID="tenant-count" /></View>
          </View>
          <View style={{ flexDirection: "row", gap: SPACE.md }}>
            <View style={{ flex: 1 }}><TenantNumberField label="Kehadiran %" value={draft.attendanceRate * 100} onChange={(v) => onChange({ attendanceRate: v / 100 })} testID="tenant-attendance" /></View>
            <View style={{ flex: 1 }}><TenantNumberField label="Pembelian %" value={draft.purchaseRate * 100} onChange={(v) => onChange({ purchaseRate: v / 100 })} testID="tenant-purchase" /></View>
          </View>
          <TenantNumberField label="Transaksi per pembeli" value={draft.transactionsPerBuyer} onChange={(v) => onChange({ transactionsPerBuyer: v })} testID="tenant-tx-buyer" />
          <TenantNumberField label="Budget jajan per pengunjung" value={draft.visitorSpendingBudget || 0} onChange={(v) => onChange({ visitorSpendingBudget: v || undefined })} testID="tenant-visitor-budget" />
          <Text style={styles.aiDisclaimer}>AOV adalah nilai rata-rata satu transaksi. Budget jajan adalah total uang yang diperkirakan dibelanjakan satu pengunjung selama seluruh event, bisa lewat beberapa transaksi di tenant berbeda.</Text>
        </Card>
      </Section>

      <Section title="Ekonomi Tenant">
        <Card>
          <View style={styles.segmentRow}>
            {(["PRODUCT_MIX", "MANUAL"] as const).map((source) => (
              <TouchableOpacity key={source} onPress={() => onChange({ aovHppSource: source })} style={[styles.segmentButton, draft.aovHppSource === source && styles.segmentButtonActive]}>
                <Text style={[styles.segmentText, draft.aovHppSource === source && styles.segmentTextActive]}>{source === "PRODUCT_MIX" ? "Product Mix" : "Manual"}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {draft.aovHppSource === "MANUAL" && (
            <>
              <View style={{ flexDirection: "row", gap: SPACE.md }}>
                <View style={{ flex: 1 }}><TenantNumberField label="AOV Manual" value={draft.averageOrderValue || 0} onChange={(v) => onChange({ averageOrderValue: v })} testID="tenant-aov" /></View>
                <View style={{ flex: 1 }}><TenantNumberField label="HPP %" value={(draft.hppRate || 0) * 100} onChange={(v) => onChange({ hppRate: v / 100 })} testID="tenant-hpp" /></View>
              </View>
              <Field label="Alasan manual override">
                <Input testID="tenant-manual-reason" value={draft.manualOverrideReason || ""} onChangeText={(v) => onChange({ manualOverrideReason: v })} />
              </Field>
            </>
          )}
          <View style={{ flexDirection: "row", gap: SPACE.md }}>
            <View style={{ flex: 1 }}><TenantNumberField label="Biaya operasional" value={draft.operationalCost} onChange={(v) => onChange({ operationalCost: v })} testID="tenant-op-cost" /></View>
            <View style={{ flex: 1 }}><TenantNumberField label="Target laba" value={draft.targetProfit} onChange={(v) => onChange({ targetProfit: v })} testID="tenant-profit" /></View>
          </View>
          {draft.targetProfit === 0 && (
            <Text style={styles.warningText}>Target laba Rp0 membuat harga sewa wajar sama dengan titik impas. Tenant tidak memiliki target keuntungan.</Text>
          )}
          <TenantNumberField label="Harga sewa ditawarkan" value={draft.offeredRent || 0} onChange={(v) => onChange({ offeredRent: v || undefined })} testID="tenant-offer" />
          <TenantNumberField label="Premium adjustment %" value={draft.premiumAdjustmentRate * 100} onChange={(v) => onChange({ premiumAdjustmentRate: v / 100 })} testID="tenant-premium" />
          {draft.premiumAdjustmentRate > 0 && (
            <Field label="Catatan fasilitas premium">
              <Input testID="tenant-premium-notes" value={draft.premiumFacilitiesNotes || ""} onChangeText={(v) => onChange({ premiumFacilitiesNotes: v })} />
            </Field>
          )}
        </Card>
      </Section>

      {!!error && (
        <Card style={{ marginBottom: SPACE.md }}>
          <Text style={styles.warningText}>{error}</Text>
        </Card>
      )}

      {result && (
        <Section title={`Hasil Kalkulasi (${sourceLabel})`}>
          <Card>
            <Row label="Estimasi hadir" value={`${Math.round(result.potentialAttendance).toLocaleString("id-ID")} orang`} />
            <Row label="Total pembeli event" value={`${Math.round(result.buyers).toLocaleString("id-ID")} orang`} />
            <Row label="Pembeli per tenant" value={`${result.buyersPerTenant.toLocaleString("id-ID", { maximumFractionDigits: 2 })} orang`} />
            <Row label="Total transaksi event" value={`${Math.round(result.totalTransactions).toLocaleString("id-ID")} tx`} />
            <Row label="Transaksi per tenant" value={`${Math.round(result.transactionsPerTenant).toLocaleString("id-ID")} tx`} />
            <Row label="Total proyeksi omzet event" value={formatIDR(result.totalProjectedEventRevenue)} />
            <View style={styles.divider} />
            <Row label="Omzet per tenant" value={formatIDR(result.revenuePerTenant)} />
            <Row label="HPP" value={`- ${formatIDR(result.hppAmount)}`} />
            <Row label="Laba kotor" value={formatIDR(result.grossProfit)} />
            <Row label="Titik impas sewa" value={formatIDR(result.breakEvenRent)} />
            <Row label="Harga sewa wajar" value={formatIDR(result.fairRentDisplay)} bold accent />
            <Row label="Maksimum premium" value={formatIDR(result.premiumMaxRent)} />
            <Row label="Status penawaran" value={statusLabel(result.offerStatus)} bold />
            {result.offeredRentProfit != null && <MoneyStatusRow label="Laba pada penawaran" value={result.offeredRentProfit} />}
            <View style={styles.divider} />
            <Row label="Transaksi rata-rata/hari" value={`${Math.round(result.averageTransactionsPerDay).toLocaleString("id-ID")} tx`} />
            <Row label="Omzet rata-rata/hari" value={formatIDR(result.averageRevenuePerDay)} />
          </Card>
          <Card style={{ marginTop: SPACE.sm }}>
            <Row label="Rentang konservatif" value={`${formatIDR(result.conservativeRentLow)} - ${formatIDR(result.conservativeRentHigh)}`} />
            <Row label="Rentang wajar" value={`${formatIDR(result.fairRentLow)} - ${formatIDR(result.fairRentHigh)}`} bold accent />
          </Card>
          {!!preview?.productMixSnapshot.missingRecipeProducts.length && (
            <Card style={{ marginTop: SPACE.sm }}>
              <Text style={styles.warningText}>Produk tanpa resep lengkap: {preview.productMixSnapshot.missingRecipeProducts.join(", ")}</Text>
            </Card>
          )}
          <Card style={{ marginTop: SPACE.sm }}>
            <Row label="Budget jajan per pengunjung" value={draft.visitorSpendingBudget ? formatIDR(draft.visitorSpendingBudget) : "Belum diisi"} />
            <Row label="Estimasi belanja per pembeli" value={formatIDR(result.estimatedSpendPerBuyer)} />
            <Row label="Pemakaian budget" value={result.budgetUtilizationRate == null ? "Belum dinilai" : formatPct(result.budgetUtilizationRate)} />
            <Row label="Total potensi budget pengunjung" value={result.totalPotentialVisitorBudget == null ? "Belum dinilai" : formatIDR(result.totalPotentialVisitorBudget)} />
            <Row label="Total proyeksi omzet event" value={formatIDR(result.totalProjectedEventRevenue)} />
            <MoneyStatusRow label="Selisih budget vs proyeksi" value={result.budgetVariance || 0} />
            <Row label="Status budget" value={budgetStatusLabel(result.budgetValidationStatus)} bold />
            {result.budgetValidationStatus === "MELEBIHI_BUDGET" && draft.visitorSpendingBudget ? (
              <Text style={styles.warningText}>Proyeksi belanja per pembeli {formatIDR(result.estimatedSpendPerBuyer)} melebihi budget jajan {formatIDR(draft.visitorSpendingBudget)}. Turunkan AOV atau transaksi per pembeli agar proyeksi lebih realistis.</Text>
            ) : null}
          </Card>
          <PrimaryButton testID="tenant-fee-save" label={selectedId ? "Update Skenario" : "Simpan Skenario"} icon="save-outline" onPress={onSave} style={{ marginTop: SPACE.sm }} />
          {Platform.OS !== 'web' && <SecondaryButton testID="tenant-fee-ai" label={aiAnalysis?.errorCode === "STALE_CALCULATION" ? "Analisis Ulang" : "Generate AI Analysis"} icon="sparkles-outline" onPress={onGenerateAi} style={{ marginTop: SPACE.sm }} />}
        </Section>
      )}

      {aiAnalysis?.outputJson && (
        <Section title="AI Analysis">
          <Card>
            <Text style={styles.aiSummary}>{aiAnalysis.outputJson.summary}</Text>
            <Row label="Rekomendasi AI" value={aiRecommendationLabel(aiAnalysis.outputJson.recommendation)} bold accent />
            <Text style={styles.aiSubhead}>Faktor utama</Text>
            {aiAnalysis.outputJson.keyFactors.map((item) => <Text key={item} style={styles.aiBullet}>- {item}</Text>)}
            <Text style={styles.aiSubhead}>Risiko</Text>
            {aiAnalysis.outputJson.risks.map((risk) => <Text key={risk.title} style={styles.aiBullet}>- {risk.severity}: {risk.title}. {risk.mitigation}</Text>)}
            <Text style={styles.aiSubhead}>Poin negosiasi</Text>
            {aiAnalysis.outputJson.negotiationPoints.map((item) => <Text key={item} style={styles.aiBullet}>- {item}</Text>)}
            <Text style={styles.aiDisclaimer}>{aiAnalysis.outputJson.disclaimer}</Text>
          </Card>
        </Section>
      )}

      {aiAnalysis?.status === "FAILED" && (
        <Section title="AI Analysis">
          <Card>
            <Text style={styles.warningText}>{aiFailureText(aiAnalysis)}</Text>
          </Card>
        </Section>
      )}

      {Platform.OS === 'web' ? <Card><Text style={styles.aiDisclaimer}>AI Analysis versi web memerlukan layanan backend. Perhitungan Tenant Fee dan histori skenario tetap dapat digunakan.</Text></Card> : <Section title="AI Analysis Key">
        <Card>
          <Text style={styles.aiDisclaimer}>API key OpenAI disimpan lokal di perangkat ini. Kosongkan lalu simpan untuk menghapus, atau gunakan tombol hapus.</Text>
          {hasAiKey && <Text style={styles.mixMeta}>OpenAI API Key tersimpan</Text>}
          <Field label={hasAiKey ? "Ganti API key" : "OpenAI API key"}>
            <Input
              testID="tenant-ai-key"
              value={aiKeyDraft}
              onChangeText={onAiKeyChange}
              placeholder={hasAiKey ? "Key sudah tersimpan. Isi baru untuk mengganti." : "sk-..."}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
          </Field>
          <PrimaryButton testID="tenant-ai-key-save" label="Simpan API Key" icon="key-outline" onPress={onSaveAiKey} style={{ marginTop: SPACE.sm }} />
          {hasAiKey && <SecondaryButton testID="tenant-ai-key-remove" label="Hapus API Key" icon="trash-outline" onPress={onRemoveAiKey} style={{ marginTop: SPACE.sm, borderColor: COLORS.danger }} />}
        </Card>
      </Section>}

      <Section title="Histori Skenario">
        {calculations.length === 0 ? (
          <Card><Text style={{ color: COLORS.textMuted, textAlign: "center", padding: SPACE.md }}>Belum ada skenario tenant fee tersimpan.</Text></Card>
        ) : calculations.map((item) => (
          <Card key={item.id} style={{ marginBottom: SPACE.sm }} testID={`tenant-history-${item.id}`}>
            <TouchableOpacity onPress={() => { void onSelect(item); }}>
              <Text style={styles.scenarioTitle}>{item.scenarioType} - {formatIDR(item.derivedResult.fairRentDisplay)}</Text>
              <Text style={styles.mixMeta}>{new Date(item.updatedAt).toLocaleString("id-ID")} - {statusLabel(item.derivedResult.offerStatus)}</Text>
            </TouchableOpacity>
            <View style={{ flexDirection: "row", gap: SPACE.sm, marginTop: SPACE.sm }}>
              <SecondaryButton label="Duplikat" icon="copy-outline" onPress={() => { void onDuplicate(item.id); }} style={{ flex: 1 }} />
              <SecondaryButton label="Hapus" icon="trash-outline" onPress={() => { void onDelete(item.id); }} style={{ flex: 1, borderColor: COLORS.danger }} />
            </View>
          </Card>
        ))}
      </Section>
    </View>
  );
}

function TenantNumberField({ label, value, onChange, testID }: { label: string; value: number; onChange: (value: number) => void; testID: string }) {
  const [text, setText] = useState(value ? String(value) : "");

  useEffect(() => {
    const next = value ? String(value) : "";
    if (parseTenantFeeNumber(text) !== value && text !== next && !text.endsWith(".") && !text.endsWith(",")) {
      setText(next);
    }
  }, [value, text]);

  const handleChange = (next: string) => {
    setText(next);
    onChange(parseTenantFeeNumber(next));
  };

  return (
    <Field label={label}>
      <Input testID={testID} keyboardType="decimal-pad" value={text} onChangeText={handleChange} />
    </Field>
  );
}

function parseTenantFeeNumber(input: string): number {
  if (!input) return 0;
  const cleaned = input.replace(/[^0-9.,-]/g, "");
  const hasComma = cleaned.includes(",");
  const dotCount = (cleaned.match(/\./g) || []).length;
  const normalized = hasComma
    ? cleaned.replace(/\./g, "").replace(/,/g, ".")
    : dotCount > 1
      ? cleaned.replace(/\./g, "")
      : cleaned;
  const n = parseFloat(normalized);
  return isFinite(n) ? n : 0;
}

function MoneyStatusRow({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, styles.rowStrong, { color: value >= 0 ? COLORS.success : COLORS.danger }]}>{formatIDR(value)}</Text>
    </View>
  );
}

function statusLabel(status: string): string {
  if (status === "LAYAK") return "LAYAK";
  if (status === "PERTIMBANGKAN") return "PERTIMBANGKAN";
  if (status === "TIDAK_LAYAK") return "TIDAK LAYAK";
  return "Belum ada penawaran";
}

function budgetStatusLabel(status: string): string {
  if (status === "KONSERVATIF") return "KONSERVATIF";
  if (status === "REALISTIS") return "REALISTIS";
  if (status === "MELEBIHI_BUDGET") return "MELEBIHI BUDGET";
  return "BELUM DINILAI";
}

function aiFailureText(analysis: TenantFeeAiAnalysis): string {
  if (analysis.errorMessage) return analysis.errorMessage;
  if (analysis.errorCode?.startsWith("OPENAI_HTTP_401")) return "API key tidak valid atau sudah tidak aktif.";
  if (analysis.errorCode?.startsWith("OPENAI_HTTP_429")) return "Limit/rate limit OpenAI tercapai. Coba lagi nanti atau cek billing.";
  if (analysis.errorCode?.startsWith("OPENAI_HTTP_5")) return "Server OpenAI sedang bermasalah. Coba lagi nanti.";
  if (analysis.errorCode === "AI_SCHEMA_INVALID") return "Respons AI tidak sesuai format yang dibutuhkan aplikasi.";
  if (analysis.errorCode) return `AI gagal: ${analysis.errorCode}`;
  return "AI gagal. Cek API key dan koneksi internet perangkat.";
}

function isAiForActiveCalculation(analysis: TenantFeeAiAnalysis, calculation: TenantFeeCalculation): boolean {
  if (analysis.tenantFeeCalculationId !== calculation.id) return false;
  if (analysis.calculationFingerprint && analysis.calculationFingerprint !== tenantFeeFingerprint(calculation)) return false;
  const snapshot = analysis.inputSnapshot as any;
  const inputs = snapshot?.inputs || {};
  const result = snapshot?.derivedResult || {};
  if (inputs.offeredRent !== undefined && (inputs.offeredRent ?? null) !== (calculation.offeredRent ?? null)) return false;
  if (result.fairRentDisplay !== undefined && result.fairRentDisplay !== calculation.derivedResult.fairRentDisplay) return false;
  if (result.breakEvenRent !== undefined && result.breakEvenRent !== calculation.derivedResult.breakEvenRent) return false;
  if (result.offerStatus !== undefined && result.offerStatus !== calculation.derivedResult.offerStatus) return false;
  if (result.estimatedSpendPerBuyer !== undefined && result.estimatedSpendPerBuyer !== calculation.derivedResult.estimatedSpendPerBuyer) return false;
  if (result.budgetUtilizationRate !== undefined && (result.budgetUtilizationRate ?? null) !== (calculation.derivedResult.budgetUtilizationRate ?? null)) return false;
  if (result.totalPotentialVisitorBudget !== undefined && (result.totalPotentialVisitorBudget ?? null) !== (calculation.derivedResult.totalPotentialVisitorBudget ?? null)) return false;
  if (result.totalProjectedEventRevenue !== undefined && result.totalProjectedEventRevenue !== calculation.derivedResult.totalProjectedEventRevenue) return false;
  if (result.budgetValidationStatus !== undefined && result.budgetValidationStatus !== calculation.derivedResult.budgetValidationStatus) return false;
  return true;
}

function aiRecommendationLabel(value: string): string {
  if (value === "PROCEED") return "LANJUT";
  if (value === "NEGOTIATE") return "NEGOSIASI";
  if (value === "REJECT") return "TOLAK";
  return value;
}

function ConvLine({ title, rate, buyers, omzet, onChange, testID }: { title: string; rate: number; buyers: number; omzet: number; onChange: (v: string) => void; testID?: string }) {
  return (
    <View style={styles.convRow} testID={testID}>
      <View style={{ flex: 1 }}>
        <Text style={styles.convTitle}>{title}</Text>
        <Text style={styles.convMeta}>{Math.round(buyers).toLocaleString("id-ID")} pembeli • {formatIDR(omzet)}</Text>
      </View>
      <View style={{ alignItems: "center" }}>
        <TextInput keyboardType="numeric" value={String(rate)} onChangeText={onChange} style={styles.convInput} />
        <Text style={{ fontSize: 10, color: COLORS.textMuted }}>%</Text>
      </View>
    </View>
  );
}

function formatQty(value: number): string {
  return value.toLocaleString("id-ID", { maximumFractionDigits: 3 });
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  headerBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "700", color: COLORS.textPrimary, flex: 1, textAlign: "center" },
  chip: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: COLORS.bg },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 12, color: COLORS.textPrimary, fontWeight: "600" },
  tabBar: { flexDirection: "row", gap: SPACE.sm, marginVertical: SPACE.lg, backgroundColor: COLORS.bgMuted, borderRadius: 8, padding: 4, borderWidth: 1, borderColor: COLORS.border },
  tabButton: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 6 },
  tabButtonActive: { backgroundColor: COLORS.primary },
  tabText: { fontSize: 13, fontWeight: "700", color: COLORS.textSecondary },
  tabTextActive: { color: "#FFF" },
  segmentRow: { flexDirection: "row", gap: SPACE.sm, marginBottom: SPACE.md },
  segmentButton: { flex: 1, minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.bg },
  segmentButtonActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  segmentText: { fontSize: 12, fontWeight: "700", color: COLORS.textSecondary },
  segmentTextActive: { color: "#FFF" },
  aiSummary: { fontSize: 14, color: COLORS.textPrimary, fontWeight: "600", marginBottom: SPACE.sm },
  aiSubhead: { fontSize: 13, color: COLORS.textPrimary, fontWeight: "800", marginTop: SPACE.sm, marginBottom: 4 },
  aiBullet: { fontSize: 12, color: COLORS.textSecondary, marginBottom: 3, lineHeight: 18 },
  aiDisclaimer: { fontSize: 11, color: COLORS.textMuted, marginTop: SPACE.sm, lineHeight: 16 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  rowLabel: { fontSize: 13, color: COLORS.textSecondary },
  rowValue: { fontSize: 14, color: COLORS.textPrimary, fontWeight: "600" },
  rowStrong: { fontWeight: "800", fontSize: 16 },
  dayInputRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  dayStepButton: { width: 42, height: 44, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.bgMuted },
  dayInput: { flex: 1, textAlign: "center" },
  costRow: { flexDirection: "row", alignItems: "center", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  costLabel: { flex: 1, fontSize: 13, color: COLORS.textSecondary },
  costInput: { width: 140, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, textAlign: "right", fontSize: 13, color: COLORS.textPrimary, fontWeight: "700" },
  scenarioHead: { flexDirection: "row", alignItems: "center", marginBottom: SPACE.sm },
  scenarioDot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  scenarioTitle: { fontSize: 14, fontWeight: "700", color: COLORS.textPrimary },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 6 },
  barRowHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  barLbl: { fontSize: 12, color: COLORS.textPrimary, flex: 1, marginRight: 8 },
  barVal: { fontSize: 11, color: COLORS.textSecondary, fontWeight: "700" },
  barTrack: { height: 8, backgroundColor: COLORS.bgMuted, borderRadius: 4, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4 },
  addBtn: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.primary, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  addBtnText: { color: "#FFF", fontSize: 12, fontWeight: "700", marginLeft: 4 },
  mixRow: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.card, padding: SPACE.md, marginBottom: SPACE.sm },
  mixName: { fontSize: 13, fontWeight: "700", color: COLORS.textPrimary },
  mixMeta: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  qtyInput: { width: 56, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingVertical: 6, textAlign: "center", color: COLORS.textPrimary, fontWeight: "700" },
  qtyUnit: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  mixRev: { fontSize: 12, fontWeight: "700", color: COLORS.primary, marginBottom: 4 },
  ingredientRow: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.card, padding: SPACE.md, marginBottom: SPACE.sm },
  ingredientName: { fontSize: 13, fontWeight: "700", color: COLORS.textPrimary },
  ingredientMeta: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  ingredientQty: { fontSize: 13, fontWeight: "800", color: COLORS.textPrimary },
  ingredientCost: { fontSize: 11, fontWeight: "700", color: COLORS.primary, marginTop: 2 },
  warningText: { fontSize: 12, color: COLORS.warning, fontWeight: "700", lineHeight: 18 },
  convRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  convTitle: { fontSize: 13, fontWeight: "700", color: COLORS.textPrimary },
  convMeta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  convInput: { width: 56, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingVertical: 6, textAlign: "center", color: COLORS.textPrimary, fontWeight: "700" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: { backgroundColor: COLORS.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: SPACE.lg, maxHeight: "70%" },
  sheetTitle: { fontSize: 16, fontWeight: "700", color: COLORS.textPrimary, marginBottom: SPACE.md },
  sheetItem: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  sheetItemText: { fontSize: 14, color: COLORS.textPrimary, fontWeight: "600" },
});
