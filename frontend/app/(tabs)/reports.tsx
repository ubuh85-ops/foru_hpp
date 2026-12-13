import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, Share, Platform } from "react-native";
import { csvCell, downloadText, readBrowserFile } from '@/src/utils/browserFiles';
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Header } from "@/src/components/Header";
import { Card, PrimaryButton, SecondaryButton, Section, StatusBadge } from "@/src/components/ui";
import { COLORS, RADIUS, SPACE } from "@/src/theme";
import { repo } from "@/src/data/repo";
import { Ingredient, isAvailableAt, Outlet, Overhead, Product, Recipe } from "@/src/data/types";
import { computeProductMetrics, ProductMetrics } from "@/src/data/compute";
import { formatIDR, formatPct } from "@/src/data/format";

export default function ReportsScreen() {
  const [outlet, setOutlet] = useState<Outlet>("");
  const [products, setProducts] = useState<Product[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [overhead, setOverhead] = useState<Overhead | null>(null);

  const load = useCallback(async () => {
    const o = await repo.getActiveOutlet();
    setOutlet(o);
    const [p, i, r, oh] = await Promise.all([repo.listProducts(), repo.listIngredients(), repo.listRecipes(), repo.getOverhead(o)]);
    setProducts(p); setIngredients(i); setRecipes(r); setOverhead(oh);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const metrics: ProductMetrics[] = products
    .filter((p) => isAvailableAt(p, outlet))
    .map((p) => computeProductMetrics(p, outlet, recipes.find((r) => r.productId === p.id), ingredients, overhead, 0, products, recipes))
    .sort((a, b) => b.grossMargin - a.grossMargin);

  const exportCSV = async () => {
    const header = ["Nama Produk", "Kategori", "HPP Produk", "Harga Jual", "Food Cost %", "Gross Profit", "Gross Margin %", "Harga Ideal"].join(",");
    const rows = metrics.map((m) => [
      csvCell(m.product.nama),
      csvCell(m.product.kategori),
      Math.round(m.finalHpp),
      m.pricing.hargaJual,
      m.foodCost.toFixed(2),
      Math.round(m.grossProfit),
      m.grossMargin.toFixed(2),
      Math.round(m.idealPrice),
    ].join(","));
    const csv = [header, ...rows].join("\n");
    if (Platform.OS === 'web') { downloadText(csv, 'foru-hpp-laporan.csv', 'text/csv;charset=utf-8'); return; }
    try {
      await Share.share({ message: csv, title: `Laporan HPP - ${outlet}` });
    } catch {
      await Clipboard.setStringAsync(csv);
      Alert.alert("Disalin", "CSV disalin ke clipboard.");
    }
  };

  const exportIngredientsCSV = async () => {
    const header = ["Nama", "Kategori", "Supplier", "Satuan Beli", "Jumlah Beli", "Harga Beli", "Satuan Pakai", "Konversi"].join(",");
    const rows = ingredients
      .map((i) => [csvCell(i.nama), csvCell(i.kategori), csvCell(i.supplier), i.satuanBeli, i.jumlahBeli, i.hargaBeli, i.satuanPakai, i.nilaiKonversi].join(","));
    const csv = [header, ...rows].join("\n");
    if (Platform.OS === 'web') { downloadText(csv, 'foru-hpp-bahan.csv', 'text/csv;charset=utf-8'); return; }
    try {
      await Share.share({ message: csv, title: "Bahan Baku" });
    } catch {
      await Clipboard.setStringAsync(csv);
      Alert.alert("Disalin", "CSV disalin ke clipboard.");
    }
  };

  const importIngredientsCSV = async () => {
    let text = "";
    try {
      text = await Clipboard.getStringAsync();
    } catch {
      Alert.alert("Izin Clipboard Ditolak", "Browser menolak akses clipboard. Buka di aplikasi mobile, atau izinkan akses clipboard di pengaturan browser.");
      return;
    }
    if (!text || !text.includes(",")) {
      Alert.alert("Clipboard kosong", "Salin CSV bahan terlebih dahulu, lalu tekan tombol ini.\n\nFormat: Nama,Kategori,Supplier,SatuanBeli,JumlahBeli,HargaBeli,SatuanPakai,Konversi");
      return;
    }
    try {
      const lines = text.trim().split(/\r?\n/);
      const start = lines[0].toLowerCase().includes("nama") ? 1 : 0;
      let added = 0;
      for (let i = start; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i]);
        if (cols.length < 8) continue;
        const ing: Ingredient = {
          id: `ing-${Date.now()}-${i}`,
          nama: cols[0], kategori: cols[1], supplier: cols[2],
          satuanBeli: cols[3], jumlahBeli: parseFloat(cols[4]) || 0,
          hargaBeli: parseFloat(cols[5]) || 0,
          satuanPakai: cols[6], nilaiKonversi: parseFloat(cols[7]) || 1,
          outlet,
        };
        if (ing.nama) { await repo.saveIngredient(ing); added++; }
      }
      Alert.alert("Berhasil", `${added} bahan diimpor.`);
      load();
    } catch (e: any) {
      Alert.alert("Gagal", String(e?.message || e));
    }
  };

  const importIngredientsCSVText = async (text: string, source: string) => {
    if (!outlet) {
      Alert.alert("Outlet belum ada", "Buat outlet terlebih dahulu sebelum import bahan.");
      return;
    }
    if (!text || !text.includes(",")) {
      Alert.alert("CSV kosong", `File ${source} tidak berisi CSV bahan.\n\nFormat: Nama,Kategori,Supplier,SatuanBeli,JumlahBeli,HargaBeli,SatuanPakai,Konversi`);
      return;
    }
    try {
      const lines = text.trim().split(/\r?\n/).filter((line) => line.trim());
      const start = lines[0]?.toLowerCase().includes("nama") ? 1 : 0;
      let added = 0;
      let skipped = 0;
      for (let i = start; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i]);
        if (cols.length < 8) {
          skipped++;
          continue;
        }
        const ing: Ingredient = {
          id: `ing-${Date.now()}-${i}`,
          nama: cols[0],
          kategori: cols[1],
          supplier: cols[2],
          satuanBeli: cols[3],
          jumlahBeli: parseCSVNumber(cols[4]),
          hargaBeli: parseCSVNumber(cols[5]),
          satuanPakai: cols[6],
          nilaiKonversi: parseCSVNumber(cols[7]) || 1,
          outlet,
        };
        if (!ing.nama) {
          skipped++;
          continue;
        }
        await repo.saveIngredient(ing);
        added++;
      }
      Alert.alert("Import Selesai", `${added} bahan berhasil diimpor${skipped ? `, ${skipped} baris dilewati` : ""}.`);
      load();
    } catch (e: any) {
      Alert.alert("Gagal Import", String(e?.message || e));
    }
  };

  const importIngredientsCSVFile = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["text/csv", "text/comma-separated-values", "application/csv", "text/plain", "*/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const text = Platform.OS === 'web' ? await readBrowserFile(asset) : await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      await importIngredientsCSVText(text, asset.name || "CSV");
    } catch (e: any) {
      Alert.alert("Gagal Buka File", String(e?.message || e));
    }
  };

  const exportDatabaseBackup = async () => {
    try {
      const backup = await repo.exportDatabase();
      const stamp = backup.exportedAt.replace(/[:.]/g, "-").slice(0, 19);
      const fileName = `foru-hpp-backup-${stamp}.json`;
      if (Platform.OS === 'web') { downloadText(JSON.stringify(backup, null, 2), fileName, 'application/json'); return; }
      const uri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(uri, JSON.stringify(backup, null, 2), {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/json",
          dialogTitle: "Export Backup FORU HPP",
          UTI: "public.json",
        });
        return;
      }
      await Share.share({
        title: "Backup FORU HPP",
        message: JSON.stringify(backup),
      });
    } catch (e: any) {
      Alert.alert("Gagal Export Backup", String(e?.message || e));
    }
  };

  const importDatabaseBackup = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["application/json", "text/json", "text/plain", "*/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const text = Platform.OS === 'web' ? await readBrowserFile(asset) : await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        Alert.alert("File Tidak Valid", "File backup harus berupa JSON hasil export FORU HPP.");
        return;
      }
      Alert.alert(
        "Import Backup?",
        "Semua data di aplikasi ini akan diganti dengan isi file backup. Lanjutkan?",
        [
          { text: "Batal", style: "cancel" },
          {
            text: "Import",
            style: "destructive",
            onPress: async () => {
              try {
                const backup = await repo.importDatabase(parsed);
                Alert.alert(
                  "Import Berhasil",
                  `${backup.data.ingredients.length} bahan, ${backup.data.products.length} produk, ${backup.data.recipes.length} resep, ${backup.data.overheads.length} outlet, dan ${backup.data.events.length} event berhasil dipulihkan.`,
                );
                load();
              } catch (e: any) {
                Alert.alert("Gagal Import Backup", String(e?.message || e));
              }
            },
          },
        ],
      );
    } catch (e: any) {
      Alert.alert("Gagal Buka Backup", String(e?.message || e));
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Header title="Laporan Profitabilitas" outlet={outlet} onChangeOutlet={async (o) => { await repo.setActiveOutlet(o); setOutlet(o); setOverhead(await repo.getOverhead(o)); }} />
      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: 120 }}>
        <Section title="Aksi">
          <View style={{ flexDirection: "row", gap: SPACE.sm, flexWrap: "wrap" }}>
            <PrimaryButton testID="export-report" label="Export Laporan CSV" icon="share-outline" onPress={exportCSV} style={{ flex: 1 }} />
          </View>
          <View style={{ flexDirection: "row", gap: SPACE.sm, marginTop: SPACE.sm }}>
            <SecondaryButton testID="export-ingredients" label="Export Bahan" icon="download-outline" onPress={exportIngredientsCSV} style={{ flex: 1 }} />
            <SecondaryButton testID="import-ingredients" label="Import Bahan" icon="clipboard-outline" onPress={importIngredientsCSV} style={{ flex: 1 }} />
          </View>
          <View style={{ marginTop: SPACE.sm }}>
            <SecondaryButton testID="import-ingredients-file" label="Import CSV File Bahan" icon="document-attach-outline" onPress={importIngredientsCSVFile} />
          </View>
          <Text style={styles.hint}>Format: Nama,Kategori,Supplier,SatuanBeli,JumlahBeli,HargaBeli,SatuanPakai,Konversi.</Text>
        </Section>

        <Section title="Backup & Pindah Device">
          <View style={{ flexDirection: "row", gap: SPACE.sm }}>
            <PrimaryButton testID="export-database-backup" label="Export Semua Data" icon="archive-outline" onPress={exportDatabaseBackup} style={{ flex: 1 }} />
            <SecondaryButton testID="import-database-backup" label="Import Backup" icon="cloud-upload-outline" onPress={importDatabaseBackup} style={{ flex: 1 }} />
          </View>
          <Text style={styles.hint}>Gunakan export JSON untuk memindahkan semua outlet, bahan, produk, resep, biaya, dan bazar ke device lain.</Text>
        </Section>

        <Section title="Tabel Profitabilitas">
          {metrics.length === 0 ? (
            <Card><Text style={styles.empty}>Belum ada data untuk outlet ini.</Text></Card>
          ) : metrics.map((m) => (
            <Card key={m.product.id} style={{ marginBottom: SPACE.sm }} testID={`report-row-${m.product.id}`}>
              <View style={styles.rowTop}>
                <Text style={styles.name}>{m.product.nama}</Text>
                <StatusBadge margin={m.grossMargin} />
              </View>
              <View style={styles.metricGrid}>
                <Mini label="HPP Produk" value={formatIDR(m.finalHpp)} />
                <Mini label="Harga Jual" value={formatIDR(m.pricing.hargaJual)} accent />
                <Mini label="Food Cost" value={formatPct(m.foodCost)} />
                <Mini label="Gross Profit" value={formatIDR(m.grossProfit)} />
                <Mini label="Gross Margin" value={formatPct(m.grossMargin)} bold />
                <Mini label="Harga Ideal" value={formatIDR(m.idealPrice)} />
              </View>
            </Card>
          ))}
        </Section>

        <Section title="Reset Data">
          <SecondaryButton testID="reset-seed" label="Kosongkan Semua Data" icon="refresh-outline" onPress={() => {
            Alert.alert("Kosongkan Data?", "Semua outlet, bahan, produk, resep, overhead, dan event akan dihapus.", [
              { text: "Batal", style: "cancel" },
              { text: "Kosongkan", style: "destructive", onPress: async () => { await repo.resetSeed(); load(); } },
            ]);
          }} />
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function Mini({ label, value, bold, accent }: { label: string; value: string; bold?: boolean; accent?: boolean }) {
  return (
    <View style={miniStyles.box}>
      <Text style={miniStyles.label}>{label}</Text>
      <Text style={[miniStyles.value, bold && { fontWeight: "800" }, accent && { color: COLORS.primary }]}>{value}</Text>
    </View>
  );
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { inQuote = !inQuote; continue; }
    if (ch === "," && !inQuote) { result.push(cur); cur = ""; continue; }
    cur += ch;
  }
  result.push(cur);
  return result.map((s) => s.trim());
}

function parseCSVNumber(value: string): number {
  const normalized = value.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "");
  return parseFloat(normalized) || 0;
}

const miniStyles = StyleSheet.create({
  box: { width: "33%", paddingVertical: 6 },
  label: { fontSize: 10, color: COLORS.textMuted, fontWeight: "600" },
  value: { fontSize: 13, color: COLORS.textPrimary, fontWeight: "700", marginTop: 2 },
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  hint: { fontSize: 11, color: COLORS.textMuted, marginTop: SPACE.sm },
  empty: { color: COLORS.textMuted, textAlign: "center", paddingVertical: 20 },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: SPACE.sm },
  name: { fontSize: 15, fontWeight: "700", color: COLORS.textPrimary, flex: 1 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap" },
});
