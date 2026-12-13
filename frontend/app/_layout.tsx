import { Stack } from "expo-router";
import { KeyboardAvoidingView, Platform } from 'react-native';
import { WebShell } from '@/src/components/WebShell';

export default function RootLayout() {
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'android' ? 'height' : undefined}>
      <WebShell><Stack screenOptions={{ headerShown: false }} /></WebShell>
    </KeyboardAvoidingView>
  );
}
