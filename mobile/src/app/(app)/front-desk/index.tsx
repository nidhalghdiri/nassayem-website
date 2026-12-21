import { router, Stack } from 'expo-router';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  MessageCircle,
  Phone,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, RefreshControl, SectionList, View } from 'react-native';

import { BuildingPicker } from '@/components/reception/building-picker';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { FrontDesk, FrontDeskGuest } from '@/lib/api/reception';
import { formatLongDate } from '@/lib/format';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatDay, formatMoney, whatsappUrl } from '@/lib/reception/labels';
import { useFrontDesk } from '@/lib/reception/queries';
import { colors, shadow, tint } from '@/lib/theme';

type Mode = 'in' | 'out';
type Tone = 'late' | 'waiting' | 'done' | 'tomorrow';

const TONES: Record<Tone, { color: string; icon: LucideIcon }> = {
  late: { color: '#dc2626', icon: AlertTriangle },
  waiting: { color: '#d97706', icon: Clock },
  done: { color: '#15803d', icon: CheckCircle2 },
  tomorrow: { color: '#64748b', icon: CalendarClock },
};

type GuestSection = { key: string; tone: Tone; title: string; hint: string; data: FrontDeskGuest[] };

/** الدخول / الخروج — who should arrive or leave, today and overdue, live from NetSuite. */
export default function FrontDeskScreen() {
  const { t } = useTranslation();
  const [buildingId, setBuildingId] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<Mode>('in');
  const [refreshing, setRefreshing] = useState(false);
  const query = useFrontDesk(buildingId);
  const data = query.data;

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep showing the last board; the next automatic refresh retries.
    }
    setRefreshing(false);
  }

  const sections = data ? buildSections(data, mode, t) : [];
  const totalShown = sections.reduce((n, s) => n + s.data.length, 0);

  return (
    <>
      <Stack.Screen options={{ title: t('features.checkInOut.title') }} />
      <SectionList
        className="flex-1 bg-background"
        contentContainerClassName="px-4 pb-10 pt-2"
        sections={sections}
        keyExtractor={(g, index) => `${g.id}-${index}`}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <SectionHeader section={section as GuestSection} />}
        renderItem={({ item, section }) => <GuestRow guest={item} tone={(section as GuestSection).tone} mode={mode} />}
        ItemSeparatorComponent={() => <View className="h-2.5" />}
        ListHeaderComponent={
          data ? (
            <Board
              data={data}
              mode={mode}
              onMode={setMode}
              onBuilding={(id) => setBuildingId(id)}
            />
          ) : undefined
        }
        ListEmptyComponent={
          query.isPending ? (
            <LoadingState />
          ) : query.isError && !data ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : data && data.buildings.length === 0 ? (
            <EmptyState message={t('reception.noBuildings')} />
          ) : undefined
        }
        ListFooterComponent={
          data && data.buildings.length > 0 && totalShown === 0 ? (
            <EmptyState icon={CheckCircle2} message={mode === 'in' ? t('frontDesk.emptyIn') : t('frontDesk.emptyOut')} />
          ) : undefined
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />
        }
      />
    </>
  );
}

function buildSections(data: FrontDesk, mode: Mode, t: ReturnType<typeof useTranslation>['t']): GuestSection[] {
  const [late, today, tomorrow] =
    mode === 'in'
      ? [data.lateCheckIn, data.checkInToday, data.checkInTomorrow]
      : [data.lateCheckOut, data.checkOutToday, data.checkOutTomorrow];
  const p = mode === 'in' ? 'in' : 'out';
  const all: GuestSection[] = [
    { key: 'late', tone: 'late', title: t(`frontDesk.${p}.late`), hint: t(`frontDesk.${p}.lateHint`), data: late },
    {
      key: 'waiting',
      tone: 'waiting',
      title: t(`frontDesk.${p}.waiting`),
      hint: t(`frontDesk.${p}.waitingHint`),
      data: today.filter((g) => !g.done),
    },
    {
      key: 'done',
      tone: 'done',
      title: t(`frontDesk.${p}.done`),
      hint: '',
      data: today.filter((g) => g.done),
    },
    { key: 'tomorrow', tone: 'tomorrow', title: t('frontDesk.tomorrow'), hint: '', data: tomorrow },
  ];
  return all.filter((s) => s.data.length > 0);
}

