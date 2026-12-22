import { Stack } from 'expo-router';

import { PushHandler } from '@/components/push-handler';
import { SideMenuProvider } from '@/components/side-menu';

/** Signed-in area: everything lives inside the tabs so the tab bar is always shown. */
export default function AppLayout() {
  return (
    <SideMenuProvider>
      <PushHandler />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
    </SideMenuProvider>
  );
}
