import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, Field, Input, PrimaryButton, Row, Section, SecondaryButton } from "@/src/components/ui";
import { COLORS, SPACE } from "@/src/theme";
import { makeId, repo } from "@/src/data/repo";
import { GlobalCostAllocationMethod, GlobalCostCategory, GlobalCostPeriod, GlobalOperationalCost, Outlet } from "@/src/data/types";
import { formatIDR, parseNumber } from "@/src/data/format";
import { globalCostMonthlyAmount, globalCostRemainingAmount, globalCostRemainingInstallments, validateGlobalCostAllocation } from "@/src/data/compute";

const CATEGORIES: { value: GlobalCostCategory; label: string }[] = [
  { value: "LEADER_SALARY", label: "Gaji leader" },
  { value: "ADMIN_SALARY", label: "Gaji admin" },
  { value: "ASSET_INSTALLMENT", label: "Cicilan aset" },
  { value: "SOFTWARE", label: "Software" },
  { value: "MARKETING", label: "Marketing pusat" },
  { value: "OTHER", label: "Lainnya" },
];

const PERIODS: { value: GlobalCostPeriod; label: string }[] = [
  { value: "MONTHLY", label: "Bulanan" },
  { value: "ONE_TIME", label: "Sekali" },
];

const ALLOCATIONS: { value: GlobalCostAllocationMethod; label: string }[] = [
  { value: "EQUAL", label: "Bagi rata" },
  { value: "CUSTOM", label: "Custom" },
  { value: "UNALLOCATED", label: "Tidak dialokasi" },
];

