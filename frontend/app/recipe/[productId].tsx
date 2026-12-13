import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, FlatList, TextInput, KeyboardAvoidingView, Platform, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { PrimaryButton, Row, Section, Card } from "@/src/components/ui";
import { COLORS, RADIUS, SPACE } from "@/src/theme";
import { repo } from "@/src/data/repo";
import { Ingredient, isAvailableAt, Outlet, Overhead, Product, Recipe, RecipeItem } from "@/src/data/types";
import { computeProductMetrics, costPerUnit, overheadPerProduct, recipeHPP } from "@/src/data/compute";
import { formatIDR, formatPct, parseNumber } from "@/src/data/format";

export default function RecipeBuilder() {
  const { productId } = useLocalSearchParams<{ productId: string }>();
  const router = useRouter();

  const [outlet, setOutlet] = useState<Outlet>("");
  const [product, setProduct] = useState<Product | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [items, setItems] = useState<RecipeItem[]>([]);
  const [overhead, setOverhead] = useState<Overhead | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [ingredientSearch, setIngredientSearch] = useState("");

  useEffect(() => {
    (async () => {
      const o = await repo.getActiveOutlet();
      setOutlet(o);
      const [prods, ings, recs] = await Promise.all([repo.listProducts(), repo.listIngredients(), repo.listRecipes()]);
      const p = prods.find((x) => x.id === productId) || null;
      setProduct(p);
      setProducts(prods);
      setIngredients(ings);
      setRecipes(recs);
      const rec = recs.find((r) => r.productId === productId);
      setItems(rec?.items || []);
      setOverhead(await repo.getOverhead(o));
    })();
  }, [productId]);

  const ingredientMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const recipe: Recipe = { productId: productId as string, items };
  const metrics = product ? computeProductMetrics(product, outlet, recipe, ingredients, overhead, 0, products, recipes) : null;
  const hppBahanLive = recipeHPP(recipe, ingredients, { products, recipes, currentProductId: productId as string });
  const ohLive = overheadPerProduct(overhead);

  // Show all ingredients (recipe is shared across outlets)
  type PickerItem =
    | { type: "ingredient"; id: string; name: string; meta: string; cost: number; unit: string; ingredient: Ingredient }
    | { type: "product"; id: string; name: string; meta: string; cost: number; unit: string; product: Product };
  const availablePickerItems = useMemo<PickerItem[]>(() => {
    const query = ingredientSearch.trim().toLowerCase();
    const alreadyUsed = (type: "ingredient" | "product", id: string) =>
      items.some((it) => (it.type || "ingredient") === type && it.ingredientId === id);
    const matches = (values: string[]) => !query || values.some((value) => value.toLowerCase().includes(query));
    const ingredientItems: PickerItem[] = ingredients
      .filter((ing) => !alreadyUsed("ingredient", ing.id))
      .filter((ing) => matches([ing.nama, ing.kategori, ing.supplier]))
      .map((ing) => ({
        type: "ingredient",
        id: ing.id,
        name: ing.nama,
        meta: `${formatIDR(costPerUnit(ing))} / ${ing.satuanPakai}`,
        cost: costPerUnit(ing),
        unit: ing.satuanPakai,
        ingredient: ing,
      }));
    const productItems: PickerItem[] = products
      .filter((p) => p.id !== productId)
      .filter((p) => !alreadyUsed("product", p.id))
      .filter((p) => matches([p.nama, p.kategori, "produk"]))
      .map((p) => {
        const productCost = recipeHPP(recipes.find((r) => r.productId === p.id), ingredients, { products, recipes, currentProductId: p.id });
        return {
          type: "product",
          id: p.id,
          name: p.nama,
          meta: `Produk - ${formatIDR(productCost)} / porsi`,
          cost: productCost,
          unit: "porsi",
          product: p,
        };
      });
    return [...ingredientItems, ...productItems];
  }, [ingredientSearch, ingredients, items, productId, products, recipes]);

  const openIngredientPicker = () => {
    setIngredientSearch("");
    setPickerOpen(true);
  };
  const addIngredient = (ing: Ingredient) => {
    if (items.find((x) => x.ingredientId === ing.id)) return;
    setItems([...items, { ingredientId: ing.id, qty: 1 }]);
    setPickerOpen(false);
    setIngredientSearch("");
  };
  const addProductAsIngredient = (p: Product) => {
    if (p.id === productId || items.find((x) => x.type === "product" && x.ingredientId === p.id)) return;
    setItems([...items, { ingredientId: p.id, qty: 1, type: "product" }]);
    setPickerOpen(false);
    setIngredientSearch("");
  };
  const updateQty = (ingredientId: string, itemType: "ingredient" | "product", q: string) => {
    setItems(items.map((it) => it.ingredientId === ingredientId && (it.type || "ingredient") === itemType ? { ...it, qty: Math.max(0, parseNumber(q)) } : it));
  };
  const removeItem = (ingredientId: string, itemType: "ingredient" | "product") => {
    setItems(items.filter((it) => it.ingredientId !== ingredientId || (it.type || "ingredient") !== itemType));
  };
  const save = async () => {
    if (items.some((item) => item.qty <= 0)) {
      Alert.alert("Qty belum valid", "Jumlah resep setiap bahan harus lebih besar dari nol.");
      return;
    }
    await repo.saveRecipe({ productId: productId as string, items });
    router.back();
  };

  if (!product) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.title}>Resep</Text>
          <View style={{ width: 40 }} />
        </View>
        <Text style={{ padding: SPACE.lg, color: COLORS.textMuted }}>Produk tidak ditemukan.</Text>
      </SafeAreaView>
    );
  }

  const available = isAvailableAt(product, outlet);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>{product.nama}</Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          {metrics && (
            <Section title={`Biaya Langsung Produk (${outlet})`}>
              <Card>
                <Row label="Total bahan" value={formatIDR(hppBahanLive)} />
                <Row label="Total sub-resep" value={formatIDR(0)} />
                <Row label="Kemasan" value={formatIDR(0)} />
                <Row label="Biaya langsung lain" value={formatIDR(0)} />
                <View style={styles.divider} />
                <Row label="Total HPP produk" value={formatIDR(metrics.recipeCost)} bold accent />
                {available ? (
                  <>
                    <Row label="Harga Jual" value={formatIDR(metrics.pricing.hargaJual)} />
                    <Row label="Food Cost" value={formatPct(metrics.foodCost)} />
                    <Row label="Gross Profit per porsi" value={formatIDR(metrics.grossProfit)} />
                    <Row label="Gross Margin" value={formatPct(metrics.grossMargin)} bold />
                  </>
                ) : (
                  <Text style={styles.notAvail}>Belum tersedia di outlet ini. Atur harga di halaman produk.</Text>
                )}
              </Card>
            </Section>
          )}

          {metrics && available && (
            <Section title="Profit Produk & Catatan Overhead">
              <Card>
                <Row label="Estimasi overhead per porsi" value={formatIDR(ohLive)} />
                <Row label="Final profit per porsi" value={formatIDR(metrics.netProfit)} accent bold />
                <Row label="Final margin" value={formatPct(metrics.netMargin)} />
                <Text style={styles.simNote}>Final profit dan margin hanya memakai HPP. Overhead dan beban global tidak dikurangkan.</Text>
              </Card>
            </Section>
          )}

          <Section title={`Bahan (${items.length})`} action={
            <TouchableOpacity testID="add-recipe-item" onPress={openIngredientPicker} style={styles.addBtn}>
              <Ionicons name="add" size={16} color="#FFF" />
              <Text style={styles.addBtnText}>Tambah</Text>
            </TouchableOpacity>
          }>
            {items.length === 0 ? (
              <Card><Text style={{ color: COLORS.textMuted, textAlign: "center", paddingVertical: 12 }}>Belum ada bahan dalam resep.</Text></Card>
            ) : items.map((it) => {
              const itemType = it.type || "ingredient";
              const ing = itemType === "ingredient" ? ingredientMap.get(it.ingredientId) : undefined;
              const sourceProduct = itemType === "product" ? productMap.get(it.ingredientId) : undefined;
              if (!ing && !sourceProduct) return null;
              const unit = ing?.satuanPakai || "porsi";
              const unitCost = ing
                ? costPerUnit(ing)
                : recipeHPP(recipes.find((r) => r.productId === sourceProduct?.id), ingredients, { products, recipes, currentProductId: sourceProduct?.id });
              const lineCost = unitCost * it.qty;
              const rowId = ing?.id || sourceProduct?.id || it.ingredientId;
              return (
                <View key={`${itemType}-${it.ingredientId}`} style={styles.itemCard} testID={`recipe-line-${rowId}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{ing?.nama || sourceProduct?.nama}</Text>
                    <Text style={styles.itemMeta}>{itemType === "product" ? "Produk - " : ""}{formatIDR(unitCost)} / {unit}</Text>
                  </View>
                  <View style={styles.qtyWrap}>
                    <TextInput
                      testID={`recipe-qty-${rowId}`}
                      keyboardType="numeric"
                      value={String(it.qty)}
                      onChangeText={(v) => updateQty(it.ingredientId, itemType, v)}
                      style={styles.qtyInput}
                    />
                    <Text style={styles.qtyUnit}>{unit}</Text>
                  </View>
                  <View style={{ alignItems: "flex-end", marginLeft: 8 }}>
                    <Text style={styles.itemCost}>{formatIDR(lineCost)}</Text>
                    <TouchableOpacity testID={`recipe-remove-${rowId}`} onPress={() => removeItem(it.ingredientId, itemType)}>
                      <Ionicons name="close-circle" size={18} color={COLORS.danger} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </Section>

          <PrimaryButton testID="recipe-save" label="Simpan Resep" onPress={save} />
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.backdrop}>
          <TouchableOpacity activeOpacity={1} style={StyleSheet.absoluteFillObject} onPress={() => setPickerOpen(false)} />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Pilih Bahan</Text>
            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color={COLORS.textMuted} />
              <TextInput
                testID="search-recipe-ingredient"
                placeholder="Cari bahan atau produk..."
                placeholderTextColor={COLORS.textMuted}
                value={ingredientSearch}
                onChangeText={setIngredientSearch}
                style={styles.searchInput}
              />
              {!!ingredientSearch && (
                <TouchableOpacity testID="clear-recipe-ingredient-search" onPress={() => setIngredientSearch("")}>
                  <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              )}
            </View>
            <FlatList
              data={availablePickerItems}
              keyExtractor={(i) => `${i.type}-${i.id}`}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={{ color: COLORS.textMuted, textAlign: "center", paddingVertical: 20 }}>{ingredientSearch ? "Bahan atau produk tidak ditemukan." : "Semua bahan/produk sudah ditambahkan, atau belum ada data tersedia."}</Text>}
              renderItem={({ item }) => (
                <TouchableOpacity testID={item.type === "ingredient" ? `pick-ing-${item.id}` : `pick-product-as-ing-${item.id}`} onPress={() => item.type === "ingredient" ? addIngredient(item.ingredient) : addProductAsIngredient(item.product)} style={styles.sheetItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetItemText}>{item.name}</Text>
                    <Text style={styles.sheetItemMeta}>{item.meta}</Text>
                  </View>
                  <Ionicons name="add-circle" size={22} color={COLORS.primary} />
                </TouchableOpacity>
              )}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "700", color: COLORS.textPrimary, flex: 1, textAlign: "center" },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 6 },
  notAvail: { fontSize: 12, color: COLORS.textMuted, fontStyle: "italic", marginTop: 6 },
  simNote: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16, marginTop: SPACE.sm },
  addBtn: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.primary, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  addBtnText: { color: "#FFF", fontSize: 12, fontWeight: "700", marginLeft: 4 },
  itemCard: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.card, padding: SPACE.md, marginBottom: SPACE.sm },
  itemName: { fontSize: 14, fontWeight: "700", color: COLORS.textPrimary },
  itemMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  qtyWrap: { alignItems: "center", marginHorizontal: 6 },
  qtyInput: { width: 64, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingVertical: 6, textAlign: "center", color: COLORS.textPrimary, fontWeight: "700" },
  qtyUnit: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  itemCost: { fontSize: 13, fontWeight: "700", color: COLORS.primary, marginBottom: 4 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: { backgroundColor: COLORS.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: SPACE.lg, maxHeight: "70%" },
  sheetTitle: { fontSize: 16, fontWeight: "700", color: COLORS.textPrimary, marginBottom: SPACE.md },
  searchBox: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 12, marginBottom: SPACE.sm, backgroundColor: COLORS.bgMuted },
  searchInput: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, color: COLORS.textPrimary, fontSize: 14 },
  sheetItem: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  sheetItemText: { fontSize: 14, color: COLORS.textPrimary, fontWeight: "600" },
  sheetItemMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
});
