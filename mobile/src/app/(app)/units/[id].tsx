import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { buildingLabel } from '@shared/buildingLabel';

import { InfoRow, ReservationRow } from '@/components/reception/reservation-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { Reservation, UnitDetail } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { UNIT_STATUS, unitStatusLabel } from '@/lib/reception/labels';
import { useUnit } from '@/lib/reception/queries';

function openCustomer(r: Reservation) {
  if (r.customerId) router.push({ pathname: '/customers/[id]', params: { id: r.customerId } });
}

function openReservation(r: Reservation) {
  router.push({ pathname: '/reservations/[id]', params: { id: r.id } });
}

export default function UnitDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useUnit(id);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await query.refetch();
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen options={{ title: query.data?.unit.code ?? '' }} />
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <Screen refreshing={refreshing} onRefresh={refresh}>
          <UnitBody data={query.data} />
        </Screen>
      )}
    </>
  );
}

function UnitBody({ data }: { data: UnitDetail }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { unit, current, upcoming, past } = data;
  return (
    <>
      <Card className="gap-3">
        <View className="flex-row items-center justify-between gap-2">
          <Text weight="bold" className="text-2xl">
            {unit.code}
          </Text>
          <Badge label={unitStatusLabel(unit.status, language)} className={UNIT_STATUS[unit.status].badge} />
        </View>
        <View className="gap-2">
          <InfoRow label={t('reception.building')} value={buildingLabel(unit.building, language === 'en')} />
          <InfoRow label={t('reception.unitType')} value={unit.type} />
          {unit.rooms ? <InfoRow label={t('reception.rooms')} value={unit.rooms} /> : null}
          {unit.beds ? <InfoRow label={t('reception.beds')} value={unit.beds} /> : null}
          {unit.baths ? <InfoRow label={t('reception.baths')} value={unit.baths} /> : null}
          {unit.size ? <InfoRow label={t('reception.size')} value={unit.size} /> : null}
        </View>
      </Card>

      <Section title={t('reception.currentGuest')}>
        {current ? (
          <>
            <ReservationRow reservation={current} show="guest" onPress={() => openReservation(current)} />
            {current.customerId ? (
              <Button label={t('reception.viewCustomer')} variant="secondary" onPress={() => openCustomer(current)} />
            ) : null}
          </>
        ) : (
          <Text className="text-sm text-muted">{t('reception.noGuest')}</Text>
        )}
      </Section>

      <Section title={t('reception.upcoming')}>
        {upcoming.length ? (
          upcoming.map((r) => <ReservationRow key={r.id} reservation={r} show="guest" onPress={() => openReservation(r)} />)
        ) : (
          <Text className="text-sm text-muted">{t('reception.none')}</Text>
        )}
      </Section>

      <Section title={t('reception.pastStays')}>
        {past.length ? (
          past.map((r) => <ReservationRow key={r.id} reservation={r} show="guest" onPress={() => openReservation(r)} />)
        ) : (
          <Text className="text-sm text-muted">{t('reception.none')}</Text>
        )}
      </Section>
    </>
  );
}
