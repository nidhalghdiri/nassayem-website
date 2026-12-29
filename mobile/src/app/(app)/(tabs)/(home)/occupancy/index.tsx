import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { buildingLabel } from '@shared/buildingLabel';

import { Chip } from '@/components/reception/building-picker';
import { Screen } from '@/components/ui/screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { Occupancy, OccupancyStatus, StatusCounts } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatWeekday } from '@/lib/reception/labels';
import { useOccupancy } from '@/lib/reception/queries';
import { shadow, tint } from '@/lib/theme';

/** Same colours as the NetSuite dashboard. */
const COLOR: Record<OccupancyStatus, string> = {
  VACANT: '#28a745',
  OCCUPIED: '#dc3545',
  CLEANING: '#ffc107',
  MAINTENANCE: '#6c757d',
};
const ORDER: OccupancyStatus[] = ['OCCUPIED', 'VACANT', 'CLEANING', 'MAINTENANCE'];

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** تقرير نسبة الإشغال وحالة الشقق — live unit statuses from NetSuite. */
export default function OccupancyScreen() {
  const { t } = useTranslation();
  // undefined = server default (all when several buildings), null = all.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const query = useOccupancy(picked);
  const data = query.data;

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep the last data.
    }
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen options={{ title: t('features.occupancy.title') }} />
      {!data && query.isPending ? (
        <LoadingState />
      ) : !data && query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : data ? (
        <Screen refreshing={refreshing} onRefresh={refresh}>
          {data.buildings.length > 1 ? <Tabs data={data} onChange={setPicked} /> : null}
          {!data.counts || data.counts.total === 0 ? (
            <EmptyState message={t('reception.noBuildings')} />
          ) : (
            <View className="gap-4" style={{ opacity: query.isFetching && !refreshing ? 0.5 : 1 }}>
              <RateCard data={data} counts={data.counts} />
              {data.buildingId === null ? (
                <ByBuilding data={data} onPick={setPicked} />
              ) : (
                <StatusCard data={data} counts={data.counts} />
              )}
            </View>
          )}
        </Screen>
      ) : null}
    </>
  );
}

function Tabs({ data, onChange }: { data: Occupancy; onChange: (id: string | null) => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
      <Chip label={t('target.allBuildings')} selected={data.buildingId === null} onPress={() => onChange(null)} />
      {data.buildings.map((b) => (
        <Chip
          key={b.id}
          label={buildingLabel(b, language === 'en')}
          selected={data.buildingId === b.id}
          onPress={() => onChange(b.id)}
        />
      ))}
    </ScrollView>
  );
}

