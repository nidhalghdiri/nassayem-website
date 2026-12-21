import { Bell, Menu, TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canSeeAllTasks } from '@shared/tasks/permissions';

import { useSideMenu } from '@/components/side-menu';
import { Avatar } from '@/components/ui/avatar';
import { IconButton } from '@/components/ui/icon-button';
import { Text } from '@/components/ui/text';
import { useCurrentUser, useSession } from '@/lib/auth/session';
import { openFeature, openSection, SECTIONS, type SectionKey } from '@/lib/features';
import { formatLongDate, omanHour } from '@/lib/format';
import { useLanguage } from '@/lib/i18n/use-language';
import { useUnreadCount } from '@/lib/notifications/queries';
import { useTodayMovements } from '@/lib/reservations/queries';
import { useTaskSummary } from '@/lib/tasks/queries';
import { colors, shadow, tint } from '@/lib/theme';

/**
 * Kept deliberately simple for the front desk: a greeting, then four big
 * cards that are all visible without scrolling. Each card opens its area.
 */
export default function HomeScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const user = useCurrentUser();
  const { refreshUser } = useSession();
  const menu = useSideMenu();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const unread = useUnreadCount();

  const hasTasks = user.modules.includes('tasks');
  const oversees = canSeeAllTasks(user.role) || user.role === 'RECEPTIONIST';
  const summary = useTaskSummary(oversees ? 'all' : 'mine', hasTasks);
  // Today's arrivals/departures: the front desk's first question each morning.
  const movements = useTodayMovements(user.role === 'RECEPTIONIST' || canSeeAllTasks(user.role));

  const hour = omanHour();
  const greeting = hour < 12 ? t('home.morning') : hour < 17 ? t('home.afternoon') : t('home.evening');
  const firstName = (user.name ?? '').trim().split(/\s+/)[0] || user.email;

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([refreshUser(), hasTasks ? summary.refetch() : null, movements.refetch()]);
    setRefreshing(false);
  }

  // Small live facts shown on the cards that have them.
  const facts: Partial<Record<SectionKey, { label: string; warn?: string }>> = {};
  if (movements.data) {
    facts.reception = {
      label: t('home.cardMovements', {
        arrivals: movements.data.checkIns.total,
        departures: movements.data.checkOuts.total,
      }),
    };
  }
  if (hasTasks && summary.data) {
    facts.operations = {
      label: t('home.cardOpen', { count: summary.data.open }),
      warn: summary.data.overdue > 0 ? t('home.cardOverdue', { count: summary.data.overdue }) : undefined,
    };
  }

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingBottom: 32 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor="#ffffff"
          colors={[colors.brand]}
          progressViewOffset={insets.top}
        />
      }>
      {/* Brand header */}
      <View className="overflow-hidden rounded-b-[32px] bg-brand px-5 pb-16" style={{ paddingTop: insets.top + 8 }}>
        <View className="absolute -end-20 -top-16 h-64 w-64 rounded-full bg-white/10" />
        <View className="absolute -start-10 bottom-0 h-32 w-32 rounded-full bg-white/5" />

        <View className="flex-row items-center justify-between">
          <IconButton icon={Menu} label={t('menu.open')} variant="light" onPress={menu.open} />
          <IconButton
            icon={Bell}
            label={t('menu.notifications')}
            variant="light"
            dot={unread > 0}
            onPress={() => openFeature('notifications')}
          />
        </View>

        <View className="mt-5 flex-row items-center gap-4">
          <Avatar name={user.name} fallback={user.email} size={52} onBrand />
          <View className="flex-1 gap-0.5">
            <Text className="text-sm text-white/80">{greeting} 👋</Text>
            <Text weight="bold" className="text-2xl text-white" numberOfLines={1}>
              {firstName}
            </Text>
            <Text className="text-xs text-white/75">{formatLongDate(new Date(), language)}</Text>
          </View>
        </View>
      </View>

      <View className="-mt-10 gap-3 px-4">
        <View className="flex-row gap-3">
          <SectionCard section="reception" fact={facts.reception} />
          <SectionCard section="finance" />
        </View>
        <View className="flex-row gap-3">
          <SectionCard section="operations" fact={facts.operations} />
          <SectionCard section="hr" />
        </View>
      </View>
    </ScrollView>
  );
}

function SectionCard({ section, fact }: { section: SectionKey; fact?: { label: string; warn?: string } }) {
  const { t } = useTranslation();
  const { icon: Icon, color, features } = SECTIONS[section];
  const title = t(`sections.${section}.title`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('sections.open', { title })}
      onPress={() => openSection(section)}
      className="min-h-[188px] flex-1 overflow-hidden rounded-3xl bg-surface p-4 active:opacity-85"
      style={shadow.raised}>
      {/* Colour wash in the corner so each area is recognisable at a glance. */}
      <View className="absolute -end-8 -top-8 h-28 w-28 rounded-full" style={{ backgroundColor: tint(color, 0.08) }} />

      <View className="h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: color }}>
        <Icon size={28} color="#ffffff" />
      </View>

      <Text weight="bold" className="mt-4 text-xl" numberOfLines={1}>
        {title}
      </Text>
      <Text className="mt-1 text-xs leading-5 text-muted" numberOfLines={2}>
        {features.map((key) => t(`features.${key}.title`)).join(' · ')}
      </Text>

      {fact ? (
        <View className="mt-auto gap-1.5 pt-3">
          <View className="self-start rounded-full px-2.5 py-1" style={{ backgroundColor: tint(color, 0.12) }}>
            <Text weight="semibold" className="text-xs" style={{ color }}>
              {fact.label}
            </Text>
          </View>
          {fact.warn ? (
            <View className="flex-row items-center gap-1 self-start rounded-full bg-red-50 px-2.5 py-1">
              <TriangleAlert size={12} color={colors.danger} />
              <Text weight="semibold" className="text-xs text-red-700">
                {fact.warn}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}
