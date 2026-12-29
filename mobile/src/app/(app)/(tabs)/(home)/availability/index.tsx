import { router, Stack } from 'expo-router';
import { CalendarDays, CalendarPlus, CalendarSearch, ChevronRight } from 'lucide-react-native';
import { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, ScrollView, View } from 'react-native';

import { BuildingPicker } from '@/components/reception/building-picker';
import { DateRangeSheet } from '@/components/reception/date-range-sheet';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Segmented } from '@/components/ui/segmented';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { Availability, AvailabilityUnit } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { addDaysIso, daysBetween, formatDay, formatRials, formatWeekdayName, localToday } from '@/lib/reception/labels';
import { useAvailability } from '@/lib/reception/queries';
import { colors, shadow, tint } from '@/lib/theme';

const MAX_NIGHTS = 62;
const GREEN = '#15803d';
const RED = '#dc2626';

/** Day-square colours, as on the NetSuite dashboard: free, booked, guest in. */
const HALF = { F: '#86efac', A: '#fde047', B: '#f87171' } as const;

/** Short unit-type names by NetSuite id (custitem_ns_item_unit_type). */
const TYPE_LABEL: Record<string, { en: string; ar: string }> = {
  '2': { en: 'A (room)', ar: 'A (غرفة)' },
  '3': { en: '1BHK', ar: '1BHK' },
  '1': { en: '2BHK', ar: '2BHK' },
  '4': { en: '3BHK', ar: '3BHK' },
  '6': { en: 'Villa 3 rooms', ar: 'فيلا 3 غرف' },
  '5': { en: 'Villa 5 rooms', ar: 'فيلا 5 غرف' },
};

function typeName(id: string | null, fallback: string | null, language: 'en' | 'ar') {
  return (id && TYPE_LABEL[id]?.[language]) || fallback || '—';
}

type Show = 'available' | 'all';

/** تقرير الشقق المتاحة — which units are free for a stay, live from NetSuite. */
export default function AvailabilityScreen() {
  const { t } = useTranslation();
  const today = localToday();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDaysIso(today, 1));
  const [buildingId, setBuildingId] = useState<string | undefined>(undefined);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [show, setShow] = useState<Show>('available');
  const [picking, setPicking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const query = useAvailability(from, to, buildingId);
  const data = query.data;

  function setDates(f: string, tt: string) {
    setFrom(f);
    setTo(tt);
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep the last results.
    }
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen options={{ title: t('features.availability.title') }} />
      <Screen refreshing={refreshing} onRefresh={refresh}>
        {data ? (
          <BuildingPicker
            buildings={data.buildings}
            value={data.buildingId}
            onChange={(id) => {
              setBuildingId(id);
              setTypeId(null);
            }}
          />
        ) : null}

        <SearchCard from={from} to={to} onOpen={() => setPicking(true)} />

        {!data && query.isPending ? (
          <LoadingState />
        ) : !data && query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : data ? (
          <Results
            data={data}
            typeId={typeId}
            onType={setTypeId}
            show={show}
            onShow={setShow}
            loading={query.isFetching && !refreshing}
          />
        ) : null}
      </Screen>

      <DateRangeSheet
        visible={picking}
        today={today}
        from={from}
        to={to}
        maxNights={MAX_NIGHTS}
        onClose={() => setPicking(false)}
        onApply={(f, tt) => {
          setDates(f, tt);
          setPicking(false);
        }}
      />
    </>
  );
}

/** The dates in use: tap to change them in the calendar. */
function SearchCard({ from, to, onOpen }: { from: string; to: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const flip = { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] };
  const nights = daysBetween(from, to);

  return (
    <View className="gap-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('avail.pickDates')}
        onPress={onOpen}
        className="flex-row items-center gap-3 rounded-3xl bg-surface p-4 active:opacity-80"
        style={shadow.raised}>
        <View className="h-11 w-11 items-center justify-center rounded-2xl" style={{ backgroundColor: tint(colors.brand, 0.1) }}>
          <CalendarDays size={22} color={colors.brand} />
        </View>
        <View className="flex-1 flex-row items-center gap-2">
          <DateHalf label={t('avail.checkIn')} iso={from} language={language} />
          <ChevronRight size={18} color={colors.faint} style={flip} />
          <DateHalf label={t('avail.checkOut')} iso={to} language={language} />
        </View>
        <View className="items-center rounded-xl px-2.5 py-1.5" style={{ backgroundColor: tint(colors.brand, 0.1) }}>
          <Text weight="bold" className="text-base" style={{ color: colors.brand }}>
            {nights}
          </Text>
          <Text className="text-[10px]" style={{ color: colors.brand }}>
            {t('avail.nightsShort', { count: nights })}
          </Text>
        </View>
      </Pressable>

    </View>
  );
}

