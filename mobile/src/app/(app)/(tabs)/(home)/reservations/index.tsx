import { router, Stack } from 'expo-router';
import { CalendarDays, Phone, Plus, Search } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Linking, Pressable, RefreshControl, SectionList, TextInput, View } from 'react-native';

import { BuildingPicker } from '@/components/reception/building-picker';
import { Badge } from '@/components/ui/badge';
import { Segmented } from '@/components/ui/segmented';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { ReservationListItem, ReservationView } from '@/lib/api/reception';
import type { Language } from '@/lib/api/schemas';
import { fontFamily } from '@/lib/fonts';
import { useLanguage } from '@/lib/i18n/use-language';
import {
  daysBetween,
  formatDay,
  formatMoney,
  formatWeekday,
  RESERVATION_STATUS,
  reservationStatusLabel,
} from '@/lib/reception/labels';
import { useReservations } from '@/lib/reception/queries';
import { colors, shadow, tint } from '@/lib/theme';

type Group = { key: string; title: string; color: string; data: ReservationListItem[] };
type T = ReturnType<typeof useTranslation>['t'];

/** الحجوزات — a building's upcoming, in-house and recent reservations, live from NetSuite. */
export default function ReservationsScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const [view, setView] = useState<ReservationView>('upcoming');
  const [buildingId, setBuildingId] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const query = useReservations(view, buildingId);
  const data = query.data;
  // While switching tabs, keepPreviousData shows the old list: hide it.
  const current = data && data.view === view ? data : undefined;

  const groups = useMemo(() => {
    if (!current) return [];
    const term = search.trim().toLowerCase();
    const digits = term.replace(/\D/g, '');
    const list = term
      ? current.reservations.filter(
          (r) =>
            (r.guestName ?? '').toLowerCase().includes(term) ||
            (r.ref ?? '').toLowerCase().includes(term) ||
            (r.unitCode ?? '').toLowerCase().includes(term) ||
            (digits.length >= 3 && (r.phone ?? '').replace(/\D/g, '').includes(digits)),
        )
      : current.reservations;
    return groupReservations(list, view, current.date, language, t);
  }, [current, search, view, language, t]);

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep the last list.
    }
    setRefreshing(false);
  }

  const header = (
    <View className="gap-3 pb-1">
      {data ? <BuildingPicker buildings={data.buildings} value={data.buildingId} onChange={setBuildingId} /> : null}
      <Segmented
        value={view}
        onChange={setView}
        options={[
          { value: 'upcoming', label: t('reservations.upcoming') },
          { value: 'inhouse', label: t('reservations.inhouse') },
          { value: 'past', label: t('reservations.past') },
        ]}
      />
      <View className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
        <Search size={18} color={colors.faint} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t('reservations.search')}
          placeholderTextColor={colors.faint}
          autoCorrect={false}
          clearButtonMode="while-editing"
          className="flex-1 py-3 text-base text-ink"
          style={{ fontFamily: fontFamily(language, 'regular'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
        />
      </View>
      {current ? (
        <Text className="text-xs text-muted">
          {t(`reservations.count.${view}`, { count: current.reservations.length })}
        </Text>
      ) : null}
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t('features.reservations.title'),
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('newRes.add')}
              hitSlop={8}
              onPress={() =>
                router.push({ pathname: '/reservations/new', params: data?.buildingId ? { building: data.buildingId } : {} })
              }
              className="flex-row items-center gap-1 px-1">
              <Plus size={20} color={colors.brand} />
              <Text weight="semibold" className="text-sm text-brand">
                {t('newRes.add')}
              </Text>
            </Pressable>
          ),
        }}
      />
      <SectionList
        className="flex-1 bg-background"
        contentContainerClassName="px-4 pb-10 pt-2"
        sections={groups}
        keyExtractor={(r) => r.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        renderSectionHeader={({ section }) => <GroupHeader group={section as Group} />}
        renderItem={({ item }) => <ReservationCard reservation={item} view={view} />}
        ItemSeparatorComponent={() => <View className="h-2.5" />}
        ListEmptyComponent={
          !current && (query.isPending || query.isFetching) ? (
            <LoadingState />
          ) : query.isError && !current ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : data && data.buildings.length === 0 ? (
            <EmptyState message={t('reception.noBuildings')} />
          ) : (
            <EmptyState icon={CalendarDays} message={search ? t('reservations.noMatch') : t(`reservations.empty.${view}`)} />
          )
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />
        }
      />
    </>
  );
}

