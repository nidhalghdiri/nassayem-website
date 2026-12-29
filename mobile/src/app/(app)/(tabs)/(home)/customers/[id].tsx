import { router, Stack, useLocalSearchParams } from 'expo-router';
import { MessageCircle, Phone, ScrollText, ShieldAlert } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { InfoRow, ReservationRow } from '@/components/reception/reservation-row';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { CustomerDetail } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatMoney, whatsappUrl } from '@/lib/reception/labels';
import { useCustomer } from '@/lib/reception/queries';
import { colors } from '@/lib/theme';

export default function CustomerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useCustomer(id);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await query.refetch();
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen options={{ title: query.data?.customer.number ?? '' }} />
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <Screen refreshing={refreshing} onRefresh={refresh}>
          <CustomerBody data={query.data} />
        </Screen>
      )}
    </>
  );
}

function CustomerBody({ data }: { data: CustomerDetail }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { customer: c, reservations } = data;
  const wa = c.phone ? whatsappUrl(c.phone) : null;
  const owes = (c.balance ?? 0) > 0;

  return (
    <>
      <Card className="items-center gap-3">
        <Avatar name={c.name} size={64} />
        <Text weight="bold" className="text-center text-xl">
          {c.name}
        </Text>
        {c.phone ? (
          <View className="w-full flex-row gap-2">
            <View className="flex-1">
              <Button label={t('reception.call')} icon={Phone} variant="secondary" onPress={() => Linking.openURL(`tel:${c.phone}`)} />
            </View>
            {wa ? (
              <View className="flex-1">
                <Button label={t('reception.whatsapp')} icon={MessageCircle} variant="secondary" onPress={() => Linking.openURL(wa)} />
              </View>
            ) : null}
          </View>
        ) : null}
      </Card>

      {c.blacklisted ? (
        <Card className="flex-row items-start gap-3 border border-danger/30 bg-red-50">
          <ShieldAlert size={22} color={colors.danger} />
          <View className="flex-1 gap-1">
            <Text weight="bold" className="text-danger">
              {t('reception.blacklisted')}
            </Text>
            {c.blacklistReason ? <Text className="text-sm text-ink">{c.blacklistReason}</Text> : null}
          </View>
        </Card>
      ) : null}

      <Card className="gap-2">
        <InfoRow label={t('reception.phone')} value={c.phone} />
        <InfoRow label={t('reception.idPassport')} value={c.idPassport} />
        <InfoRow label={t('reception.nationality')} value={c.nationality} />
        <InfoRow label={t('reception.email')} value={c.email} />
        <InfoRow label={t('reception.customerNumber')} value={c.number} />
        <View className="flex-row justify-between gap-4 border-t border-border pt-2">
          <Text className="text-sm text-muted">{t('reception.balance')}</Text>
          <Text weight="bold" className={`text-sm ${owes ? 'text-danger' : 'text-ink'}`}>
            {formatMoney(c.balance, language)}
          </Text>
        </View>
        {c.cashbackBalance ? <InfoRow label={t('reception.cashback')} value={formatMoney(c.cashbackBalance, language)} /> : null}
      </Card>

      <Button
        label={t('features.statement.title')}
        icon={ScrollText}
        variant="secondary"
        onPress={() => router.push({ pathname: '/statement/[id]', params: { id: c.id } })}
      />

      <Section title={`${t('reception.reservations')} (${reservations.length})`}>
        {reservations.length ? (
          reservations.map((r) => (
            <ReservationRow
              key={r.id}
              reservation={r}
              show="unit"
              onPress={() => router.push({ pathname: '/reservations/[id]', params: { id: r.id } })}
            />
          ))
        ) : (
          <Text className="text-sm text-muted">{t('reception.noReservations')}</Text>
        )}
      </Section>
    </>
  );
}
