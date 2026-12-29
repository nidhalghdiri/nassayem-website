import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Banknote, Camera, Check, ChevronDown, CreditCard, Landmark, TriangleAlert, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, I18nManager, Modal, Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BuildingPicker } from '@/components/reception/building-picker';
import { GuestSearch } from '@/components/reception/guest-search';
import { OptionSheet } from '@/components/reception/option-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { ApiError } from '@/lib/api/client';
import {
  PAYMENT_REFUSALS,
  type NewPaymentInput,
  type PaymentForm,
  type PaymentMethodId,
  type PaymentRefusal,
  type PaymentResult,
} from '@/lib/api/reception';
import { fontFamily } from '@/lib/fonts';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatDay, formatRials } from '@/lib/reception/labels';
import { useCheckPayment, useCreatePayment, usePaymentForm } from '@/lib/reception/queries';
import { colors, shadow, tint } from '@/lib/theme';

type T = ReturnType<typeof useTranslation>['t'];
type Photo = { uri: string; width: number; height: number };
type Guest = { id: string; name: string; detail: string | null };

const METHOD_ICON: Record<PaymentMethodId, LucideIcon> = { '1': Banknote, '7': CreditCard, '8': Landmark };
const KIND: Record<PaymentMethodId, 'CASH' | 'CARD' | 'TRANSFER'> = { '1': 'CASH', '7': 'CARD', '8': 'TRANSFER' };

