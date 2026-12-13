import { PropsWithChildren, useEffect, useState } from 'react';
import { Alert, AlertButton, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '@/src/theme';
import { isOfflineMode } from '@/src/data/repo';

const links = [
  ['/dashboard', 'Dashboard', 'grid-outline'], ['/ingredients', 'Bahan baku', 'leaf-outline'],
  ['/products', 'Produk & harga', 'cafe-outline'], ['/recipes', 'Resep', 'restaurant-outline'],
  ['/simulator', 'Simulasi harga', 'calculator-outline'], ['/bazar', 'Bazar / Event', 'storefront-outline'],
  ['/reports', 'Laporan & backup', 'document-text-outline'], ['/overhead', 'Operasional outlet', 'business-outline'],
  ['/global-costs', 'Biaya global', 'wallet-outline'],
] as const;
type Dialog = { title: string; message?: string; buttons?: AlertButton[] };

export function WebShell({ children }: PropsWithChildren) {
  const { width } = useWindowDimensions();
  const desktop = width >= 1000;
  const pathname = usePathname();
  const router = useRouter();
  const [dialogs, setDialogs] = useState<Dialog[]>([]);
  const dialog = dialogs[0];
  useEffect(() => {
    const previous = Alert.alert;
    Alert.alert = (title, message, buttons) => setDialogs(queue => [...queue, { title, message, buttons }]);
    return () => { Alert.alert = previous; };
  }, []);
  const dismiss = async (button?: AlertButton) => {
    setDialogs(queue => queue.slice(1));
    try { await button?.onPress?.(); } catch (e) { Alert.alert('Gagal menyelesaikan aksi', e instanceof Error ? e.message : String(e)); }
  };
  return <View style={s.root}>
    {desktop && <View style={s.sidebar}>
      <View style={s.brand}><View style={s.mark}><Text style={s.markText}>F</Text></View><View><Text style={s.brandName}>FORU HPP</Text><Text style={s.caption}>Cost & pricing workspace</Text></View></View>
      <Text style={s.section}>KELOLA USAHA</Text>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 6 }}>
        {links.map(([href, label, icon]) => {
          const active = pathname === href || (href === '/products' && pathname.startsWith('/product/')) || (href === '/ingredients' && pathname.startsWith('/ingredient/')) || (href === '/recipes' && pathname.startsWith('/recipe/')) || (href === '/bazar' && pathname.startsWith('/bazar/'));
          return <Pressable key={href} accessibilityRole="link" accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={() => router.push(href)} style={[s.link, active && s.active]}>
            <Ionicons name={icon} size={20} color={active ? COLORS.primary : COLORS.textSecondary} /><Text style={[s.label, active && s.activeLabel]}>{label}</Text>
          </Pressable>;
        })}
      </ScrollView>
      <View style={s.note}><Text style={s.noteTitle}>{isOfflineMode ? 'Data di browser ini' : 'Mode backend'}</Text><Text style={s.caption}>Gunakan Laporan & backup untuk memindahkan data dari APK atau menyimpan cadangan.</Text></View>
    </View>}
    <View style={s.main}>{desktop && <View style={s.top}><Text style={s.topLabel}>FORU Coffee & Eatery</Text><Text style={s.caption}>HPP · Harga · Profitabilitas</Text></View>}<View style={s.content}>{children}</View></View>
    <Modal visible={!!dialog} transparent animationType="fade" onRequestClose={() => { const cancel = dialog?.buttons?.find(b => b.style === 'cancel'); if (cancel || !dialog?.buttons?.length) void dismiss(cancel); }}>
      <View style={s.backdrop}><View style={s.dialog} accessibilityViewIsModal>
        <Text accessibilityRole="header" style={s.dialogTitle}>{dialog?.title}</Text><Text style={s.message}>{dialog?.message}</Text>
        <View style={s.actions}>{(dialog?.buttons?.length ? dialog.buttons : [{ text: 'OK' }]).map((button, i) => <Pressable key={i} accessibilityRole="button" onPress={() => void dismiss(button)} style={[s.button, button.style === 'cancel' && s.cancel, button.style === 'destructive' && s.destructive]}><Text style={{ color: button.style === 'cancel' ? COLORS.textPrimary : '#fff', fontWeight: '700' }}>{button.text}</Text></Pressable>)}</View>
      </View></View>
    </Modal>
  </View>;
}
const s = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: '#F6F4F1' }, sidebar: { width: 248, padding: 20, borderRightWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  brand: { flexDirection: 'row', gap: 12, alignItems: 'center', marginVertical: 16, marginBottom: 40 }, mark: { backgroundColor: COLORS.primary, width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  markText: { color: '#fff', fontSize: 25, fontWeight: '800' }, brandName: { color: COLORS.textPrimary, fontWeight: '800', fontSize: 20 }, caption: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 19 }, section: { color: COLORS.textMuted, fontSize: 10, letterSpacing: 1.5, marginBottom: 16 },
  link: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 13, borderRadius: 10 }, active: { backgroundColor: '#F7EAEA' }, label: { fontSize: 13, color: COLORS.textSecondary, fontWeight: '500' }, activeLabel: { color: COLORS.primary, fontWeight: '700' },
  note: { borderTopWidth: 1, borderColor: COLORS.border, paddingTop: 16 }, noteTitle: { fontWeight: '700', fontSize: 12, color: COLORS.textPrimary, marginBottom: 4 }, main: { flex: 1, minWidth: 0 },
  top: { paddingHorizontal: 28, height: 60, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' }, topLabel: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '600' }, content: { flex: 1, width: '100%', maxWidth: 1440, alignSelf: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(26,18,11,0.4)', alignItems: 'center', justifyContent: 'center', padding: 20 }, dialog: { width: '100%', maxWidth: 480, padding: 28, borderRadius: 18, backgroundColor: '#fff' }, dialogTitle: { fontWeight: '800', fontSize: 20, color: COLORS.textPrimary }, message: { color: COLORS.textSecondary, marginTop: 14, lineHeight: 22 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10, marginTop: 28 }, button: { backgroundColor: COLORS.primary, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 9 }, cancel: { backgroundColor: COLORS.bgMuted }, destructive: { backgroundColor: '#B91C1C' },
});
