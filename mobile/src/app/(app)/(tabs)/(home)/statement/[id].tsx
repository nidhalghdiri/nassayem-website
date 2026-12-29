import { router, Stack, useLocalSearchParams } from 'expo-router';
import { CalendarRange, ChevronRight, Info, Printer, ScrollText, Send } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, I18nManager, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { buildingLabel } from '@shared/buildingLabel';

import { Chip } from '@/components/reception/building-picker';
import { DateRangeSheet } from '@/components/reception/date-range-sheet';
import { PrintUnavailableError, printStatement, shareStatement } from '@/components/reception/statement-pdf';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { Statement, StatementRow } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { addDaysIso, formatDay, formatMoney, localToday } from '@/lib/reception/labels';
import { useStatement } from '@/lib/reception/queries';
import { colors, shadow } from '@/lib/theme';

type Preset = 'all' | 'month' | '3months' | 'year' | 'custom';
type Period = { preset: Preset; from: string | null; to: string | null };

function presetPeriod(preset: Exclude<Preset, 'custom'>, today: string): Period {
  if (preset === 'all') return { preset, from: null, to: null };
  if (preset === 'month') return { preset, from: `${today.slice(0, 8)}01`, to: today };
  if (preset === 'year') return { preset, from: `${today.slice(0, 4)}-01-01`, to: today };
  // Last 3 months: the same day three months back.
  const [y, m, d] = today.split('-').map(Number);
  const back = new Date(Date.UTC(y, m - 4, d));
  return { preset, from: addDaysIso(back.toISOString().slice(0, 10), 1), to: today };
}

/** كشف حساب — a customer's transactions with a running balance, to print or send. */
export default function StatementScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const today = localToday();

  const [period, setPeriod] = useState<Period>({ preset: 'all', from: null, to: null });
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<'print' | 'send' | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const query = useStatement(id, period, buildingId);
  const data = query.data;

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } finally {
      setRefreshing(false);
    }
  }

  // The building the statement covers: the tab picked, or the only building
  // the customer's rows come from (a receptionist's own building).
  const onlyBuilding =
    data && data.buildings.length === 1 && data.rows.every((r) => r.building?.id === data.buildings[0].id)
      ? data.buildings[0]
      : null;
  const scope = data?.buildingId ? data.buildings.find((b) => b.id === data.buildingId) : onlyBuilding;
  const printInfo = { scope: scope ? buildingLabel(scope, false) : null };

  async function run(kind: 'print' | 'send') {
    if (!data) return;
    setBusy(kind);
    try {
      if (kind === 'print') await printStatement(data, printInfo);
      else if (!(await shareStatement(data, printInfo, t('features.statement.title')))) Alert.alert(t('statement.noShare'));
    } catch (e) {
      // Closing the print screen without printing is not an error.
      if (e instanceof PrintUnavailableError) Alert.alert(t('statement.updateApp'));
      else if (!/cancel/i.test(String(e))) Alert.alert(t('statement.pdfError'));
    } finally {
      setBusy(null);
    }
  }

  const presets: { key: Exclude<Preset, 'custom'>; label: string }[] = [
    { key: 'all', label: t('statement.allTime') },
    { key: 'month', label: t('statement.thisMonth') },
    { key: '3months', label: t('statement.last3Months') },
    { key: 'year', label: t('statement.thisYear') },
  ];
  const customLabel =
    period.preset === 'custom' && period.from && period.to
      ? `${formatDay(period.from, language, false)} – ${formatDay(period.to, language)}`
      : t('statement.custom');

  return (
    <>
      <Stack.Screen options={{ title: t('features.statement.title') }} />
      <View className="flex-1 bg-background">
        {query.isPending ? (
          <LoadingState />
        ) : query.isError && !data ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : data ? (
          <Screen refreshing={refreshing} onRefresh={refresh}>
            <Card className="gap-1">
              <Text weight="bold" className="text-lg" numberOfLines={2}>
                {data.customer.name}
              </Text>
              <Text className="text-sm text-muted">
                {[data.customer.number, data.customer.phone].filter(Boolean).join(' · ')}
              </Text>
            </Card>

            {data.buildings.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                <Chip label={t('target.allBuildings')} selected={buildingId === null} onPress={() => setBuildingId(null)} />
                {data.buildings.map((b) => (
                  <Chip
                    key={b.id}
                    label={buildingLabel(b, language === 'en')}
                    selected={buildingId === b.id}
                    onPress={() => setBuildingId(b.id)}
                  />
                ))}
              </ScrollView>
            ) : null}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
              {presets.map((p) => (
                <Chip
                  key={p.key}
                  label={p.label}
                  selected={period.preset === p.key}
                  onPress={() => setPeriod(presetPeriod(p.key, today))}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: period.preset === 'custom' }}
                onPress={() => setPicking(true)}
                className={`min-h-9 flex-row items-center gap-1.5 rounded-full border px-4 ${
                  period.preset === 'custom' ? 'border-brand bg-brand' : 'border-border bg-surface active:bg-brand-50'
                }`}>
                <CalendarRange size={15} color={period.preset === 'custom' ? '#fff' : colors.ink} />
                <Text weight="medium" className={`text-sm ${period.preset === 'custom' ? 'text-white' : 'text-ink'}`}>
                  {customLabel}
                </Text>
              </Pressable>
            </ScrollView>

            <Summary data={data} loading={query.isFetching && !refreshing} />

            {data.partial ? (
              <View className="flex-row items-start gap-2 rounded-xl bg-amber-50 p-3">
                <Info size={16} color={colors.warning} style={{ marginTop: 2 }} />
                <Text className="flex-1 text-sm text-amber-800">{t('statement.partial')}</Text>
              </View>
            ) : null}

            <View className="gap-2">
              {data.from ? <OpeningRow date={data.from} amount={data.openingBalance} /> : null}
              {data.rows.length ? (
                data.rows.map((r) => <Row key={r.id} row={r} showBuilding={!data.buildingId && data.buildings.length > 1} />)
              ) : (
                <EmptyState icon={ScrollText} message={t('statement.empty')} />
              )}
            </View>
          </Screen>
        ) : null}

        {data ? (
          <View
            className="flex-row gap-2 border-t border-border bg-surface px-4 pt-3"
            style={{ paddingBottom: insets.bottom + 12 }}>
            <View className="flex-1">
              <Button
                label={t('statement.print')}
                icon={Printer}
                variant="secondary"
                loading={busy === 'print'}
                disabled={busy !== null || query.isFetching}
                onPress={() => run('print')}
              />
            </View>
            <View className="flex-1">
              <Button
                label={t('statement.send')}
                icon={Send}
                loading={busy === 'send'}
                disabled={busy !== null || query.isFetching}
                onPress={() => run('send')}
              />
            </View>
          </View>
        ) : null}
      </View>

      <DateRangeSheet
        visible={picking}
        past
        today={today}
        from={period.from ?? `${today.slice(0, 8)}01`}
        to={period.to ?? today}
        onClose={() => setPicking(false)}
        onApply={(from, to) => {
          setPicking(false);
          setPeriod({ preset: 'custom', from, to });
        }}
      />
    </>
  );
}