// ── Board: building, date and the two big check-in / check-out cards ────────

function Board({
  data,
  mode,
  onMode,
  onBuilding,
}: {
  data: FrontDesk;
  mode: Mode;
  onMode: (mode: Mode) => void;
  onBuilding: (id: string) => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  if (data.buildings.length === 0) return null;
  const [y, m, d] = data.date.split('-').map(Number);

  return (
    <View className="gap-3 pb-4">
      <BuildingPicker buildings={data.buildings} value={data.buildingId} onChange={onBuilding} />
      <Text className="text-sm text-muted">
        {formatLongDate(new Date(Date.UTC(y, m - 1, d, 8)), language)} · {t('frontDesk.live')}
      </Text>
      <View className="flex-row gap-3">
        <ModeCard
          icon={LogIn}
          color="#0891b2"
          title={t('frontDesk.checkIns')}
          today={data.checkInToday}
          late={data.lateCheckIn.length}
          selected={mode === 'in'}
          onPress={() => onMode('in')}
        />
        <ModeCard
          icon={LogOut}
          color="#7c3aed"
          title={t('frontDesk.checkOuts')}
          today={data.checkOutToday}
          late={data.lateCheckOut.length}
          selected={mode === 'out'}
          onPress={() => onMode('out')}
        />
      </View>
    </View>
  );
}

function ModeCard({
  icon: Icon,
  color,
  title,
  today,
  late,
  selected,
  onPress,
}: {
  icon: LucideIcon;
  color: string;
  title: string;
  today: FrontDeskGuest[];
  late: number;
  selected: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const done = today.filter((g) => g.done).length;
  const waiting = today.length - done;
  const progress = today.length ? done / today.length : 0;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      className="flex-1 gap-2.5 rounded-3xl p-4 active:opacity-90"
      style={[
        selected ? { backgroundColor: color } : { backgroundColor: colors.surface },
        selected ? shadow.raised : shadow.card,
      ]}>
      <View className="flex-row items-center justify-between">
        <View
          className="h-10 w-10 items-center justify-center rounded-2xl"
          style={{ backgroundColor: selected ? 'rgba(255,255,255,0.2)' : tint(color, 0.12) }}>
          <Icon size={22} color={selected ? '#ffffff' : color} />
        </View>
        {late > 0 ? (
          <View className="flex-row items-center gap-1 rounded-full px-2 py-1" style={{ backgroundColor: selected ? '#ffffff' : tint('#dc2626', 0.12) }}>
            <AlertTriangle size={12} color="#dc2626" />
            <Text weight="bold" className="text-xs" style={{ color: '#dc2626' }}>
              {late}
            </Text>
          </View>
        ) : null}
      </View>
      <Text weight="semibold" className="text-sm" style={{ color: selected ? '#ffffff' : colors.ink }}>
        {title}
      </Text>
      <View className="flex-row items-baseline gap-1.5">
        <Text weight="bold" className="text-3xl" style={{ color: selected ? '#ffffff' : color }}>
          {waiting}
        </Text>
        <Text className="text-xs" style={{ color: selected ? 'rgba(255,255,255,0.85)' : colors.muted }}>
          {t('frontDesk.waitingShort')}
        </Text>
      </View>
      <View className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: selected ? 'rgba(255,255,255,0.25)' : tint(color, 0.15) }}>
        <View className="h-full rounded-full" style={{ width: `${progress * 100}%`, backgroundColor: selected ? '#ffffff' : color }} />
      </View>
      <Text className="text-xs" style={{ color: selected ? 'rgba(255,255,255,0.9)' : colors.muted }}>
        {t('frontDesk.doneOf', { done, total: today.length })}
      </Text>
    </Pressable>
  );
}

// ── Sections and guest rows ─────────────────────────────────────────────────

