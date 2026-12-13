import { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, TextInput } from 'react-native';
import { COLORS } from '../theme';

export const DEFAULT_CATEGORIES = ['Kopi', 'Teh', 'Dairy', 'Protein', 'Sayur', 'Buah', 'Bumbu', 'Pemanis', 'Tepung', 'Minyak', 'Kemasan', 'Lainnya'];
export function categoryOptions(values: string[]) {
  return [...new Map(values.map(v => v.trim()).filter(Boolean).map(v => [v.toLowerCase(), v])).values()].sort((a, b) => a.localeCompare(b, 'id'));
}

export function CategorySelect({ value, options, onChange, allowCustom = false, placeholder = 'Pilih kategori' }: {
  value: string; options: string[]; onChange: (value: string) => void; allowCustom?: boolean; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  return <View>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Pilih kategori" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 12, flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={{ color: COLORS.textPrimary, flex: 1 }}>{value || placeholder}</Text><Text style={{ color: COLORS.primary }}>{open ? '▲' : '▼'}</Text>
    </TouchableOpacity>
    {open && <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 220, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, marginTop: 4 }}>
      {!allowCustom && <TouchableOpacity accessibilityRole="button" onPress={() => { onChange(''); setOpen(false); }} style={{ padding: 12 }}><Text>Semua kategori</Text></TouchableOpacity>}
      {options.map(option => <TouchableOpacity accessibilityRole="button" key={option} onPress={() => { onChange(option); setCustom(false); setOpen(false); }} style={{ padding: 12, backgroundColor: value.toLowerCase() === option.toLowerCase() ? COLORS.bgMuted : COLORS.bg }}><Text style={{ color: COLORS.textPrimary }}>{option}</Text></TouchableOpacity>)}
      {allowCustom && <TouchableOpacity accessibilityRole="button" onPress={() => { setCustom(true); setOpen(false); }} style={{ padding: 12 }}><Text style={{ color: COLORS.primary }}>+ Kategori baru</Text></TouchableOpacity>}
    </ScrollView>}
    {custom && <TextInput accessibilityLabel="Nama kategori baru" placeholder="Ketik kategori baru" value={value} onChangeText={onChange} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 12, marginTop: 8, color: COLORS.textPrimary }} />}
  </View>;
}