function emptyCost(outlets: Outlet[]): GlobalOperationalCost {
  const now = new Date().toISOString();
  return {
    id: makeId("gcost"),
    name: "",
    category: "LEADER_SALARY",
    amount: 0,
    period: "MONTHLY",
    allocationMethod: "EQUAL",
    allocations: Object.fromEntries(outlets.map((outlet) => [outlet, 0])),
    notes: "",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
}

export default function GlobalCostsScreen() {
  const router = useRouter();
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [costs, setCosts] = useState<GlobalOperationalCost[]>([]);
  const [form, setForm] = useState<GlobalOperationalCost>(emptyCost([]));

  const load = async () => {
    const [outletList, costList] = await Promise.all([repo.listOutlets(), repo.listGlobalOperationalCosts()]);
    setOutlets(outletList);
    setCosts(costList);
    setForm((prev) => ({ ...prev, allocations: { ...Object.fromEntries(outletList.map((outlet) => [outlet, 0])), ...(prev.allocations || {}) } }));
  };

  useEffect(() => {
    load();
  }, []);

  const update = (patch: Partial<GlobalOperationalCost>) => setForm((prev) => ({ ...prev, ...patch, updatedAt: new Date().toISOString() }));
  const updateAllocation = (outlet: Outlet, value: string) => {
    const n = Math.max(0, parseNumber(value));
    setForm((prev) => ({ ...prev, allocations: { ...(prev.allocations || {}), [outlet]: n } }));
  };

  const save = async () => {
    const prepared: GlobalOperationalCost = {
      ...form,
      amount: form.category === "ASSET_INSTALLMENT" ? Math.max(0, form.installmentAmount || 0) : Math.max(0, form.amount || 0),
      installmentAmount: Math.max(0, form.installmentAmount || 0),
      totalInstallments: Math.max(0, form.totalInstallments || 0),
      paidInstallments: Math.max(0, form.paidInstallments || 0),
    };
    const error = validateGlobalCostAllocation(prepared, outlets);
    if (error) {
      Alert.alert("Input belum valid", error);
      return;
    }
    await repo.saveGlobalOperationalCost(prepared);
    setForm(emptyCost(outlets));
    await load();
  };

  const edit = (cost: GlobalOperationalCost) => {
    setForm({ ...cost, allocations: { ...Object.fromEntries(outlets.map((outlet) => [outlet, 0])), ...(cost.allocations || {}) } });
  };

  const remove = (id: string) => {
    Alert.alert("Hapus biaya global?", "Biaya global ini akan dihapus dari ringkasan bisnis dan alokasi outlet.", [
      { text: "Batal", style: "cancel" },
      { text: "Hapus", style: "destructive", onPress: async () => { await repo.deleteGlobalOperationalCost(id); await load(); } },
    ]);
  };

  const monthly = globalCostMonthlyAmount(form);
  const customTotal = outlets.reduce((sum, outlet) => sum + Math.max(0, form.allocations?.[outlet] || 0), 0);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Biaya Global</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <Section title="Form Biaya Global">
          <Field label="Nama biaya">
            <Input testID="global-cost-name" value={form.name} onChangeText={(value) => update({ name: value })} placeholder="contoh: Gaji leader" />
          </Field>
          <Field label="Kategori">
            <View style={styles.wrap}>
              {CATEGORIES.map((item) => (
                <TouchableOpacity key={item.value} onPress={() => update({ category: item.value })} style={[styles.chip, form.category === item.value && styles.chipActive]}>
                  <Text style={[styles.chipText, form.category === item.value && { color: "#FFF" }]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </Field>
          {form.category === "ASSET_INSTALLMENT" ? (
            <>
              <Field label="Nama aset">
                <Input testID="global-asset-name" value={form.assetName || ""} onChangeText={(value) => update({ assetName: value })} placeholder="contoh: Mesin espresso" />
              </Field>
              <Field label="Nilai cicilan bulanan">
                <Input testID="global-installment-amount" keyboardType="numeric" value={form.installmentAmount ? String(form.installmentAmount) : ""} onChangeText={(value) => update({ installmentAmount: Math.max(0, parseNumber(value)), amount: Math.max(0, parseNumber(value)) })} placeholder="0" />
              </Field>
              <View style={{ flexDirection: "row", gap: SPACE.md }}>
                <View style={{ flex: 1 }}>
                  <Field label="Jumlah cicilan">
                    <Input testID="global-installments-total" keyboardType="numeric" value={form.totalInstallments ? String(form.totalInstallments) : ""} onChangeText={(value) => update({ totalInstallments: Math.max(0, parseNumber(value)) })} placeholder="0" />
                  </Field>
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Sudah dibayar">
                    <Input testID="global-installments-paid" keyboardType="numeric" value={form.paidInstallments ? String(form.paidInstallments) : ""} onChangeText={(value) => update({ paidInstallments: Math.max(0, parseNumber(value)) })} placeholder="0" />
                  </Field>
                </View>
              </View>
              <Field label="Tanggal mulai">
                <Input testID="global-installment-start" value={form.startDate || ""} onChangeText={(value) => update({ startDate: value })} placeholder="YYYY-MM-DD" />
              </Field>
            </>
          ) : (
            <Field label="Nominal">
              <Input testID="global-cost-amount" keyboardType="numeric" value={form.amount ? String(form.amount) : ""} onChangeText={(value) => update({ amount: Math.max(0, parseNumber(value)) })} placeholder="0" />
            </Field>
          )}
          <Field label="Periode">
            <View style={styles.wrap}>
              {PERIODS.map((item) => (
                <TouchableOpacity key={item.value} onPress={() => update({ period: item.value })} style={[styles.chip, form.period === item.value && styles.chipActive]}>
                  <Text style={[styles.chipText, form.period === item.value && { color: "#FFF" }]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </Field>
          <Field label="Metode alokasi">
            <View style={styles.wrap}>
              {ALLOCATIONS.map((item) => (
                <TouchableOpacity key={item.value} onPress={() => update({ allocationMethod: item.value })} style={[styles.chip, form.allocationMethod === item.value && styles.chipActive]}>
                  <Text style={[styles.chipText, form.allocationMethod === item.value && { color: "#FFF" }]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </Field>
          {form.allocationMethod === "CUSTOM" && (
            <Card style={{ marginBottom: SPACE.md }}>
              {outlets.map((outlet) => (
                <Field key={outlet} label={`Alokasi ${outlet}`}>
                  <Input testID={`global-allocation-${outlet}`} keyboardType="numeric" value={form.allocations?.[outlet] ? String(form.allocations[outlet]) : ""} onChangeText={(value) => updateAllocation(outlet, value)} placeholder="0" />
                </Field>
              ))}
              <Row label="Total alokasi" value={formatIDR(customTotal)} />
              <Row label="Nominal bulanan" value={formatIDR(monthly)} accent />
            </Card>
          )}
          <Field label="Catatan">
            <Input testID="global-cost-notes" value={form.notes || ""} onChangeText={(value) => update({ notes: value })} placeholder="opsional" />
          </Field>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Aktif</Text>
            <Switch value={form.isActive} onValueChange={(value) => update({ isActive: value })} trackColor={{ false: COLORS.border, true: COLORS.primary }} thumbColor="#FFF" />
          </View>
          <Card style={{ marginBottom: SPACE.md }}>
            <Row label="Biaya bulanan aktif" value={formatIDR(monthly)} bold />
            {form.category === "ASSET_INSTALLMENT" && (
              <>
                <Row label="Sisa cicilan" value={`${globalCostRemainingInstallments(form)}x`} />
                <Row label="Sisa nominal" value={formatIDR(globalCostRemainingAmount(form))} />
              </>
            )}
          </Card>
          <PrimaryButton testID="global-cost-save" label="Simpan Biaya Global" onPress={save} />
        </Section>

        <Section title="Daftar Biaya Global">
          {costs.length === 0 ? (
            <Card><Text style={styles.empty}>Belum ada biaya global.</Text></Card>
          ) : costs.map((cost) => (
            <Card key={cost.id} style={{ marginBottom: SPACE.sm }}>
              <View style={styles.costRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.costName}>{cost.name}</Text>
                  <Text style={styles.costMeta}>{cost.category} / {cost.allocationMethod} / {cost.isActive ? "Aktif" : "Nonaktif"}</Text>
                </View>
                <Text style={styles.costAmount}>{formatIDR(globalCostMonthlyAmount(cost))}</Text>
              </View>
              {cost.category === "ASSET_INSTALLMENT" && (
                <Text style={styles.note}>Sisa {globalCostRemainingInstallments(cost)}x / {formatIDR(globalCostRemainingAmount(cost))}</Text>
              )}
              <View style={{ flexDirection: "row", gap: SPACE.sm, marginTop: SPACE.sm }}>
                <SecondaryButton label="Edit" icon="create-outline" onPress={() => edit(cost)} style={{ flex: 1 }} />
                <SecondaryButton label="Hapus" icon="trash-outline" onPress={() => remove(cost.id)} style={{ flex: 1, borderColor: COLORS.danger }} />
              </View>
            </Card>
          ))}
        </Section>
      </ScrollView>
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
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SPACE.md },
  switchLabel: { fontSize: 13, color: COLORS.textSecondary, fontWeight: "600" },
  empty: { fontSize: 13, color: COLORS.textMuted, textAlign: "center", paddingVertical: SPACE.md },
  costRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.md },
  costName: { fontSize: 15, fontWeight: "800", color: COLORS.textPrimary },
  costMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  costAmount: { fontSize: 14, fontWeight: "800", color: COLORS.primary },
  note: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16, marginTop: SPACE.sm },
});