/** تقرير نسبة الإشغال: the doughnut of statuses with the total in the middle. */
function RateCard({ data, counts }: { data: Occupancy; counts: StatusCounts }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const rate = pct(counts.OCCUPIED, counts.total);

  return (
    <View className="gap-4 rounded-3xl bg-surface p-5" style={shadow.raised}>
      <View className="gap-0.5">
        <Text weight="bold" className="text-lg">
          {t('occupancy.rateTitle')}
        </Text>
        <Text className="text-xs text-muted">{formatWeekday(data.date, language)}</Text>
      </View>
      <View className="flex-row items-center gap-5">
        <Donut counts={counts} label={t('occupancy.units')} />
        <View className="flex-1 gap-2.5">
          <View className="gap-0.5">
            <Text className="text-xs text-muted">{t('occupancy.rate')}</Text>
            <Text weight="bold" className="text-3xl" style={{ color: COLOR.OCCUPIED }}>
              {rate}%
            </Text>
          </View>
          {ORDER.filter((s) => counts[s] > 0).map((s) => (
            <View key={s} className="flex-row items-center gap-2">
              <View className="h-3 w-3 rounded-full" style={{ backgroundColor: COLOR[s] }} />
              <Text className="flex-1 text-sm">{t(`occupancy.status.${s}`)}</Text>
              <Text weight="bold" className="text-sm">
                {counts[s]}
              </Text>
              <Text className="w-10 text-end text-xs text-muted">{pct(counts[s], counts.total)}%</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function Donut({ counts, label }: { counts: StatusCounts; label: string }) {
  const size = 132;
  const stroke = 22;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  // Each status's arc and where it starts, worked out before drawing.
  const arcs = ORDER.filter((s) => counts[s] > 0).reduce<{ status: OccupancyStatus; dash: number; start: number }[]>(
    (list, s) => {
      const start = list.length ? list[list.length - 1].start + list[list.length - 1].dash : 0;
      return [...list, { status: s, dash: (counts[s] / Math.max(1, counts.total)) * c, start }];
    },
    [],
  );
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke="#eef1f1" strokeWidth={stroke} fill="none" />
          {arcs.map((a) => (
            <Circle
              key={a.status}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={COLOR[a.status]}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={`${a.dash} ${c - a.dash}`}
              strokeDashoffset={-a.start}
            />
          ))}
        </G>
      </Svg>
      <View className="absolute inset-0 items-center justify-center">
        <Text weight="bold" className="text-2xl">
          {counts.total}
        </Text>
        <Text className="text-xs text-muted">{label}</Text>
      </View>
    </View>
  );
}

/** All buildings: each one's occupancy, highest first. Tap to open it. */
function ByBuilding({ data, onPick }: { data: Occupancy; onPick: (id: string) => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <View className="gap-3">
      <Text weight="bold" className="pt-1 text-base">
        {t('target.byBuilding')}
      </Text>
      {data.byBuilding.map(({ building, counts }) => (
        <Pressable
          key={building.id}
          accessibilityRole="button"
          onPress={() => onPick(building.id)}
          className="gap-2 rounded-2xl bg-surface p-4 active:opacity-80"
          style={shadow.card}>
          <View className="flex-row items-center gap-3">
            <Text weight="semibold" className="flex-1 text-base" numberOfLines={1}>
              {buildingLabel(building, language === 'en')}
            </Text>
            <Text weight="bold" className="text-base" style={{ color: COLOR.OCCUPIED }}>
              {pct(counts.OCCUPIED, counts.total)}%
            </Text>
          </View>
          <StackedBar counts={counts} />
          <Text className="text-xs text-muted">
            {ORDER.filter((s) => counts[s] > 0)
              .map((s) => `${t(`occupancy.status.${s}`)} ${counts[s]}`)
              .join(' · ')}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function StackedBar({ counts }: { counts: StatusCounts }) {
  return (
    <View className="h-2.5 flex-row overflow-hidden rounded-full bg-border">
      {ORDER.map((s) =>
        counts[s] > 0 ? <View key={s} style={{ flex: counts[s], backgroundColor: COLOR[s] }} /> : null,
      )}
    </View>
  );
}

/** تقرير حالة الشقق: every unit as a coloured square, floor by floor. */
function StatusCard({ data, counts }: { data: Occupancy; counts: StatusCounts }) {
  const { t } = useTranslation();
  const stats = [
    { label: t('occupancy.total'), value: counts.total, color: '#1b2626' },
    { label: t('occupancy.status.OCCUPIED'), value: counts.OCCUPIED, color: COLOR.OCCUPIED },
    { label: t('occupancy.status.VACANT'), value: counts.VACANT, color: COLOR.VACANT },
    { label: t('occupancy.cleaningMaint'), value: counts.CLEANING + counts.MAINTENANCE, color: COLOR.MAINTENANCE },
  ];

  return (
    <View className="gap-4 rounded-3xl bg-surface p-5" style={shadow.card}>
      <Text weight="bold" className="text-lg">
        {t('occupancy.statusTitle')}
      </Text>
      <View className="flex-row gap-2">
        {stats.map((s) => (
          <View key={s.label} className="flex-1 items-center gap-0.5 rounded-2xl py-2.5" style={{ backgroundColor: tint(s.color, 0.08) }}>
            <Text weight="bold" className="text-xl" style={{ color: s.color }}>
              {s.value}
            </Text>
            <Text className="text-center text-[11px] text-muted" numberOfLines={2}>
              {s.label}
            </Text>
          </View>
        ))}
      </View>

      {data.floors.map((f) => (
        <View key={f.floor} className="gap-2">
          <Text weight="semibold" className="text-sm text-muted">
            {f.floor === '—' ? t('occupancy.noFloor') : t('occupancy.floor', { n: f.floor })}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {f.units.map((u) => (
              <Pressable
                key={u.id}
                accessibilityRole="button"
                accessibilityLabel={`${u.code} ${t(`occupancy.status.${u.status}`)}`}
                onPress={() => router.push({ pathname: '/units/[id]', params: { id: u.id } })}
                className="min-w-16 items-center justify-center rounded-xl px-2 py-2.5 active:opacity-70"
                style={{ backgroundColor: COLOR[u.status] }}>
                <Text weight="bold" className="text-xs" style={{ color: u.status === 'CLEANING' ? '#1b2626' : '#ffffff' }}>
                  {u.code}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      <View className="flex-row flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3">
        {ORDER.map((s) => (
          <View key={s} className="flex-row items-center gap-1.5">
            <View className="h-3 w-3 rounded" style={{ backgroundColor: COLOR[s] }} />
            <Text className="text-xs text-muted">{t(`occupancy.status.${s}`)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