function DateHalf({ label, iso, language }: { label: string; iso: string; language: 'en' | 'ar' }) {
  return (
    <View className="flex-1 gap-0.5">
      <Text className="text-xs text-muted">{label}</Text>
      <Text weight="bold" className="text-base" numberOfLines={1}>
        {formatDay(iso, language, false)}
      </Text>
      <Text className="text-xs text-faint" numberOfLines={1}>
        {formatWeekdayName(iso, language)}
      </Text>
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      className={`rounded-full border px-4 py-2 active:opacity-70 ${active ? 'border-brand bg-brand' : 'border-border bg-surface'}`}>
      <Text weight="semibold" className={`text-sm ${active ? 'text-white' : ''}`}>
        {label}
      </Text>
    </Pressable>
  );
}

function Results({
  data,
  typeId,
  onType,
  show,
  onShow,
  loading,
}: {
  data: Availability;
  typeId: string | null;
  onType: (id: string | null) => void;
  show: Show;
  onShow: (s: Show) => void;
  loading: boolean;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const ofType = useMemo(() => data.units.filter((u) => !typeId || u.typeId === typeId), [data.units, typeId]);
  const free = ofType.filter((u) => u.available).length;
  const list = show === 'available' ? ofType.filter((u) => u.available) : ofType;

  if (!data.buildingId) return <EmptyState message={t('reception.noBuildings')} />;

  return (
    <View className="gap-4" style={{ opacity: loading ? 0.5 : 1 }}>
      {data.types.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label={t('avail.allTypes')} active={!typeId} onPress={() => onType(null)} />
          {data.types.map((ty) => (
            <Chip
              key={ty.id}
              label={typeName(ty.id, ty.name, language)}
              active={typeId === ty.id}
              onPress={() => onType(typeId === ty.id ? null : ty.id)}
            />
          ))}
        </ScrollView>
      ) : null}

      <View className="flex-row items-center gap-3 rounded-2xl px-4 py-3" style={{ backgroundColor: tint(free ? GREEN : RED, 0.1) }}>
        <CalendarSearch size={22} color={free ? GREEN : RED} />
        <Text weight="bold" className="flex-1 text-base" style={{ color: free ? GREEN : RED }}>
          {free ? t('avail.freeOf', { free, total: ofType.length }) : t('avail.noneFree')}
        </Text>
      </View>

      <Segmented<Show>
        options={[
          { value: 'available', label: t('avail.showAvailable', { count: free }) },
          { value: 'all', label: t('avail.showAll', { count: ofType.length }) },
        ]}
        value={show}
        onChange={onShow}
      />

      <Legend />

      {list.length === 0 ? (
        <EmptyState icon={CalendarSearch} message={show === 'available' ? t('avail.noneFree') : t('avail.noUnits')} />
      ) : (
        list.map((u) => (
          <UnitCard key={u.id} unit={u} from={data.from} to={data.to} nights={data.nights} buildingId={data.buildingId} />
        ))
      )}
    </View>
  );
}

function Legend() {
  const { t } = useTranslation();
  const items = [
    { color: HALF.F, label: t('avail.legendFree') },
    { color: HALF.A, label: t('avail.legendBooked') },
    { color: HALF.B, label: t('avail.legendIn') },
  ];
  return (
    <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((i) => (
        <View key={i.label} className="flex-row items-center gap-1.5">
          <View className="h-3.5 w-3.5 rounded" style={{ backgroundColor: i.color }} />
          <Text className="text-xs text-muted">{i.label}</Text>
        </View>
      ))}
    </View>
  );
}

