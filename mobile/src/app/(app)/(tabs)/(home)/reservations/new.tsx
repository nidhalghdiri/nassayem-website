import { router, Stack, useLocalSearchParams } from 'expo-router';
import { CalendarDays, Check, ChevronDown, ChevronRight, Search, TriangleAlert, UserPlus } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, I18nManager, Modal, Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BuildingPicker, Chip } from '@/components/reception/building-picker';
import { DateRangeSheet } from '@/components/reception/date-range-sheet';
import { OptionSheet, type SheetOption } from '@/components/reception/option-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { Segmented } from '@/components/ui/segmented';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { ApiError } from '@/lib/api/client';
import {
  NEW_RES_REFUSALS,
  type Customer,
  type NewGuestInput,
  type NewReservationForm,
  type NewReservationInput,
  type NewReservationResult,
  type NewResRefusal,
} from '@/lib/api/reception';
import { fontFamily } from '@/lib/fonts';
import { useLanguage } from '@/lib/i18n/use-language';
import { addDaysIso, formatDay, formatRials, formatWeekdayName, localToday } from '@/lib/reception/labels';
import {
  useCheckNewGuest,
  useCheckNewReservation,
  useCreateReservation,
  useCustomerSearch,
  useNewReservationForm,
} from '@/lib/reception/queries';
import { colors, shadow, tint } from '@/lib/theme';

const MAX_NIGHTS = 366;
const OMAN_CODE = '968';

type T = ReturnType<typeof useTranslation>['t'];
type Cycle = '1' | '2';
type GuestMode = 'existing' | 'new';
type Sheet = 'dates' | 'waCountry' | 'refCountry' | 'channel' | 'broker' | null;
type PickedGuest = Pick<Customer, 'id' | 'name' | 'blacklisted'> & { detail: string | null };

/** Short unit-type names by NetSuite id, as in Available units. */
const TYPE_LABEL: Record<string, { en: string; ar: string }> = {
  '2': { en: 'A (room)', ar: 'A (غرفة)' },
  '3': { en: '1BHK', ar: '1BHK' },
  '1': { en: '2BHK', ar: '2BHK' },
  '4': { en: '3BHK', ar: '3BHK' },
  '6': { en: 'Villa 3 rooms', ar: 'فيلا 3 غرف' },
  '5': { en: 'Villa 5 rooms', ar: 'فيلا 5 غرف' },
};

