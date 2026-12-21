import { Stack } from 'expo-router';

import { PushHandler } from '@/components/push-handler';
import { SideMenuProvider } from '@/components/side-menu';
import { useLanguage } from '@/lib/i18n/use-language';
import { stackScreenOptions } from '@/lib/navigation';

/** Signed-in area: the tabs, plus full pages that open above them. */
export default function AppLayout() {
  const language = useLanguage();
  return (
    <SideMenuProvider>
      <PushHandler />
      <Stack screenOptions={stackScreenOptions(language)}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="section/[section]" options={{ title: '' }} />
        <Stack.Screen name="soon/[feature]" options={{ title: '' }} />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="units/index" options={{ title: '' }} />
        <Stack.Screen name="units/[id]" options={{ title: '' }} />
        <Stack.Screen name="customers/index" options={{ title: '' }} />
        <Stack.Screen name="customers/[id]" options={{ title: '' }} />
        <Stack.Screen name="front-desk/index" options={{ title: '' }} />
        <Stack.Screen name="reservations/index" options={{ title: '' }} />
        <Stack.Screen name="reservations/[id]" options={{ title: '' }} />
        <Stack.Screen name="payments/index" options={{ title: '' }} />
        <Stack.Screen name="payments/[id]" options={{ title: '' }} />
      </Stack>
    </SideMenuProvider>
  );
}
