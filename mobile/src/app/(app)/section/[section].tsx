import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, ScrollView, View } from 'react-native';

import { SoonPill } from '@/components/ui/list-group';
import { Text } from '@/components/ui/text';
import { useCurrentUser } from '@/lib/auth/session';
import { FEATURES, isSectionKey, openFeature, SECTIONS, type FeatureKey } from '@/lib/features';
import { colors, shadow, tint } from '@/lib/theme';

/** One of the four dashboard areas: a short intro, then one large row per service. */
export default function SectionScreen() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const { section } = useLocalSearchParams<{ section: string }>();
  if (!isSectionKey(section)) return <Redirect href="/" />;

  const { icon: Icon, color, features } = SECTIONS[section];
  const visible = features.filter((key) => key !== 'tasks' || user.modules.includes('tasks'));

  return (
    <>
      <Stack.Screen options={{ title: t(`sections.${section}.title`) }} />
      <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-3 px-4 pb-10 pt-3">
        <View
          className="mb-2 flex-row items-center gap-4 rounded-3xl p-5"
          style={{ backgroundColor: tint(color, 0.1) }}>
          <View className="h-16 w-16 items-center justify-center rounded-2xl" style={{ backgroundColor: color }}>
            <Icon size={32} color="#ffffff" />
          </View>
          <View className="flex-1 gap-1">
            <Text weight="bold" className="text-2xl" style={{ color }}>
              {t(`sections.${section}.title`)}
            </Text>
            <Text className="text-sm leading-5 text-ink/70">{t(`sections.${section}.description`)}</Text>
          </View>
        </View>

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
      className="min-h-[84px] flex-row items-center gap-4 rounded-2xl bg-surface px-4 py-3.5 active:opacity-80"
      style={shadow.card}>
      <View
        className="h-14 w-14 items-center justify-center rounded-2xl"
        style={{ backgroundColor: tint(color, 0.12) }}>
        <Icon size={28} color={color} />
      </View>
      <View className="flex-1 gap-1">
        <Text weight="bold" className="text-lg">
          {title}
        </Text>
        <Text className="text-sm leading-5 text-muted" numberOfLines={2}>
          {t(`features.${feature}.description`)}
        </Text>
      </View>
      {live ? (
        <ChevronRight size={22} color={colors.muted} style={{ transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] }} />
      ) : (
        <SoonPill label={t('common.soon')} />
      )}
    </Pressable>
  );
}