const num = (s: string) => {
  const n = Number(s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * حجز جديد — a pending reservation saved in NetSuite as the reservation form
 * does: stay, units and prices, the guest (existing or new), source, sales
 * channel, broker and referral. "Review" runs every NetSuite check without
 * saving; "Create" saves the guest (when new) and then the reservation.
 * Opened from Available units ("Book", with the building, dates and unit) or
 * the + on Reservations.
 */
export default function NewReservationScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const params = useLocalSearchParams<{ building?: string; from?: string; to?: string; unit?: string }>();
  const today = localToday();
  const validFrom = params.from && params.from >= today ? params.from : today;
  const [from, setFrom] = useState(validFrom);
  const [to, setTo] = useState(params.to && params.to > validFrom ? params.to : addDaysIso(validFrom, 1));
  const [buildingId, setBuildingId] = useState<string | undefined>(params.building);
  const [cycle, setCycle] = useState<Cycle>('1');
  const [typeId, setTypeId] = useState<string | null>(null);
  // Selected units: a typed price, or null = the suggested nightly price.
  const [rates, setRates] = useState<Record<string, string | null>>(params.unit ? { [params.unit]: null } : {});

  const [mode, setMode] = useState<GuestMode>('existing');
  const [picked, setPicked] = useState<PickedGuest | null>(null);
  const [guest, setGuest] = useState({ name: '', idPassport: '', nationality: '', waCountry: '', waLocal: '', language: '1' as '1' | '2' });

  const [source, setSource] = useState<string | null>(null);
  const [channel, setChannel] = useState<string | null>(null);
  const [commissionMode, setCommissionMode] = useState<'percent' | 'amount'>('percent');
  const [commission, setCommission] = useState('');
  const [broker, setBroker] = useState<string | null>(null);
  const [refCountry, setRefCountry] = useState('');
  const [refLocal, setRefLocal] = useState('');
  const [memo, setMemo] = useState('');

  const [sheet, setSheet] = useState<Sheet>(null);
  const [review, setReview] = useState<{ result: NewReservationResult; input: NewReservationInput; guest: NewGuestInput | null } | null>(
    null,
  );
  const [refreshing, setRefreshing] = useState(false);

  const query = useNewReservationForm(from, to, buildingId);
  const data = query.data;
  const checkGuest = useCheckNewGuest();
  const checkRes = useCheckNewReservation();
  const create = useCreateReservation();
  const checking = checkGuest.isPending || checkRes.isPending;

  const options = data?.options;
  const omanId = options?.dialCodes.find((d) => d.code === OMAN_CODE)?.id ?? '';
  const waCountry = guest.waCountry || omanId;
  const referralCountry = refCountry || omanId;
  const monthly = cycle === '2' && !!data && data.months > 0;
  const period = data ? (monthly ? data.months : data.nights) : 0;
  const unitsById = useMemo(() => new Map((data?.units ?? []).map((u) => [u.id, u])), [data?.units]);
  // Units chosen earlier that are no longer free for new dates simply drop out.
  const selected = Object.keys(rates).filter((id) => unitsById.has(id));
  const rateOf = (id: string) => {
    const typed = rates[id];
    if (typed !== null && typed !== undefined) return typed;
    const suggested = unitsById.get(id)?.rate;
    return !monthly && suggested ? String(suggested) : '';
  };
  const isBooking = !!channel && channel === options?.rules.bookingCom;
  const isMasara = !!channel && channel === options?.rules.masara;

  // A cycle change resets the prices: nightly suggestions don't fit a month.
  function changeCycle(next: Cycle) {
    setCycle(next);
    setRates((r) => Object.fromEntries(Object.keys(r).map((id) => [id, null])));
  }

  function toggleUnit(id: string) {
    setRates((r) => {
      const next = { ...r };
      if (id in next) delete next[id];
      else next[id] = null;
      return next;
    });
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep the last data.
    }
    setRefreshing(false);
  }

  /** What the form says is missing, before asking NetSuite. */
  function missing(): string[] {
    const out: string[] = [];
    if (mode === 'existing' ? !picked : guest.name.trim().length < 3 || guest.idPassport.trim().length < 4 || guest.waLocal.trim().length < 4)
      out.push(t('newRes.fix.guest'));
    if (!selected.length || selected.some((id) => !(num(rateOf(id)) > 0))) out.push(t('newRes.fix.units'));
    if (!source) out.push(t('newRes.fix.source'));
    if (isBooking && !(num(commission) > 0)) out.push(t('newRes.fix.commission'));
    return out;
  }

  function buildInputs() {
    if (!data?.buildingId || !source) return null;
    const newGuest: NewGuestInput | null =
      mode === 'new' && !picked
        ? {
            building: data.buildingId,
            name: guest.name.trim(),
            idPassport: guest.idPassport.trim(),
            nationality: guest.nationality.trim() || undefined,
            waCountry,
            waLocal: guest.waLocal.trim(),
            language: guest.language,
          }
        : null;
    const c = num(commission);
    const daily = !monthly;
    const input: NewReservationInput = {
      building: data.buildingId,
      customerId: newGuest ? undefined : picked?.id,
      guestName: newGuest ? newGuest.name : undefined,
      from,
      to,
      cycle: monthly ? '2' : '1',
      lines: selected.map((id) => ({ unitId: id, rate: round3(num(rateOf(id))) })),
      source,
      salesChannel: channel ?? undefined,
      commissionPercent: channel && commissionMode === 'percent' && c > 0 ? c : undefined,
      commissionAmount: channel && commissionMode === 'amount' && c > 0 ? c : undefined,
      brokerId: daily && broker ? broker : undefined,
      refCountry: daily && refLocal.trim() ? referralCountry : undefined,
      refLocal: daily && refLocal.trim() ? refLocal.trim() : undefined,
      memo: memo.trim() || undefined,
    };
    return { newGuest, input };
  }

  async function startReview() {
    const gaps = missing();
    if (gaps.length) {
      Alert.alert(t('newRes.review'), gaps.join('\n'));
      return;
    }
    const built = buildInputs();
    if (!built) return;
    try {
      if (built.newGuest) await checkGuest.mutateAsync(built.newGuest);
      const result = await checkRes.mutateAsync(built.input);
      setReview({ result, input: built.input, guest: built.newGuest });
    } catch (error) {
      showRefusal(error);
    }
  }

  async function confirmCreate() {
    if (!review) return;
    let createdGuest: string | null = null;
    try {
      const { result } = await create.mutateAsync({
        guest: review.guest,
        reservation: review.input,
        onGuestCreated: (id, name) => {
          createdGuest = name;
          setPicked({ id, name, blacklisted: false, detail: null });
          setMode('existing');
        },
      });
      setReview(null);
      const notes = [
        result.existing ? t('newRes.doneExisting', { ref: result.ref ?? '' }) : null,
        result.referralDropped ? `⚠️ ${t('newRes.referralDropped')}` : null,
        result.brokerDropped ? `⚠️ ${t('newRes.brokerDropped')}` : null,
      ].filter(Boolean);
      Alert.alert(t('newRes.doneTitle', { ref: result.ref ?? '' }), notes.join('\n') || undefined);
      if (result.id) router.replace({ pathname: '/reservations/[id]', params: { id: result.id } });
      else router.back();
    } catch (error) {
      setReview(null);
      const text = refusalText(error, t);
      Alert.alert(createdGuest ? `${t('newRes.guestCreatedThenFailed', { name: createdGuest })}\n\n${text}` : text);
    }
  }

  function showRefusal(error: unknown) {
    if (error instanceof ApiError && error.code === 'REJECTED' && error.message.startsWith('DUPLICATE_ID|')) {
      const [, id, label = ''] = error.message.split('|');
      Alert.alert(t('newRes.errors.DUPLICATE_ID', { detail: label }), undefined, [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('newRes.useExisting'),
          onPress: () => {
            setPicked({ id, name: label || id, blacklisted: false, detail: guest.idPassport.trim() || null });
            setMode('existing');
          },
        },
      ]);
      return;
    }
    Alert.alert(refusalText(error, t));
  }

  return (
    <>
      <Stack.Screen options={{ title: t('newRes.title') }} />
      <Screen refreshing={refreshing} onRefresh={refresh}>
        {!data && query.isPending ? (
          <LoadingState />
        ) : !data && query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : data && options ? (
          <View className="gap-4" style={{ opacity: query.isFetching && !refreshing ? 0.6 : 1 }}>
            {/* ── Stay ── */}
            <Section title={t('newRes.stay')}>
              <BuildingPicker
                buildings={data.buildings}
                value={data.buildingId}
                onChange={(id) => {
                  setBuildingId(id);
                  setRates({});
                  setTypeId(null);
                }}
              />
              <DatesButton from={from} to={to} nights={data.nights} onPress={() => setSheet('dates')} />
              {data.months > 0 ? (
                <Segmented<Cycle>
                  options={[
                    { value: '1', label: t('newRes.daily') },
                    { value: '2', label: t('newRes.monthly') },
                  ]}
                  value={monthly ? '2' : '1'}
                  onChange={changeCycle}
                />
              ) : null}
              {monthly ? (
                <View className="gap-1">
                  <Text weight="semibold" className="text-sm" style={{ color: colors.brand }}>
                    {t('newRes.monthlyCount', { count: data.months })}
                  </Text>
                  {from.slice(8) !== to.slice(8) ? <Warning text={t('newRes.monthlyExtraDays')} /> : null}
                </View>
              ) : null}
            </Section>

            {/* ── Units ── */}
            <UnitsSection
              data={data}
              typeId={typeId}
              onType={setTypeId}
              selected={selected}
              monthly={monthly}
              period={period}
              rateOf={rateOf}
              onToggle={toggleUnit}
              onRate={(id, value) => setRates((r) => ({ ...r, [id]: value }))}
            />

            {/* ── Guest ── */}
            <Section title={t('newRes.guest')}>
              {picked ? (
                <PickedGuestCard guest={picked} onChange={() => setPicked(null)} />
              ) : (
                <>
                  <Segmented<GuestMode>
                    options={[
                      { value: 'existing', label: t('newRes.existingGuest') },
                      { value: 'new', label: t('newRes.newGuest') },
                    ]}
                    value={mode}
                    onChange={setMode}
                  />
                  {mode === 'existing' ? (
                    <GuestSearch
                      onPick={(c) =>
                        setPicked({
                          id: c.id,
                          name: c.name,
                          blacklisted: c.blacklisted,
                          detail: [c.phone, c.idPassport].filter(Boolean).join(' · ') || c.number,
                        })
                      }
                    />
                  ) : (
                    <View className="gap-3">
                      <TextField
                        label={t('newRes.fullName')}
                        value={guest.name}
                        onChangeText={(v) => setGuest((g) => ({ ...g, name: v }))}
                        autoCapitalize="characters"
                        maxLength={80}
                      />
                      <TextField
                        label={t('newRes.idPassport')}
                        value={guest.idPassport}
                        onChangeText={(v) => setGuest((g) => ({ ...g, idPassport: v }))}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        maxLength={30}
                      />
                      <TextField
                        label={t('newRes.nationality')}
                        value={guest.nationality}
                        onChangeText={(v) => setGuest((g) => ({ ...g, nationality: v }))}
                        autoCapitalize="characters"
                        maxLength={60}
                      />
                      <PhoneField
                        label={t('newRes.whatsapp')}
                        countryName={options.dialCodes.find((d) => d.id === waCountry)?.name ?? ''}
                        value={guest.waLocal}
                        onChange={(v) => setGuest((g) => ({ ...g, waLocal: v }))}
                        onCountry={() => setSheet('waCountry')}
                      />
                      <Text weight="medium" className="text-sm text-muted">
                        {t('newRes.messageLanguage')}
                      </Text>
                      <Segmented<'1' | '2'>
                        options={options.languages.map((l) => ({ value: l.id as '1' | '2', label: l.name }))}
                        value={guest.language}
                        onChange={(v) => setGuest((g) => ({ ...g, language: v }))}
                      />
                    </View>
                  )}
                </>
              )}
            </Section>

            {/* ── Booking details ── */}
            <Section title={t('newRes.details')}>
              <Label text={t('newRes.source')} required />
              <View className="flex-row flex-wrap gap-2">
                {options.sources.map((s) => (
                  <Chip key={s.id} label={s.name} selected={s.id === source} onPress={() => setSource(s.id)} />
                ))}
              </View>

              <Label text={t('newRes.salesChannel')} />
              <SelectBox
                value={options.salesChannels.find((c) => c.id === channel)?.name ?? t('newRes.none')}
                muted={!channel}
                onPress={() => setSheet('channel')}
              />
              {channel ? (
                <View className="gap-2">
                  <Label text={t('newRes.commission')} />
                  <Segmented<'percent' | 'amount'>
                    options={[
                      { value: 'percent', label: t('newRes.percent') },
                      { value: 'amount', label: t('newRes.amount') },
                    ]}
                    value={commissionMode}
                    onChange={setCommissionMode}
                  />
                  <NumberInput value={commission} onChange={setCommission} placeholder={isMasara ? '10' : ''} />
                  {isMasara ? <Text className="text-xs text-muted">{t('newRes.masaraHint')}</Text> : null}
                  {isBooking ? <Text className="text-xs text-muted">{t('newRes.bookingHint')}</Text> : null}
                </View>
              ) : null}

              <Label text={t('newRes.broker')} />
              {monthly ? (
                <Text className="text-sm text-muted">{t('newRes.dailyOnly')}</Text>
              ) : (
                <SelectBox
                  value={options.brokers.find((b) => b.id === broker)?.name ?? t('newRes.none')}
                  muted={!broker}
                  onPress={() => setSheet('broker')}
                />
              )}

              <Label text={t('newRes.referral')} />
              {monthly ? (
                <Text className="text-sm text-muted">{t('newRes.dailyOnly')}</Text>
              ) : (
                <>
                  <PhoneField
                    countryName={options.dialCodes.find((d) => d.id === referralCountry)?.name ?? ''}
                    value={refLocal}
                    onChange={setRefLocal}
                    onCountry={() => setSheet('refCountry')}
                  />
                  <Text className="text-xs text-muted">{t('newRes.referralHint')}</Text>
                </>
              )}

              <TextField label={t('newRes.memo')} value={memo} onChangeText={setMemo} multiline maxLength={300} style={{ minHeight: 72 }} />
            </Section>

            <Button
              label={checking ? t('newRes.checking') : t('newRes.review')}
              loading={checking}
              icon={Check}
              disabled={!data.buildingId}
              onPress={startReview}
            />
          </View>
        ) : null}
      </Screen>

      <DateRangeSheet
        visible={sheet === 'dates'}
        today={today}
        from={from}
        to={to}
        maxNights={MAX_NIGHTS}
        onClose={() => setSheet(null)}
        onApply={(f, tt) => {
          setFrom(f);
          setTo(tt);
          setSheet(null);
        }}
      />
      <OptionSheet
        visible={sheet === 'waCountry' || sheet === 'refCountry'}
        title={t('newRes.country')}
        options={options?.dialCodes ?? []}
        value={sheet === 'refCountry' ? referralCountry : waCountry}
        searchable
        onClose={() => setSheet(null)}
        onPick={(id) => {
          if (id && sheet === 'refCountry') setRefCountry(id);
          else if (id) setGuest((g) => ({ ...g, waCountry: id }));
          setSheet(null);
        }}
      />
      <OptionSheet
        visible={sheet === 'channel'}
        title={t('newRes.salesChannel')}
        options={options?.salesChannels ?? []}
        value={channel}
        noneLabel={t('newRes.none')}
        onClose={() => setSheet(null)}
        onPick={(id) => {
          setChannel(id);
          setCommission('');
          setSheet(null);
        }}
      />
      <OptionSheet
        visible={sheet === 'broker'}
        title={t('newRes.broker')}
        options={options?.brokers ?? []}
        value={broker}
        noneLabel={t('newRes.none')}
        onClose={() => setSheet(null)}
        onPick={(id) => {
          setBroker(id);
          setSheet(null);
        }}
      />

      <ReviewSheet
        review={review}
        data={data}
        options={options}
        busy={create.isPending}
        onClose={() => !create.isPending && setReview(null)}
        onCreate={confirmCreate}
        language={language}
      />
    </>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────

function Label({ text, required = false }: { text: string; required?: boolean }) {
  const { t } = useTranslation();
  return (
    <Text weight="medium" className="text-sm text-muted">
      {text}
      {required ? <Text className="text-xs text-danger">{`  ${t('newRes.required')}`}</Text> : null}
    </Text>
  );
}

function Warning({ text }: { text: string }) {
  return (
    <View className="flex-row items-start gap-2 rounded-xl bg-amber-50 p-3">
      <TriangleAlert size={16} color={colors.warning} style={{ marginTop: 2 }} />
      <Text className="flex-1 text-sm text-amber-800">{text}</Text>
    </View>
  );
}

function DatesButton({ from, to, nights, onPress }: { from: string; to: string; nights: number; onPress: () => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const flip = { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('avail.pickDates')}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-2xl border border-border bg-background p-3 active:opacity-80">
      <CalendarDays size={22} color={colors.brand} />
      <View className="flex-1 flex-row items-center gap-2">
        {[
          { label: t('avail.checkIn'), iso: from },
          { label: t('avail.checkOut'), iso: to },
        ].map((d, i) => (
          <View key={d.label} className="flex-1 flex-row items-center gap-2">
            {i === 1 ? <ChevronRight size={16} color={colors.faint} style={flip} /> : null}
            <View className="flex-1 gap-0.5">
              <Text className="text-xs text-muted">{d.label}</Text>
              <Text weight="bold" className="text-base" numberOfLines={1}>
                {formatDay(d.iso, language, false)}
              </Text>
              <Text className="text-xs text-faint">{formatWeekdayName(d.iso, language)}</Text>
            </View>
          </View>
        ))}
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
  );
}

function UnitsSection({
  data,
  typeId,
  onType,
  selected,
  monthly,
  period,
  rateOf,
  onToggle,
  onRate,
}: {
  data: NewReservationForm;
  typeId: string | null;
  onType: (id: string | null) => void;
  selected: string[];
  monthly: boolean;
  period: number;
  rateOf: (id: string) => string;
  onToggle: (id: string) => void;
  onRate: (id: string, value: string) => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const types = useMemo(() => {
    const seen = new Map<string, string | null>();
    data.units.forEach((u) => u.typeId && !seen.has(u.typeId) && seen.set(u.typeId, u.type));
    return [...seen.entries()];
  }, [data.units]);
  const typeName = (id: string | null, fallback: string | null) => (id && TYPE_LABEL[id]?.[language]) || fallback || '—';
  const list = data.units.filter((u) => !selected.includes(u.id) && (!typeId || u.typeId === typeId));
  const total = selected.reduce((s, id) => s + (num(rateOf(id)) > 0 ? num(rateOf(id)) * period : 0), 0);

  return (
    <Section
      title={t('newRes.units')}
      right={
        selected.length ? (
          <Text weight="semibold" className="text-sm" style={{ color: colors.brand }}>
            {t('newRes.unitsCount', { count: selected.length })}
          </Text>
        ) : null
      }>
      {selected.map((id) => {
        const u = data.units.find((x) => x.id === id);
        if (!u) return null;
        const rate = num(rateOf(id));
        return (
          <View key={id} className="gap-2 rounded-2xl p-3" style={{ backgroundColor: tint(colors.brand, 0.07) }}>
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: true }}
                onPress={() => onToggle(id)}
                className="h-7 w-7 items-center justify-center rounded-lg bg-brand">
                <Check size={18} color="#fff" />
              </Pressable>
              <View className="flex-1">
                <Text weight="bold" className="text-base">
                  {u.code}
                </Text>
                <Text className="text-xs text-muted">{typeName(u.typeId, u.type)}</Text>
              </View>
              <View className="w-32 gap-0.5">
                <Text className="text-[11px] text-muted">{monthly ? t('newRes.perMonth') : t('newRes.perNight')}</Text>
                <NumberInput value={rateOf(id)} onChange={(v) => onRate(id, v)} />
              </View>
            </View>
            {rate > 0 ? (
              <Text className="text-xs text-muted">
                {t('newRes.lineTotal', { period, total: formatRials(round3(rate * period), language) })}
              </Text>
            ) : null}
            {!monthly && u.rate !== null && u.minRate !== null ? (
              <Text className="text-xs text-muted">
                {t('newRes.suggested', { rate: formatRials(u.rate, language), min: formatRials(u.minRate, language) })}
              </Text>
            ) : null}
            {!monthly && u.minRate !== null && rate > 0 && rate < u.minRate ? (
              <Warning text={t('newRes.belowMin', { min: formatRials(u.minRate, language) })} />
            ) : null}
          </View>
        );
      })}
      {selected.length > 0 && total > 0 ? (
        <View className="flex-row items-center justify-between px-1">
          <Text weight="semibold" className="text-sm text-muted">
            {t('newRes.total')}
          </Text>
          <Text weight="bold" className="text-lg">
            {formatRials(round3(total), language)}
          </Text>
        </View>
      ) : null}

      {data.units.length === 0 ? (
        <Text className="text-sm text-muted">{t('newRes.noFreeUnits')}</Text>
      ) : (
        <>
          {types.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Chip label={t('newRes.allTypes')} selected={!typeId} onPress={() => onType(null)} />
              {types.map(([id, name]) => (
                <Chip key={id} label={typeName(id, name)} selected={typeId === id} onPress={() => onType(typeId === id ? null : id)} />
              ))}
            </ScrollView>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            {list.map((u) => (
              <Pressable
                key={u.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: false }}
                onPress={() => onToggle(u.id)}
                className="min-w-[30%] flex-1 gap-0.5 rounded-xl border border-border bg-surface px-3 py-2 active:bg-brand-50">
                <Text weight="semibold" className="text-sm">
                  {u.code}
                </Text>
                <Text className="text-[11px] text-muted" numberOfLines={1}>
                  {typeName(u.typeId, u.type)}
                  {!monthly && u.rate !== null ? ` · ${formatRials(u.rate, language)}` : ''}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </Section>
  );
}

function NumberInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const language = useLanguage();
  return (
    <TextInput
      value={value}
      onChangeText={(v) => onChange(v.replace(/[^0-9٠-٩.,]/g, ''))}
      keyboardType="decimal-pad"
      placeholder={placeholder}
      placeholderTextColor={colors.faint}
      className="min-h-11 rounded-xl border border-border bg-surface px-3 text-base text-ink focus:border-brand"
      style={{ fontFamily: fontFamily(language, 'semibold'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
    />
  );
}

function SelectBox({ value, muted, onPress }: { value: string; muted: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-4 active:bg-brand-50">
      <Text className={`flex-1 text-base ${muted ? 'text-muted' : ''}`} numberOfLines={1}>
        {value}
      </Text>
      <ChevronDown size={18} color={colors.faint} />
    </Pressable>
  );
}

/** Country code button + local number, as NetSuite keeps WhatsApp numbers. */
function PhoneField({
  label,
  countryName,
  value,
  onChange,
  onCountry,
}: {
  label?: string;
  countryName: string;
  value: string;
  onChange: (v: string) => void;
  onCountry: () => void;
}) {
  const language = useLanguage();
  const code = /\(\+(\d+)\)/.exec(countryName)?.[1] ?? '';
  return (
    <View className="gap-1.5">
      {label ? (
        <Text weight="medium" className="text-sm text-muted">
          {label}
        </Text>
      ) : null}
      {/* Numbers read left to right in both languages. */}
      <View className="flex-row gap-2" style={{ direction: 'ltr' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={countryName}
          onPress={onCountry}
          className="min-h-12 flex-row items-center gap-1 rounded-xl border border-border bg-surface px-3 active:bg-brand-50">
          <Text weight="semibold" className="text-base">
            {code ? `+${code}` : '—'}
          </Text>
          <ChevronDown size={16} color={colors.faint} />
        </Pressable>
        <TextInput
          value={value}
          onChangeText={(v) => onChange(v.replace(/[^0-9٠-٩ ]/g, ''))}
          keyboardType="phone-pad"
          maxLength={20}
          className="min-h-12 flex-1 rounded-xl border border-border bg-surface px-4 text-base text-ink focus:border-brand"
          style={{ fontFamily: fontFamily(language, 'regular'), textAlign: 'left' }}
        />
      </View>
    </View>
  );
}

function GuestSearch({ onPick }: { onPick: (c: Customer) => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 450);
    return () => clearTimeout(timer);
  }, [text]);
  const query = useCustomerSearch(term);
  const results = term.length >= 2 ? (query.data ?? []).slice(0, 8) : [];

  return (
    <View className="gap-2">
      <View className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
        <Search size={18} color={colors.faint} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t('newRes.searchGuest')}
          placeholderTextColor={colors.faint}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => setTerm(text.trim())}
          className="flex-1 py-3 text-base text-ink"
          style={{ fontFamily: fontFamily(language, 'regular'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
        />
        {term.length >= 2 && query.isFetching ? <ActivityIndicator color={colors.brand} /> : null}
      </View>
      {term.length >= 2 && !query.isFetching && results.length === 0 ? (
        <Text className="text-sm text-muted">{t('reception.noCustomers')}</Text>
      ) : null}
      {results.map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="button"
          onPress={() => onPick(c)}
          className="flex-row items-center gap-3 rounded-xl bg-background p-3 active:opacity-70">
          <Avatar name={c.name} size={36} />
          <View className="flex-1 gap-0.5">
            <Text weight="semibold" className="text-sm" numberOfLines={1}>
              {c.name}
            </Text>
            <Text className="text-xs text-muted" numberOfLines={1}>
              {[c.phone, c.idPassport].filter(Boolean).join(' · ') || c.number}
            </Text>
          </View>
          {c.blacklisted ? (
            <Text weight="semibold" className="text-xs text-red-700">
              {t('reception.blacklisted')}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

function PickedGuestCard({ guest, onChange }: { guest: PickedGuest; onChange: () => void }) {
  const { t } = useTranslation();
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-3 rounded-xl p-3" style={{ backgroundColor: tint(colors.brand, 0.07) }}>
        <Avatar name={guest.name} size={40} />
        <View className="flex-1 gap-0.5">
          <Text weight="bold" className="text-base" numberOfLines={1}>
            {guest.name}
          </Text>
          {guest.detail ? (
            <Text className="text-xs text-muted" numberOfLines={1}>
              {guest.detail}
            </Text>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" onPress={onChange} hitSlop={8} className="px-2 py-1 active:opacity-60">
          <Text weight="semibold" className="text-sm text-brand underline">
            {t('newRes.change')}
          </Text>
        </Pressable>
      </View>
      {guest.blacklisted ? <Warning text={t('newRes.blacklistedGuest')} /> : null}
    </View>
  );
}

/** What NetSuite will save, as its checks worked it out; "Create" saves it. */
function ReviewSheet({
  review,
  data,
  options,
  busy,
  onClose,
  onCreate,
  language,
}: {
  review: { result: NewReservationResult; input: NewReservationInput; guest: NewGuestInput | null } | null;
  data: NewReservationForm | undefined;
  options: NewReservationForm['options'] | undefined;
  busy: boolean;
  onClose: () => void;
  onCreate: () => void;
  language: 'en' | 'ar';
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  if (!review || !data || !options) return null;
  const { result: r, input } = review;
  const name = (list: SheetOption[], id?: string) => list.find((o) => o.id === id)?.name ?? null;
  const building = data.buildings.find((b) => b.id === input.building);
  const monthly = r.cycle === 'MONTHLY';
  const rows: [string, string][] = [
    [t('newRes.guest'), review.guest ? review.guest.name : (r.guestName ?? '—')],
    [t('newRes.stay'), `${formatDay(input.from, language)} → ${formatDay(input.to, language)}`],
    [
      monthly ? t('newRes.monthly') : t('newRes.daily'),
      monthly ? t('newRes.period_monthly', { count: r.period }) : t('newRes.period_daily', { count: r.period }),
    ],
    [t('newRes.source'), name(options.sources, input.source) ?? '—'],
  ];
  if (building) rows.splice(1, 0, [t('reception.building'), language === 'ar' ? building.nameAr ?? building.nameEn : building.nameEn]);
  if (input.salesChannel) {
    const c =
      r.commissionPercent !== null ? `${r.commissionPercent}%` : r.commissionAmount !== null ? formatRials(r.commissionAmount, language) : '';
    rows.push([t('newRes.salesChannel'), [name(options.salesChannels, input.salesChannel), c].filter(Boolean).join(' · ')]);
  }
  if (input.brokerId) rows.push([t('newRes.broker'), name(options.brokers, input.brokerId) ?? '—']);
  if (input.refLocal) rows.push([t('newRes.referral'), `+${options.dialCodes.find((d) => d.id === input.refCountry)?.code ?? ''} ${input.refLocal}`]);
  if (input.memo) rows.push([t('newRes.memo'), input.memo]);

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} className="absolute inset-0 bg-black/45" onPress={onClose} />
        <View className="rounded-t-[28px] bg-background" style={{ maxHeight: height * 0.88, paddingBottom: insets.bottom + 12 }}>
          <View className="mt-3 h-1.5 w-12 self-center rounded-full bg-border" />
          <Text weight="bold" className="px-4 pb-2 pt-3 text-xl">
            {t('newRes.reviewTitle')}
          </Text>
          <ScrollView contentContainerClassName="gap-3 px-4 pb-3">
            {review.guest ? (
              <View className="flex-row items-center gap-2 rounded-xl p-3" style={{ backgroundColor: tint(colors.brand, 0.08) }}>
                <UserPlus size={18} color={colors.brand} />
                <Text className="flex-1 text-sm" style={{ color: colors.brand }}>
                  {t('newRes.willCreateGuest', { name: review.guest.name })}
                </Text>
              </View>
            ) : null}
            <View className="gap-2 rounded-2xl bg-surface p-4" style={shadow.card}>
              {rows.map(([k, v]) => (
                <View key={k} className="flex-row gap-3">
                  <Text className="w-28 text-sm text-muted">{k}</Text>
                  <Text weight="semibold" className="flex-1 text-sm">
                    {v}
                  </Text>
                </View>
              ))}
            </View>
            <View className="gap-2 rounded-2xl bg-surface p-4" style={shadow.card}>
              {r.lines.map((l) => (
                <View key={l.unitId} className="flex-row items-center gap-3">
                  <Text weight="bold" className="flex-1 text-base">
                    {l.code}
                  </Text>
                  <Text className="text-sm text-muted">
                    {formatRials(l.rate, language)} × {r.period}
                  </Text>
                  <Text weight="semibold" className="w-24 text-end text-base">
                    {formatRials(l.amount, language)}
                  </Text>
                </View>
              ))}
              <View className="mt-1 flex-row items-center border-t border-border pt-2">
                <Text weight="semibold" className="flex-1 text-base">
                  {t('newRes.total')}
                </Text>
                <Text weight="bold" className="text-xl" style={{ color: colors.brand }}>
                  {formatRials(r.total, language)}
                </Text>
              </View>
            </View>
          </ScrollView>
          <View className="flex-row gap-3 border-t border-border px-4 pt-3">
            <Button className="flex-1" variant="secondary" label={t('newRes.edit')} disabled={busy} onPress={onClose} />
            <Button className="flex-[2]" label={busy ? t('newRes.creating') : t('newRes.create')} loading={busy} onPress={onCreate} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function refusalText(error: unknown, t: T) {
  if (error instanceof ApiError && error.code === 'REJECTED') {
    const [code, ...rest] = error.message.split('|');
    if ((NEW_RES_REFUSALS as readonly string[]).includes(code)) {
      let detail = rest.join('|');
      if (code === 'UNIT_BUSY') detail = detail.split(',').join('، ');
      if (code === 'DUPLICATE_ID') detail = rest[1] ?? '';
      if (code === 'INVALID_REFERRAL') {
        const reasons = ['NO_CUSTOMER', 'MANY_CUSTOMERS', 'SELF', 'REFERRER_EXCLUDED', 'NOT_NEW_GUEST'] as const;
        const reason = reasons.find((r) => r === detail);
        if (reason) detail = t(`newRes.referralReasons.${reason}`);
      }
      return t(`newRes.errors.${code as NewResRefusal}`, { detail });
    }
  }
  if (error instanceof ApiError) return t(`errors.${error.code}`, { defaultValue: error.message });
  return error instanceof Error ? error.message : String(error);
}