function Summary({ data, loading }: { data: Statement; loading: boolean }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const close = data.closingBalance;
  const owes = close > 0.0005;
  const credit = close < -0.0005;
  return (
    <Card className={`gap-3 ${loading ? 'opacity-60' : ''}`}>
      <View className="items-center gap-1">
        <Text className="text-sm text-muted">{owes ? t('statement.owes') : credit ? t('statement.inCredit') : t('statement.settled')}</Text>
        <Text weight="bold" className={`text-3xl ${owes ? 'text-danger' : credit ? 'text-success' : 'text-ink'}`}>
          {formatMoney(Math.abs(close), language)}
        </Text>
        <Text className="text-xs text-faint">{t('statement.count', { count: data.rows.length })}</Text>
      </View>
      <View className="flex-row border-t border-border pt-3">
        <Figure label={t('statement.opening')} value={formatMoney(data.openingBalance, language)} />
        <Figure label={t('statement.totalDebit')} value={formatMoney(data.totalDebit, language)} />
        <Figure label={t('statement.totalCredit')} value={formatMoney(data.totalCredit, language)} />
      </View>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 items-center gap-0.5">
      <Text className="text-xs text-muted">{label}</Text>
      <Text weight="semibold" className="text-sm">
        {value}
      </Text>
    </View>
  );
}

function OpeningRow({ date, amount }: { date: string; amount: number }) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <View className="flex-row items-center justify-between rounded-2xl bg-brand-50 px-4 py-3">
      <View>
        <Text weight="semibold">{t('statement.opening')}</Text>
        <Text className="text-xs text-muted">{formatDay(date, language)}</Text>
      </View>
      <Text weight="bold">{formatMoney(amount, language)}</Text>
    </View>
  );
}

function Row({ row: r, showBuilding }: { row: StatementRow; showBuilding: boolean }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const target =
    r.kind === 'RESERVATION'
      ? () => router.push({ pathname: '/reservations/[id]', params: { id: r.id } })
      : r.kind === 'PAYMENT'
        ? () => router.push({ pathname: '/payments/[id]', params: { id: r.id } })
        : undefined;
  const isDebit = r.debit > 0;
  const building = r.building ? buildingLabel(r.building, language === 'en') : r.buildingName;

  return (
    <Pressable
      accessibilityRole={target ? 'button' : undefined}
      disabled={!target}
      onPress={target}
      className="gap-2 rounded-2xl bg-surface p-3.5 active:opacity-80"
      style={shadow.card}>
      <View className="flex-row items-start gap-3">
        <View className="flex-1 gap-0.5">
          <View className="flex-row items-center gap-2">
            <Text weight="semibold" className="text-base">
              {t(`statement.kind.${r.kind}`)}
            </Text>
            {r.number ? <Text className="text-xs text-brand">{r.number}</Text> : null}
          </View>
          <Text className="text-xs text-muted">
            {[formatDay(r.date, language), showBuilding ? building : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View className="items-end gap-0.5">
          <Text weight="bold" className={`text-base ${isDebit ? 'text-danger' : 'text-success'}`}>
            {isDebit ? '+' : '−'}
            {formatMoney(isDebit ? r.debit : r.credit, language)}
          </Text>
          <Text className="text-xs text-muted">
            {t('statement.balance')}: {formatMoney(r.balance, language)}
          </Text>
        </View>
        {target ? (
          <ChevronRight
            size={16}
            color={colors.faint}
            style={{ marginTop: 4, transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] }}
          />
        ) : null}
      </View>
      {r.unit || r.memo ? (
        <View className="gap-0.5 border-t border-border pt-2">
          {r.unit ? (
            <Text className="text-sm">
              {r.unit}
              {r.startDate && r.endDate
                ? ` · ${formatDay(r.startDate, language, false)} – ${formatDay(r.endDate, language)}`
                : ''}
            </Text>
          ) : null}
          {r.memo ? (
            <Text className="text-xs text-muted" numberOfLines={2}>
              {r.memo}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}
