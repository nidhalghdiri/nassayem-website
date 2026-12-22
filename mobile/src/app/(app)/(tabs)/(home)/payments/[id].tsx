import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Camera, MessageCircle, Paperclip, Phone, ShieldAlert, TriangleAlert, UserRound } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { buildingLabel } from '@shared/buildingLabel';

import { useReceiptPicker } from '@/components/reception/receipt-picker';
import { InfoRow } from '@/components/reception/reservation-row';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { PaymentDetail } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatDay, formatMoney, formatWeekday, PAYMENT_KIND, whatsappUrl } from '@/lib/reception/labels';
import { usePayment } from '@/lib/reception/queries';
import { tint } from '@/lib/theme';

export default function PaymentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = usePayment(id);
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
      <Stack.Screen options={{ title: query.data?.payment.ref ?? '' }} />
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <Screen refreshing={refreshing} onRefresh={refresh}>
          <PaymentBody data={query.data} upload={query.uploadReceipt.mutateAsync} />
        </Screen>
      )}
    </>
  );
}

type Upload = Parameters<typeof useReceiptPicker>[0];

function PaymentBody({ data, upload }: { data: PaymentDetail; upload: Upload }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { payment: p, customer } = data;
  const meta = PAYMENT_KIND[p.kind];
  const Icon = meta.icon;
  const wa = customer?.phone ? whatsappUrl(customer.phone) : null;
  const owes = (customer?.balance ?? 0) > 0;
  const credit = p.unapplied ?? 0;

  return (
    <>
      {/* Amount, method and guest at a glance */}
      <Card className="items-center gap-2 py-6">
        <View className="h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: tint(meta.color, 0.12) }}>
          <Icon size={28} color={meta.color} />
        </View>
        <Text weight="bold" className="text-3xl" style={{ color: meta.color }}>
          {formatMoney(p.amount, language)}
        </Text>
        <Text weight="semibold" className="text-base">
          {p.customerName ?? '—'}
        </Text>
        <Text className="text-center text-sm text-muted">
          {[p.date ? formatWeekday(p.date, language) : null, meta[language]].filter(Boolean).join(' · ')}
        </Text>
        <Text className="text-center text-xs text-faint">{buildingLabel(p.building, language === 'en')}</Text>
      </Card>

      {/* What it paid for */}
      <Section title={t('payments.paidFor')}>
        {p.note ? <Text weight="semibold">{p.note}</Text> : null}
        {p.applied.length ? (
          <View className="gap-2">
            {p.applied.map((a, i) => (
              <InfoRow
                key={`${a.ref}-${i}`}
                label={[a.ref, a.date ? formatDay(a.date, language, false) : null].filter(Boolean).join(' · ') || '—'}
                value={formatMoney(a.amount, language)}
              />
            ))}
          </View>
        ) : (
          <Text className="text-sm text-muted">{t('payments.notApplied')}</Text>
        )}
        {credit > 0 ? (
          <View className="flex-row justify-between gap-4 border-t border-border pt-2">
            <Text className="text-sm text-muted">{t('payments.credit')}</Text>
            <Text weight="bold" className="text-sm" style={{ color: '#b45309' }}>
              {formatMoney(credit, language)}
            </Text>
          </View>
        ) : null}
      </Section>

      {/* Payment details */}
      <Section title={t('payments.details')}>
        <View className="gap-2">
          <InfoRow label={t('reservations.reference')} value={p.ref} />
          <InfoRow label={t('payments.date')} value={formatDay(p.date, language)} />
          <InfoRow label={t('payments.method')} value={p.method} />
          <InfoRow label={t('payments.account')} value={p.account} />
          {p.txnRef ? <InfoRow label={t('payments.txnRef')} value={p.txnRef} /> : null}
          <InfoRow label={t('payments.collectedBy')} value={p.collectedBy} />
        </View>
        {p.hasReceipt ? (
          <View className="flex-row items-center gap-2">
            <Paperclip size={15} color="#66797a" />
            <Text className="text-sm text-muted">{t('payments.receiptAttached')}</Text>
          </View>
        ) : p.receiptMissing ? (
          <MissingReceipt paymentId={p.id} canAdd={p.canAddReceipt} upload={upload} />
        ) : null}
        {p.memo && p.memo !== p.note ? (
          <View className="gap-1 border-t border-border pt-3">
            <Text weight="semibold" className="text-sm text-muted">
              {t('payments.memo')}
            </Text>
            <Text>{p.memo}</Text>
          </View>
        ) : null}
      </Section>

      {/* Guest contact and what they still owe */}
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
        {p.customerId ? (
          <Button
            label={t('reception.viewCustomer')}
            icon={UserRound}
            variant="ghost"
            onPress={() => router.push({ pathname: '/customers/[id]', params: { id: p.customerId! } })}
          />
        ) : null}
      </Section>
    </>
  );
}

const RED = '#dc2626';

/** Card/bank payment without its slip: same rule as the daily report. */
function MissingReceipt({ paymentId, canAdd, upload }: { paymentId: string; canAdd: boolean; upload: Upload }) {
  const { t } = useTranslation();
  const receipts = useReceiptPicker(upload);
  return (
    <View className="gap-3 rounded-xl p-3" style={{ backgroundColor: tint(RED, 0.08) }}>
      <View className="flex-row items-center gap-2">
        <TriangleAlert size={16} color={RED} />
        <View className="flex-1 gap-0.5">
          <Text weight="semibold" className="text-sm" style={{ color: RED }}>
            {t('daily.receiptMissing')}
          </Text>
          <Text className="text-xs text-muted">{canAdd ? t('payments.receiptNeeded') : t('payments.receiptLocked')}</Text>
        </View>
      </View>
      {canAdd ? (
        <Button
          label={t('daily.addReceipt')}
          icon={Camera}
          variant="danger"
          loading={receipts.uploadingId === paymentId}
          onPress={() => receipts.pick(paymentId)}
        />
      ) : null}
    </View>
  );
}