const num = (s: string) => {
  const n = Number(s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

/**
 * استلام دفعة — a customer payment saved in NetSuite as reception's payment
 * form: the account follows the building and method, the memo follows
 * "قبض … - حركة رقم … - بتاريخ … - …", and the money pays the guest's open
 * contracts from the oldest (the rest stays as credit). Card and transfer
 * need the transaction number; the slip photo is optional for now. Opened from a reservation
 * (guest, building and reservation filled in) or the + on Payments.
 */
export default function NewPaymentScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const params = useLocalSearchParams<{
    customer?: string;
    customerName?: string;
    building?: string;
    reservation?: string;
    reservationRef?: string;
  }>();
  const [guest, setGuest] = useState<Guest | null>(
    params.customer ? { id: params.customer, name: params.customerName ?? params.customer, detail: params.reservationRef ?? null } : null,
  );
  // Payment for one reservation (from its screen) until the guest is changed.
  const reservationId = guest && guest.id === params.customer ? params.reservation : undefined;
  const [buildingId, setBuildingId] = useState<string | undefined>(params.building);
  const [method, setMethod] = useState<PaymentMethodId>('1');
  const [amount, setAmount] = useState('');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [slip, setSlip] = useState<Photo | null>(null);
  // Picked account per "building|method"; none = the suggested (first) one.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [accountSheet, setAccountSheet] = useState(false);
  const [review, setReview] = useState<{ result: PaymentResult; input: NewPaymentInput } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const query = usePaymentForm({ building: buildingId, customer: guest?.id, reservation: reservationId });
  const data = query.data;
  const check = useCheckPayment();
  const create = useCreatePayment();
  const needsProof = method !== '1';
  const methodSetup = data?.setup?.methods.find((m) => m.id === method);
  const accountKey = `${data?.buildingId ?? ''}|${method}`;
  const accountOptions = methodSetup?.accounts ?? [];
  const account = accountOptions.find((a) => a.id === picked[accountKey]) ?? accountOptions[0] ?? null;
  const blocked = !!data?.setup?.todayApproved;

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep the last data.
    }
    setRefreshing(false);
  }

  function missing(): string[] {
    const out: string[] = [];
    if (!guest) out.push(t('newPay.fix.guest'));
    if (!(num(amount) > 0)) out.push(t('newPay.fix.amount'));
    if (needsProof && ref.trim().length < 3) out.push(t('newPay.fix.ref'));
    return out;
  }

  async function startReview() {
    const gaps = missing();
    if (gaps.length) {
      Alert.alert(t('newPay.review'), gaps.join('\n'));
      return;
    }
    if (!guest || !data?.buildingId) return;
    const input: NewPaymentInput = {
      building: data.buildingId,
      customerId: guest.id,
      amount: Math.round(num(amount) * 1000) / 1000,
      method,
      accountId: account?.id,
      ref: needsProof ? ref.trim() : undefined,
      note: note.trim() || undefined,
      reservationId,
    };
    try {
      setReview({ result: await check.mutateAsync(input), input });
    } catch (error) {
      Alert.alert(refusalText(error, t));
    }
  }

  async function save() {
    if (!review) return;
    try {
      const result = await create.mutateAsync({ input: review.input, slip: needsProof ? slip : null });
      setReview(null);
      const notes = [
        result.existing ? t('newPay.doneExisting', { ref: result.ref ?? '' }) : null,
        result.receiptSaved === false ? `⚠️ ${t('newPay.slipNotSaved')}` : null,
      ].filter(Boolean);
      Alert.alert(t('newPay.doneTitle', { ref: result.ref ?? '' }), notes.join('\n') || undefined);
      if (result.id) router.replace({ pathname: '/payments/[id]', params: { id: result.id } });
      else router.back();
    } catch (error) {
      setReview(null);
      Alert.alert(refusalText(error, t));
    }
  }

  function pickSlip() {
    const keep = (result: ImagePicker.ImagePickerResult) => {
      if (result.canceled || !result.assets[0]) return;
      const { uri, width, height } = result.assets[0];
      setSlip({ uri, width, height });
    };
    Alert.alert(t('newPay.slip'), undefined, [
      {
        text: t('daily.takePhoto'),
        onPress: async () => {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) return Alert.alert(t('daily.cameraDenied'));
          keep(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 }));
        },
      },
      {
        text: t('daily.choosePhoto'),
        onPress: async () => keep(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })),
      },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  }

  return (
    <>
      <Stack.Screen options={{ title: t('newPay.title') }} />
      <Screen refreshing={refreshing} onRefresh={refresh}>
        {!data && query.isPending ? (
          <LoadingState />
        ) : !data && query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : data ? (
          <View className="gap-4" style={{ opacity: query.isFetching && !refreshing ? 0.6 : 1 }}>
            {/* ── Guest ── */}
            <Section title={t('newPay.guest')}>
              {guest ? (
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
                  <Pressable accessibilityRole="button" onPress={() => setGuest(null)} hitSlop={8} className="px-2 py-1 active:opacity-60">
                    <Text weight="semibold" className="text-sm text-brand underline">
                      {t('newRes.change')}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <GuestSearch
                  onPick={(c) =>
                    setGuest({ id: c.id, name: c.name, detail: [c.phone, c.idPassport].filter(Boolean).join(' · ') || c.number })
                  }
                />
              )}
              <BuildingPicker buildings={data.buildings} value={data.buildingId} onChange={setBuildingId} />
            </Section>

            {blocked ? <Warning text={t('newPay.dayApproved')} /> : null}

            {/* ── What is due ── */}
            {data.charges ? <Charges charges={data.charges} forReservation={!!reservationId} onPayAll={(v) => setAmount(String(v))} /> : null}

            {/* ── Payment ── */}
            <Section title={t('newPay.method')}>
              <View className="flex-row gap-2">
                {(['1', '7', '8'] as const).map((m) => {
                  const Icon = METHOD_ICON[m];
                  const selected = m === method;
                  return (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setMethod(m)}
                      className={`flex-1 items-center gap-1 rounded-2xl border-2 py-3 active:opacity-80 ${selected ? 'border-brand bg-brand-50' : 'border-border bg-surface'}`}>
                      <Icon size={22} color={selected ? colors.brand : colors.muted} />
                      <Text weight="semibold" className={`text-sm ${selected ? 'text-brand' : ''}`}>
                        {t(`newPay.methods.${KIND[m]}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {account ? (
                <>
                  <Text weight="medium" className="text-sm text-muted">
                    {t('newPay.account')}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={accountOptions.length < 2}
                    onPress={() => setAccountSheet(true)}
                    className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-4 active:opacity-70">
                    <Text weight="semibold" className="flex-1 text-base" numberOfLines={1}>
                      {account.name}
                    </Text>
                    {accountOptions.length > 1 ? <ChevronDown size={18} color={colors.muted} /> : null}
                  </Pressable>
                  <OptionSheet
                    visible={accountSheet}
                    title={t('newPay.account')}
                    options={accountOptions}
                    value={account.id}
                    onClose={() => setAccountSheet(false)}
                    onPick={(id) => {
                      if (id) setPicked((p) => ({ ...p, [accountKey]: id }));
                      setAccountSheet(false);
                    }}
                  />
                </>
              ) : (
                <Text className="text-xs text-muted">{t('newPay.noAccount')}</Text>
              )}

              <Text weight="medium" className="text-sm text-muted">
                {t('newPay.amount')}
              </Text>
              <TextInput
                value={amount}
                onChangeText={(v) => setAmount(v.replace(/[^0-9٠-٩.,]/g, ''))}
                keyboardType="decimal-pad"
                placeholder="0.000"
                placeholderTextColor={colors.faint}
                className="min-h-14 rounded-xl border border-border bg-surface px-4 text-2xl text-ink focus:border-brand"
                style={{ fontFamily: fontFamily(language, 'bold'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
              />

              {needsProof ? (
                <>
                  <TextField
                    label={t('newPay.ref')}
                    value={ref}
                    onChangeText={(v) => setRef(v.replace(/[^A-Za-z0-9-]/g, ''))}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={30}
                    keyboardType="visible-password"
                  />
                  <Text className="-mt-1 text-xs text-muted">{t('newPay.refHint')}</Text>
                  <Text weight="medium" className="text-sm text-muted">
                    {t('newPay.slip')}
                  </Text>
                  {slip ? (
                    <View className="gap-2">
                      <Image source={{ uri: slip.uri }} style={{ width: '100%', height: 180, borderRadius: 12 }} contentFit="cover" />
                      <Button variant="secondary" label={t('newPay.slipChange')} icon={Camera} onPress={pickSlip} />
                    </View>
                  ) : (
                    <Button variant="secondary" label={t('newPay.slipAdd')} icon={Camera} onPress={pickSlip} />
                  )}
                </>
              ) : null}

              <TextField
                label={t('newPay.note')}
                value={note}
                onChangeText={setNote}
                placeholder={t('newPay.notePlaceholder')}
                maxLength={200}
              />
            </Section>

            <Button
              label={check.isPending ? t('newPay.checking') : t('newPay.review')}
              loading={check.isPending}
              icon={Check}
              disabled={blocked || !account || !data.buildingId}
              onPress={startReview}
            />
          </View>
        ) : null}
      </Screen>

      <ReviewSheet review={review} busy={create.isPending} onClose={() => !create.isPending && setReview(null)} onSave={save} language={language} />
    </>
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

function Charges({
  charges,
  forReservation,
  onPayAll,
}: {
  charges: NonNullable<PaymentForm['charges']>;
  forReservation: boolean;
  onPayAll: (amount: number) => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <Section
      title={forReservation ? t('newPay.chargesFor') : t('newPay.charges')}
      right={
        charges.totalDue > 0 ? (
          <Pressable accessibilityRole="button" onPress={() => onPayAll(charges.totalDue)} hitSlop={8} className="active:opacity-60">
            <Text weight="semibold" className="text-sm text-brand underline">
              {t('newPay.payAll')}
            </Text>
          </Pressable>
        ) : null
      }>
      {charges.list.length === 0 ? (
        <Text className="text-sm text-muted">{t('newPay.noCharges')}</Text>
      ) : (
        <>
          {charges.list.map((c) => (
            <View key={c.contractId} className="flex-row items-center gap-3">
              <View className="flex-1 gap-0.5">
                <Text weight="semibold" className="text-sm">
                  {c.ref ?? c.contractId}
                </Text>
                {c.startDate ? (
                  <Text className="text-xs text-muted">
                    {formatDay(c.startDate, language, false)} → {formatDay(c.endDate, language, false)}
                  </Text>
                ) : null}
              </View>
              <Text weight="semibold" className="text-sm">
                {formatRials(c.due, language)}
              </Text>
            </View>
          ))}
          <View className="flex-row items-center border-t border-border pt-2">
            <Text weight="semibold" className="flex-1 text-base">
              {t('newPay.totalDue')}
            </Text>
            <Text weight="bold" className="text-lg" style={{ color: colors.brand }}>
              {formatRials(charges.totalDue, language)}
            </Text>
          </View>
        </>
      )}
      {charges.otherDue > 0 ? (
        <Text className="text-xs text-muted">{t('newPay.otherDue', { amount: formatRials(charges.otherDue, language) })}</Text>
      ) : null}
    </Section>
  );
}

/** The payment as NetSuite will save it; "Save" saves it. */
function ReviewSheet({
  review,
  busy,
  onClose,
  onSave,
  language,
}: {
  review: { result: PaymentResult; input: NewPaymentInput } | null;
  busy: boolean;
  onClose: () => void;
  onSave: () => void;
  language: 'en' | 'ar';
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  if (!review) return null;
  const r = review.result;
  const rows: [string, string][] = [
    [t('newPay.method'), t(`newPay.methods.${KIND[r.method]}`)],
    [t('newPay.account'), r.account ?? '—'],
    [t('newPay.collectedBy'), r.collectedBy ?? '—'],
    [t('newPay.memo'), r.memo],
  ];

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} className="absolute inset-0 bg-black/45" onPress={onClose} />
        <View className="rounded-t-[28px] bg-background" style={{ maxHeight: height * 0.88, paddingBottom: insets.bottom + 12 }}>
          <View className="mt-3 h-1.5 w-12 self-center rounded-full bg-border" />
          <Text weight="bold" className="px-4 pb-2 pt-3 text-xl">
            {t('newPay.reviewTitle')}
          </Text>
          <ScrollView contentContainerClassName="gap-3 px-4 pb-3">
            <View className="items-center gap-1 rounded-2xl bg-surface p-4" style={shadow.card}>
              <Text weight="bold" className="text-3xl" style={{ color: colors.brand }}>
                {formatRials(r.amount, language)}
              </Text>
              <Text className="text-sm text-muted">{formatDay(r.date, language)}</Text>
            </View>
            <View className="gap-2 rounded-2xl bg-surface p-4" style={shadow.card}>
              {rows.map(([k, v]) => (
                <View key={k} className="flex-row gap-3">
                  <Text className="w-24 text-sm text-muted">{k}</Text>
                  <Text weight="semibold" className="flex-1 text-sm">
                    {v}
                  </Text>
                </View>
              ))}
            </View>
            <View className="gap-2 rounded-2xl bg-surface p-4" style={shadow.card}>
              <Text weight="semibold" className="text-sm text-muted">
                {t('newPay.pays')}
              </Text>
              {r.applied.map((a) => (
                <View key={a.contractId} className="flex-row items-center gap-3">
                  <Text weight="semibold" className="flex-1 text-sm">
                    {a.ref ?? a.contractId}
                  </Text>
                  <Text weight="semibold" className="text-sm">
                    {formatRials(a.amount, language)}
                  </Text>
                </View>
              ))}
              {r.credit > 0 ? (
                <View className="flex-row items-center gap-3">
                  <Text className="flex-1 text-sm text-muted">{t('newPay.credit')}</Text>
                  <Text weight="semibold" className="text-sm">
                    {formatRials(r.credit, language)}
                  </Text>
                </View>
              ) : null}
            </View>
          </ScrollView>
          <View className="flex-row gap-3 border-t border-border px-4 pt-3">
            <Button className="flex-1" variant="secondary" label={t('newRes.edit')} disabled={busy} onPress={onClose} />
            <Button className="flex-[2]" label={busy ? t('newPay.saving') : t('newPay.save')} loading={busy} onPress={onSave} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function refusalText(error: unknown, t: T) {
  if (error instanceof ApiError && error.code === 'REJECTED') {
    const [code, ...rest] = error.message.split('|');
    if ((PAYMENT_REFUSALS as readonly string[]).includes(code)) {
      return t(`newPay.errors.${code as PaymentRefusal}`, { detail: rest.join('|') });
    }
  }
  if (error instanceof ApiError) return t(`errors.${error.code}`, { defaultValue: error.message });
  return error instanceof Error ? error.message : String(error);
}