const UnitCard = memo(function UnitCard({
  unit: u,
  from,
  to,
  nights,
  buildingId,
}: {
  unit: AvailabilityUnit;
  from: string;
  to: string;
  nights: number;
  buildingId: string | null;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const flip = { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] };
  const color = u.available ? GREEN : RED;

  return (
    <View className="gap-3 rounded-3xl bg-surface p-4" style={shadow.card}>
      <View className="flex-row items-center gap-3">
        <View className="flex-1 gap-0.5">
          <Text weight="bold" className="text-lg">
            {u.code}
          </Text>
          <Text className="text-xs text-muted">{typeName(u.typeId, u.type, language)}</Text>
        </View>
        <View className="rounded-full px-3 py-1" style={{ backgroundColor: tint(color, 0.12) }}>
          <Text weight="bold" className="text-xs" style={{ color }}>
            {u.available ? t('avail.available') : t('avail.taken')}
          </Text>
        </View>
      </View>

      {u.available && u.price ? <PriceBox price={u.price} nights={nights} /> : null}

      {u.available && buildingId ? (
        <Button
          label={t('newRes.book')}
          icon={CalendarPlus}
          onPress={() =>
            router.push({ pathname: '/reservations/new', params: { building: buildingId, from, to, unit: u.id } })
          }
        />
      ) : null}

      <DayStrip days={u.days} from={from} />

      {u.stays.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/reservations/[id]', params: { id: s.id } })}
          className="flex-row items-center gap-2 rounded-xl px-3 py-2 active:opacity-70"
          style={{ backgroundColor: tint(s.status === 'CHECKED_IN' ? HALF.B : HALF.A, 0.25) }}>
          <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.status === 'CHECKED_IN' ? HALF.B : HALF.A }} />
          <View className="flex-1 gap-0.5">
            <Text weight="semibold" className="text-sm" numberOfLines={1}>
              {s.guestName ?? s.ref ?? '—'}
            </Text>
            <Text className="text-xs text-muted" numberOfLines={1}>
              {[
                s.status === 'CHECKED_IN' ? t('avail.legendIn') : t('avail.legendBooked'),
                `${formatDay(s.startDate, language, false)} – ${formatDay(s.endDate, language, false)}`,
              ].join(' · ')}
            </Text>
          </View>
          <ChevronRight size={16} color={colors.faint} style={flip} />
        </Pressable>
      ))}
    </View>
  );
});

/**
 * One square per day from check-in to check-out, split in two like the
 * dashboard: the top half is the morning (last night's guest), the bottom half
 * the evening (tonight's). Halves outside the stay are faded.
 */
function DayStrip({ days, from }: { days: string[]; from: string }) {
  return (
    <View className="flex-row flex-wrap gap-1">
      {days.map((d, i) => {
        const am = d[0] as keyof typeof HALF;
        const pm = d[1] as keyof typeof HALF;
        const date = addDaysIso(from, i);
        return (
          <View key={date} className="h-7 w-7 overflow-hidden rounded-md">
            <View style={{ flex: 1, backgroundColor: HALF[am], opacity: i === 0 ? 0.35 : 1 }} />
            <View style={{ flex: 1, backgroundColor: HALF[pm], opacity: i === days.length - 1 ? 0.35 : 1 }} />
            <View className="absolute inset-0 items-center justify-center">
              <Text weight="bold" className="text-[11px]" style={{ color: '#1b2626' }}>
                {Number(date.slice(8))}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * The type's price for this stay, as NetSuite's prices report: the dynamic
 * rate to quote, and the final rate — the lowest allowed.
 */
function PriceBox({ price, nights }: { price: NonNullable<AvailabilityUnit['price']>; nights: number }) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <View className="gap-2 rounded-2xl p-3" style={{ backgroundColor: tint(colors.brand, 0.07) }}>
      <View className="flex-row items-end justify-between gap-3">
        <View className="gap-0.5">
          <Text className="text-xs text-muted">{t('avail.rate')}</Text>
          <Text weight="bold" className="text-lg" style={{ color: colors.brand }}>
            {formatRials(price.rate, language)}
            <Text className="text-xs text-muted"> / {t('avail.perNight')}</Text>
          </Text>
        </View>
        <View className="items-end gap-0.5">
          <Text className="text-xs text-muted">{t('avail.total', { count: nights })}</Text>
          <Text weight="bold" className="text-lg">
            {formatRials(price.total, language)}
          </Text>
        </View>
      </View>
      {price.minRate !== price.rate ? (
        <Text className="text-xs text-muted">
          {t('avail.minPrice', { rate: formatRials(price.minRate, language), total: formatRials(price.minTotal, language) })}
        </Text>
      ) : null}
    </View>
  );
}
