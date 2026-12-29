import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ArrowRight, BedDouble, HandCoins, MessageCircle, Phone, ShieldAlert, UserRound } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Linking, Pressable, View } from 'react-native';

import { buildingLabel } from '@shared/buildingLabel';

import { ReservationActionsSection } from '@/components/reception/reservation-actions';
import { InfoRow } from '@/components/reception/reservation-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { ReservationDetail } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import {
  daysBetween,
  formatDay,
  formatMoney,
  formatWeekday,
  formatWeekdayName,
  RESERVATION_STATUS,
  reservationStatusLabel,
  whatsappUrl,
} from '@/lib/reception/labels';
import { useReservation } from '@/lib/reception/queries';
import { colors, tint } from '@/lib/theme';

export default function ReservationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useReservation(id);
  const [refreshing, setRefreshing] = useState(false);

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
      <Stack.Screen options={{ title: query.data?.reservation.ref ?? '' }} />
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <Screen refreshing={refreshing} onRefresh={refresh}>
          <ReservationBody data={query.data} />
        </Screen>
      )}
    </>
  );
}

function ReservationBody({ data }: { data: ReservationDetail }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { reservation: r, customer } = data;
  const status = RESERVATION_STATUS[r.status];
  const nights = r.startDate && r.endDate ? daysBetween(r.startDate, r.endDate) : null;
  const units = r.lines.filter((l) => l.unitCode);
  const wa = customer?.phone ? whatsappUrl(customer.phone) : null;
  const owes = (customer?.balance ?? 0) > 0;
  const flip = { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] };

  return (
    <>
      {/* Guest, status and the stay at a glance */}
      <Card className="gap-4">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1 gap-1">
            <Text weight="bold" className="text-xl">
              {r.guestName ?? '—'}
            </Text>
            <Text className="text-sm text-muted">
              {[r.ref, buildingLabel(r.building, language === 'en')].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Badge label={reservationStatusLabel(r.status, language)} className={status.badge} />
        </View>

        <View className="flex-row items-stretch gap-2">
          <DateBox label={t('reception.checkIn')} iso={r.startDate} color="#0891b2" />
          <View className="items-center justify-center gap-1 px-1">
            <ArrowRight size={18} color={colors.faint} style={flip} />
            {nights !== null ? (
              <Text weight="semibold" className="text-xs text-muted">
                {t('reception.nights', { count: nights })}
              </Text>
            ) : null}
          </View>
          <DateBox label={t('reception.checkOut')} iso={r.endDate} color="#7c3aed" />
        </View>

        {units.length ? (
          <View className="flex-row flex-wrap gap-2">
            {units.map((l, i) => (
              <Pressable
                key={`${l.unitId}-${i}`}
                accessibilityRole="button"
                disabled={!l.unitId}
                onPress={() => l.unitId && router.push({ pathname: '/units/[id]', params: { id: l.unitId } })}
                className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5 active:opacity-70"
                style={{ backgroundColor: tint(colors.brand, 0.1) }}>
                <BedDouble size={15} color={colors.brand} />
                <Text weight="semibold" className="text-sm" style={{ color: colors.brand }}>
                  {l.unitCode}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Card>

      <ReservationActionsSection data={data} />

      {r.customerId && r.status !== 'CANCELLED' ? (
        <Button
          variant="secondary"
          icon={HandCoins}
          label={t('newPay.take')}
          onPress={() =>
            router.push({
              pathname: '/payments/new',
              params: {
                customer: r.customerId!,
                customerName: r.guestName ?? '',
                building: r.building.id,
                reservation: r.id,
                reservationRef: r.ref ?? '',
              },
            })
          }
        />
      ) : null}

      {/* Guest contact and money owed */}
      <Section title={t('reservations.guest')}>
        {customer?.blacklisted ? (
          <View className="flex-row items-center gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: tint('#dc2626', 0.1) }}>
            <ShieldAlert size={18} color="#dc2626" />
            <Text weight="semibold" className="text-sm" style={{ color: '#dc2626' }}>
              {t('reception.blacklisted')}
            </Text>
          </View>
        ) : null}
        <View className="gap-2">
          <InfoRow label={t('reception.phone')} value={customer?.phone} />
          <InfoRow label={t('reception.idPassport')} value={customer?.idPassport} />
          <InfoRow label={t('reception.nationality')} value={customer?.nationality} />
          <View className="flex-row justify-between gap-4">
            <Text className="text-sm text-muted">{t('reception.balance')}</Text>
            <Text weight="bold" className={`text-sm ${owes ? 'text-danger' : 'text-ink'}`}>
              {formatMoney(customer?.balance ?? null, language)}
            </Text>
          </View>
        </View>
        <View className="flex-row gap-2">
          {customer?.phone ? (
            <View className="flex-1">
              <Button label={t('reception.call')} icon={Phone} variant="secondary" onPress={() => Linking.openURL(`tel:${customer.phone}`)} />
            </View>
          ) : null}
          {wa ? (
            <View className="flex-1">
              <Button label={t('reception.whatsapp')} icon={MessageCircle} variant="secondary" onPress={() => Linking.openURL(wa)} />
            </View>
          ) : null}
        </View>
        {r.customerId ? (
          <Button
            label={t('reception.viewCustomer')}
            icon={UserRound}
            variant="ghost"
            onPress={() => router.push({ pathname: '/customers/[id]', params: { id: r.customerId! } })}
          />
        ) : null}
      </Section>

      {/* Price */}
      <Section title={t('reservations.amounts')}>
        <View className="gap-2">
          {units.length > 1
            ? units.map((l, i) => <InfoRow key={`${l.unitId}-${i}`} label={l.unitCode ?? '—'} value={formatMoney(l.amount, language)} />)
            : null}
          <InfoRow label={t('reservations.cycle')} value={cycleLabel(r.cycle, r.period, t)} />
          <View className="flex-row justify-between gap-4 border-t border-border pt-2">
            <Text weight="semibold" className="text-sm">
              {t('reservations.total')}
            </Text>
            <Text weight="bold" className="text-base">
              {formatMoney(r.total, language)}
            </Text>
          </View>
        </View>
      </Section>

      {/* Booking details */}
      <Section title={t('reservations.details')}>
        <View className="gap-2">
          <InfoRow label={t('reservations.reference')} value={r.ref} />
          <InfoRow label={t('reservations.created')} value={r.createdAt ? formatWeekday(r.createdAt, language) : null} />
          <InfoRow label={t('reservations.salesPerson')} value={r.salesPerson} />
          {r.broker ? <InfoRow label={t('reservations.broker')} value={r.broker} /> : null}
          {r.commissionAmount ? <InfoRow label={t('reservations.commission')} value={formatMoney(r.commissionAmount, language)} /> : null}
          {r.startDate ? <InfoRow label={t('reception.checkIn')} value={formatDay(r.startDate, language)} /> : null}
          {r.endDate ? <InfoRow label={t('reception.checkOut')} value={formatDay(r.endDate, language)} /> : null}
        </View>
        {r.note ? (
          <View className="gap-1 border-t border-border pt-3">
            <Text weight="semibold" className="text-sm text-muted">
              {t('reservations.note')}
            </Text>
            <Text>{r.note}</Text>
          </View>
        ) : null}
      </Section>
    </>
  );
}

function DateBox({ label, iso, color }: { label: string; iso: string | null; color: string }) {
  const language = useLanguage();
  return (
    <View className="flex-1 gap-0.5 rounded-2xl px-3 py-2.5" style={{ backgroundColor: tint(color, 0.08) }}>
      <Text weight="semibold" className="text-xs" style={{ color }}>
        {label}
      </Text>
      <Text weight="bold" className="text-base" numberOfLines={1}>
        {iso ? formatDay(iso, language) : '—'}
      </Text>
      {iso ? (
        <Text className="text-xs text-muted" numberOfLines={1}>
          {formatWeekdayName(iso, language)}
        </Text>
      ) : null}
    </View>
  );
}

function cycleLabel(cycle: string | null, period: number | null, t: ReturnType<typeof useTranslation>['t']): string | null {
  if (!cycle) return null;
  const monthly = /month/i.test(cycle) || cycle.includes('شهر');
  const name = monthly ? t('reservations.monthly') : /da(il)?y/i.test(cycle) || cycle.includes('يوم') ? t('reservations.daily') : cycle;
  return monthly && period ? `${name} · ${t('reservations.months', { count: period })}` : name;
}