/**
 * Upcoming: by arrival day. Past: by departure day. In-house: by how soon the
 * guest leaves (overdue first) — what the desk plans the day around.
 */
function groupReservations(
  list: ReservationListItem[],
  view: ReservationView,
  today: string,
  language: Language,
  t: T,
): Group[] {
  const groups: Group[] = [];
  const add = (key: string, title: string, color: string, r: ReservationListItem) => {
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, title, color, data: [] };
      groups.push(g);
    }
    g.data.push(r);
  };
  const dayTitle = (iso: string) => {
    const diff = daysBetween(today, iso);
    if (diff === 0) return t('reservations.today');
    if (diff === 1) return t('reservations.tomorrow');
    if (diff === -1) return t('reservations.yesterday');
    return formatWeekday(iso, language);
  };

  for (const r of list) {
    if (view === 'inhouse') {
      const left = r.endDate ? daysBetween(today, r.endDate) : 99;
      if (left < 0) add('overdue', t('reservations.leaving.overdue'), '#dc2626', r);
      else if (left === 0) add('today', t('reservations.leaving.today'), '#d97706', r);
      else if (left === 1) add('tomorrow', t('reservations.leaving.tomorrow'), '#0891b2', r);
      else if (left <= 7) add('week', t('reservations.leaving.week'), '#2a7475', r);
      else add('later', t('reservations.leaving.later'), '#64748b', r);
    } else {
      const day = (view === 'upcoming' ? r.startDate : r.endDate) ?? '';
      const color = view === 'upcoming' && day === today ? '#d97706' : view === 'upcoming' ? '#2a7475' : '#64748b';
      add(day, day ? dayTitle(day) : '—', color, r);
    }
  }
  if (view === 'inhouse') {
    const order = ['overdue', 'today', 'tomorrow', 'week', 'later'];
    groups.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  }
  return groups;
}

function GroupHeader({ group }: { group: Group }) {
  return (
    <View className="flex-row items-center gap-2 pb-2.5 pt-4">
      <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: group.color }} />
      <Text weight="bold" className="text-base" style={{ color: group.color }}>
        {group.title}
      </Text>
      <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: tint(group.color, 0.12) }}>
        <Text weight="bold" className="text-xs" style={{ color: group.color }}>
          {group.data.length}
        </Text>
      </View>
    </View>
  );
}

function ReservationCard({ reservation: r, view }: { reservation: ReservationListItem; view: ReservationView }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const status = RESERVATION_STATUS[r.status];
  const nights = r.startDate && r.endDate ? daysBetween(r.startDate, r.endDate) : null;
  const unit = r.unitCode || '—';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/reservations/[id]', params: { id: r.id } })}
      className="flex-row items-center gap-3 rounded-2xl bg-surface p-3 active:opacity-80"
      style={shadow.card}>
      <View className="min-w-14 items-center justify-center rounded-xl px-2 py-2.5" style={{ backgroundColor: tint(status.color, 0.1) }}>
        <Text weight="bold" className="text-sm" style={{ color: status.color }} numberOfLines={1}>
          {unit.replace(/^[A-Z]+-/, '')}
        </Text>
      </View>
      <View className="flex-1 gap-1">
        <Text weight="semibold" className="text-base" numberOfLines={1}>
          {r.guestName ?? '—'}
        </Text>
        <Text className="text-xs text-muted" numberOfLines={1}>
          {formatDay(r.startDate, language, false)} → {formatDay(r.endDate, language, false)}
          {nights ? ` · ${t('reception.nights', { count: nights })}` : ''}
          {r.amount !== null ? ` · ${formatMoney(r.amount, language)}` : ''}
        </Text>
        <View className="flex-row items-center gap-2">
          <Text className="text-xs text-faint">{[unit, r.ref].filter(Boolean).join(' · ')}</Text>
          {view === 'past' ? <Badge label={reservationStatusLabel(r.status, language)} className={status.badge} /> : null}
        </View>
      </View>
      {r.phone && view !== 'past' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('reception.call')}
          hitSlop={4}
          onPress={() => Linking.openURL(`tel:${r.phone}`)}
          className="h-9 w-9 items-center justify-center rounded-full active:opacity-70"
          style={{ backgroundColor: tint(colors.brand, 0.12) }}>
          <Phone size={17} color={colors.brand} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}
