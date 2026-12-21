import { router, Stack } from 'expo-router';
import { Building2, Search } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, I18nManager, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';

import { buildingLabel } from '@shared/buildingLabel';

import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { Unit, UnitStatus } from '@/lib/api/reception';
import { fontFamily } from '@/lib/fonts';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatDay, UNIT_STATUS, unitStatusLabel } from '@/lib/reception/labels';
import { useUnits } from '@/lib/reception/queries';
import { colors, shadow, tint } from '@/lib/theme';

const FILTERS: UnitStatus[] = ['VACANT', 'OCCUPIED', 'CLEANING'];

/** وحدات المبنى — every unit of one building, live from NetSuite. */
export default function UnitsScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const [buildingId, setBuildingId] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<UnitStatus | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const query = useUnits(buildingId);
  const data = query.data;
  const units = useMemo(() => data?.units ?? [], [data]);

  const counts = useMemo(() => {
    const c: Record<UnitStatus, number> = { VACANT: 0, OCCUPIED: 0, CLEANING: 0, UNKNOWN: 0 };
    units.forEach((u) => c[u.status]++);
    return c;
  }, [units]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return units.filter(
      (u) =>
        (!status || u.status === status) &&
        (!term || u.code.toLowerCase().includes(term) || (u.current?.guestName ?? '').toLowerCase().includes(term)),
    );
  }, [units, status, search]);

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // The list keeps its last data; the error state shows on the next load.
    }
    setRefreshing(false);
  }

  const header = data ? (
    <View className="gap-3 pb-2">
      {data.buildings.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
          {data.buildings.map((b) => (
            <Chip
              key={b.id}
              label={buildingLabel(b, language === 'en')}
              selected={b.id === data.buildingId}
              onPress={() => {
                setBuildingId(b.id);
                setStatus(undefined);
              }}
            />
          ))}
        </ScrollView>
      ) : data.buildings[0] ? (
        <View className="flex-row items-center gap-2">
          <Building2 size={18} color={colors.brand} />
          <Text weight="semibold" className="text-base">
            {buildingLabel(data.buildings[0], language === 'en')}
          </Text>
        </View>
      ) : null}

      <View className="flex-row gap-2">
        <StatTile label={t('reception.all')} value={units.length} color={colors.brand} selected={!status} onPress={() => setStatus(undefined)} />
        {FILTERS.map((s) => (
          <StatTile
            key={s}
            label={unitStatusLabel(s, language)}
            value={counts[s]}
            color={UNIT_STATUS[s].color}
            selected={status === s}
            onPress={() => setStatus(status === s ? undefined : s)}
          />
        ))}
      </View>

      <View className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
        <Search size={18} color={colors.faint} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t('reception.searchUnits')}
          placeholderTextColor={colors.faint}
          autoCorrect={false}
          clearButtonMode="while-editing"
          className="flex-1 py-3 text-base text-ink"
          style={{ fontFamily: fontFamily(language, 'regular'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
        />
      </View>
      <Text className="text-xs text-faint">{t('reception.updated')}</Text>
    </View>
  ) : undefined;

  return (
    <>
      <Stack.Screen options={{ title: t('features.units.title') }} />
      <FlatList
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        data={data ? visible : []}
        keyExtractor={(u) => u.id}
        renderItem={({ item }) => <UnitRow unit={item} />}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          query.isPending ? (
            <LoadingState />
          ) : query.isError && !data ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : data && data.buildings.length === 0 ? (
            <EmptyState icon={Building2} message={t('reception.noBuildings')} />
          ) : (
            <EmptyState icon={Building2} message={t('reception.noUnits')} />
          )
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />
        }
      />
    </>
  );
}

function UnitRow({ unit }: { unit: Unit }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const status = UNIT_STATUS[unit.status];
  const guest = unit.current;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/units/[id]', params: { id: unit.id } })}
      className="flex-row items-center gap-3 rounded-2xl bg-surface p-3.5 active:opacity-80"
      style={shadow.card}>
      <View
        className="h-14 w-16 items-center justify-center rounded-xl"
        style={{ backgroundColor: tint(status.color, 0.12) }}>
        <Text weight="bold" className="text-sm" style={{ color: status.color }} numberOfLines={1}>
          {unit.code.replace(/^[A-Z]+-/, '')}
        </Text>
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <Text weight="semibold" className="text-base">
            {unit.code}
            {unit.type ? <Text className="text-sm text-muted">{`  ·  ${unit.type}`}</Text> : null}
          </Text>
          <Badge label={unitStatusLabel(unit.status, language)} className={status.badge} />
        </View>
        {guest ? (
          <Text className="text-sm text-muted" numberOfLines={1}>
            {guest.guestName ?? '—'} ·{' '}
            {guest.status === 'PENDING'
              ? t('reception.arriving', { date: formatDay(guest.startDate, language, false) })
              : t('reception.until', { date: formatDay(guest.endDate, language, false) })}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function StatTile({
  label,
  value,
  color,
  selected,
  onPress,
}: {
  label: string;
  value: number;
  color: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className="flex-1 items-center gap-0.5 rounded-2xl border px-1 py-2.5"
      style={{ borderColor: selected ? color : colors.border, backgroundColor: selected ? tint(color, 0.1) : colors.surface }}>
      <Text weight="bold" className="text-xl" style={{ color }}>
        {value}
      </Text>
      <Text className="text-xs text-muted" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-9 justify-center rounded-full border px-4 ${selected ? 'border-brand bg-brand' : 'border-border bg-surface active:bg-brand-50'}`}>
      <Text weight="medium" className={`text-sm ${selected ? 'text-white' : 'text-ink'}`}>
        {label}
      </Text>
    </Pressable>
  );
}