function SectionHeader({ section }: { section: GuestSection }) {
  const { color, icon: Icon } = TONES[section.tone];
  return (
    <View className="gap-0.5 pb-2.5 pt-4">
      <View className="flex-row items-center gap-2">
        <Icon size={18} color={color} />
        <Text weight="bold" className="text-base" style={{ color }}>
          {section.title}
        </Text>
        <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: tint(color, 0.12) }}>
          <Text weight="bold" className="text-xs" style={{ color }}>
            {section.data.length}
          </Text>
        </View>
      </View>
      {section.hint ? <Text className="text-xs text-muted">{section.hint}</Text> : null}
    </View>
  );
}

function GuestRow({ guest: g, tone, mode }: { guest: FrontDeskGuest; tone: Tone; mode: Mode }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { color } = TONES[tone];
  const wa = g.phone ? whatsappUrl(g.phone) : null;
  const owes = (g.balance ?? 0) > 0;
  const unit = g.unitCode || '—';

  return (
    <Pressable
      accessibilityRole="button"
      disabled={!g.customerId}
      onPress={() => g.customerId && router.push({ pathname: '/customers/[id]', params: { id: g.customerId } })}
      className="flex-row items-center gap-3 rounded-2xl bg-surface p-3 active:opacity-80"
      style={[shadow.card, { borderStartWidth: 4, borderStartColor: color }, tone === 'done' ? { opacity: 0.7 } : null]}>
      <View className="min-w-14 items-center justify-center rounded-xl px-2 py-2.5" style={{ backgroundColor: tint(color, 0.1) }}>
        <Text weight="bold" className="text-sm" style={{ color }} numberOfLines={1}>
          {unit.replace(/^[A-Z]+-/, '')}
        </Text>
      </View>

      <View className="flex-1 gap-1">
        <Text weight="semibold" className="text-base" numberOfLines={1}>
          {g.guestName ?? '—'}
        </Text>
        <Text className="text-xs text-muted" numberOfLines={1}>
          {unit} · {formatDay(g.startDate, language, false)} → {formatDay(g.endDate, language, false)}
          {g.nights ? ` · ${t('reception.nights', { count: g.nights })}` : ''}
        </Text>
        <View className="flex-row flex-wrap gap-1.5">
          {tone === 'late' ? (
            <Pill color="#dc2626" label={t(mode === 'in' ? 'frontDesk.daysLateIn' : 'frontDesk.daysLateOut', { count: g.daysLate })} />
          ) : null}
          {tone === 'done' ? <Pill color="#15803d" label={t(mode === 'in' ? 'frontDesk.checkedIn' : 'frontDesk.checkedOut')} /> : null}
          {owes ? <Pill color="#c2410c" label={t('frontDesk.owes', { amount: formatMoney(g.balance, language) })} /> : null}
          {g.blacklisted ? <Pill color="#dc2626" icon={ShieldAlert} label={t('reception.blacklisted')} /> : null}
        </View>
      </View>

      {g.phone && tone !== 'done' ? (
        <View className="gap-2">
          <RoundAction icon={Phone} label={t('reception.call')} color={colors.brand} onPress={() => Linking.openURL(`tel:${g.phone}`)} />
          {wa ? <RoundAction icon={MessageCircle} label={t('reception.whatsapp')} color="#16a34a" onPress={() => Linking.openURL(wa)} /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

function Pill({ label, color, icon: Icon }: { label: string; color: string; icon?: LucideIcon }) {
  return (
    <View className="flex-row items-center gap-1 rounded-full px-2 py-0.5" style={{ backgroundColor: tint(color, 0.12) }}>
      {Icon ? <Icon size={11} color={color} /> : null}
      <Text weight="semibold" className="text-[11px]" style={{ color }}>
        {label}
      </Text>
    </View>
  );
}

function RoundAction({ icon: Icon, label, color, onPress }: { icon: LucideIcon; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      className="h-9 w-9 items-center justify-center rounded-full active:opacity-70"
      style={{ backgroundColor: tint(color, 0.12) }}>
      <Icon size={17} color={color} />
    </Pressable>
  );
}
