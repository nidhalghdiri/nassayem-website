import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, ScrollView, View } from 'react-native';

import { SoonPill } from '@/components/ui/list-group';
import { Text } from '@/components/ui/text';
import { useCurrentUser } from '@/lib/auth/session';
import { FEATURES, isSectionKey, openFeature, SECTIONS, type FeatureKey } from '@/lib/features';
import { colors, shadow, tint } from '@/lib/theme';

/** One of the four dashboard areas: one large row per service (the area's name is in the header). */
export default function SectionScreen() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const { section } = useLocalSearchParams<{ section: string }>();
  if (!isSectionKey(section)) return <Redirect href="/" />;

  const { features } = SECTIONS[section];
  const visible = features.filter((key) => key !== 'tasks' || user.modules.includes('tasks'));

  return (
    <>
      <Stack.Screen options={{ title: t(`sections.${section}.title`) }} />
      <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-3 px-4 pb-10 pt-3">
        {visible.map((key) => (
          <FeatureRow key={key} feature={key} />
        ))}
      </ScrollView>
    </>
  );
}

function FeatureRow({ feature }: { feature: FeatureKey }) {
  const { t } = useTranslation();
  const { icon: Icon, color, live } = FEATURES[feature];
  const title = t(`features.${feature}.title`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={() => openFeature(feature)}
      className="min-h-[76px] flex-row items-center gap-4 rounded-2xl bg-surface px-4 py-3 active:opacity-80"
      style={shadow.card}>
      <View
        className="h-14 w-14 items-center justify-center rounded-2xl"
        style={{ backgroundColor: tint(color, 0.12) }}>
        <Icon size={28} color={color} />
      </View>
      <Text weight="bold" className="flex-1 text-lg">
        {title}
      </Text>
      {live ? (
        <ChevronRight size={22} color={colors.muted} style={{ transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] }} />
      ) : (
        <SoonPill label={t('common.soon')} />
      )}
    </Pressable>
  );
}
