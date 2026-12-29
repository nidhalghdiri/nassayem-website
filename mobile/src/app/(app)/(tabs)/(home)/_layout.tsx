import { Stack } from 'expo-router';

import { useLanguage } from '@/lib/i18n/use-language';
import { stackScreenOptions } from '@/lib/navigation';

// Pages opened from Home stay inside the Home tab, so the tab bar stays visible.
export const unstable_settings = { anchor: 'index' };

export default function HomeStackLayout() {
  const language = useLanguage();
  return (
    <Stack screenOptions={stackScreenOptions(language)}>
      {/* Home draws its own header (menu, greeting, notifications). */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="section/[section]" options={{ title: '' }} />
      <Stack.Screen name="soon/[feature]" options={{ title: '' }} />
      <Stack.Screen name="notifications" />
      <Stack.Screen name="units/index" options={{ title: '' }} />
      <Stack.Screen name="units/[id]" options={{ title: '' }} />
      <Stack.Screen name="customers/index" options={{ title: '' }} />
      <Stack.Screen name="customers/[id]" options={{ title: '' }} />
      <Stack.Screen name="statement/[id]" options={{ title: '' }} />
      <Stack.Screen name="front-desk/index" options={{ title: '' }} />
      <Stack.Screen name="reservations/index" options={{ title: '' }} />
      <Stack.Screen name="reservations/new" options={{ title: '' }} />
      <Stack.Screen name="reservations/[id]" options={{ title: '' }} />
      <Stack.Screen name="payments/index" options={{ title: '' }} />
      <Stack.Screen name="payments/new" options={{ title: '' }} />
      <Stack.Screen name="payments/[id]" options={{ title: '' }} />
      <Stack.Screen name="sales-target/index" options={{ title: '' }} />
      <Stack.Screen name="daily-report/index" options={{ title: '' }} />
      <Stack.Screen name="availability/index" options={{ title: '' }} />
      <Stack.Screen name="occupancy/index" options={{ title: '' }} />
    </Stack>
  );
}
