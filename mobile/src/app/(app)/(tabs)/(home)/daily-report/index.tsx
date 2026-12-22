import { Stack } from 'expo-router';
import {
  Banknote,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  ReceiptText,
  TriangleAlert,
} from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, View } from 'react-native';

import { BuildingPicker } from '@/components/reception/building-picker';
import { Screen } from '@/components/ui/screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { DailyReport } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { daysBetween, formatMoney, formatWeekday } from '@/lib/reception/labels';
import { useDailyReport } from '@/lib/reception/queries';
import { colors, shadow, tint } from '@/lib/theme';

type Report = NonNullable<DailyReport['report']>;

const GREEN = '#15803d';
const RED = '#dc2626';
const AMBER = '#b45309';
const BLUE = '#1d4ed8';

/** التقرير اليومي — one building's cash drawer for one day, live from NetSuite. */
export default function DailyReportScreen() {
  const { t } = useTranslation();
  const [date, setDate] = useState<string | undefined>(undefined);
  const [buildingId, setBuildingId] = useState<string | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const query = useDailyReport(date, buildingId);
  const data = query.data;

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep the last report.
    }
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen options={{ title: t('features.dailyReport.title') }} />
      {!data && query.isPending ? (
        <LoadingState />
      ) : !data && query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : data ? (
        <Screen refreshing={refreshing} onRefresh={refresh}>
          <BuildingPicker buildings={data.buildings} value={data.buildingId} onChange={setBuildingId} />
          <DaySwitcher data={data} loading={query.isFetching && !refreshing} onChange={setDate} />
          {!data.report ? (
            <EmptyState message={t('reception.noBuildings')} />
          ) : !data.report.hasCashAccount ? (
            <EmptyState icon={Banknote} message={t('daily.noCashAccount')} />
          ) : (
            <View className="gap-4" style={{ opacity: query.isFetching && !refreshing ? 0.5 : 1 }}>
              <ApprovalBanner report={data.report} isToday={data.date === data.today} />
              <DrawerCard report={data.report} />
              <IncomeList report={data.report} />
              <ExpenseList report={data.report} />
            </View>
          )}
        </Screen>
      ) : null}
    </>
  );
}

function DaySwitcher({ data, loading, onChange }: { data: DailyReport; loading: boolean; onChange: (d: string) => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const flip = { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] };
  const diff = daysBetween(data.today, data.date);
  const label = diff === 0 ? t('reservations.today') : diff === -1 ? t('reservations.yesterday') : null;

  return (
    <View className="flex-row items-center gap-2">
      <ArrowButton label={t('daily.previousDay')} onPress={() => onChange(data.previous)}>
        <ChevronLeft size={22} color={colors.brand} style={flip} />
      </ArrowButton>
      <View className="flex-1 items-center gap-0.5" style={{ opacity: loading ? 0.5 : 1 }}>
        <Text weight="bold" className="text-lg">
          {label ?? formatWeekday(data.date, language)}
        </Text>
        {label ? <Text className="text-xs text-muted">{formatWeekday(data.date, language)}</Text> : null}
      </View>
      <ArrowButton label={t('daily.nextDay')} disabled={!data.next} onPress={() => data.next && onChange(data.next)}>
        <ChevronRight size={22} color={data.next ? colors.brand : colors.faint} style={flip} />
      </ArrowButton>
    </View>
  );
}

function ArrowButton({
  label,
  disabled,
  onPress,
  children,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      className="h-11 w-11 items-center justify-center rounded-full bg-surface active:opacity-70"
      style={shadow.card}>
      {children}
    </Pressable>
  );
}

/** Approved, still open (today), or waiting for approval. */
function ApprovalBanner({ report, isToday }: { report: Report; isToday: boolean }) {
  const { t } = useTranslation();
  const approved = report.approval;
  const color = approved ? GREEN : isToday ? BLUE : AMBER;
  const Icon = approved ? CheckCircle2 : isToday ? Clock : TriangleAlert;
  const title = approved ? t('daily.approved') : isToday ? t('daily.open') : t('daily.notApproved');
  const detail = approved ? [approved.by, approved.at].filter(Boolean).join(' · ') : null;

  return (
    <View className="flex-row items-center gap-3 rounded-2xl px-4 py-3" style={{ backgroundColor: tint(color, 0.1) }}>
      <Icon size={22} color={color} />
      <View className="flex-1 gap-0.5">
        <Text weight="bold" className="text-base" style={{ color }}>
          {title}
        </Text>
        {detail ? <Text className="text-xs text-muted">{detail}</Text> : null}
      </View>
    </View>
  );
}

/** Opening + cash received − expenses = closing: what should be in the drawer. */
function DrawerCard({ report: r }: { report: Report }) {
  const { t } = useTranslation();
  const language = useLanguage();

  return (
    <View className="gap-3 rounded-3xl bg-surface p-5" style={shadow.raised}>
      <Line label={t('daily.opening')} value={formatMoney(r.openingBalance, language)} />
      <Line label={t('daily.cashIn')} value={`+ ${formatMoney(r.cashIn, language)}`} color={GREEN} />
      <Line label={t('daily.expenses')} value={`− ${formatMoney(r.expensesTotal, language)}`} color={RED} />
      <View className="flex-row items-center justify-between gap-3 border-t border-border pt-3">
        <Text weight="bold" className="text-base">
          {t('daily.closing')}
        </Text>
        <Text weight="bold" className="text-2xl" style={{ color: colors.brand }}>
          {formatMoney(r.closingBalance, language)}
        </Text>
      </View>
      {r.accountBalance !== null ? (
        <View
          className="flex-row items-center gap-2 rounded-xl px-3 py-2"
          style={{ backgroundColor: tint(r.matches ? GREEN : RED, 0.08) }}>
          {r.matches ? <CheckCircle2 size={16} color={GREEN} /> : <TriangleAlert size={16} color={RED} />}
          <Text className="flex-1 text-xs" style={{ color: r.matches ? GREEN : RED }}>
            {r.matches
              ? t('daily.matches')
              : t('daily.mismatch', {
                  balance: formatMoney(r.accountBalance, language),
                  diff: formatMoney(r.accountBalance - (r.closingBalance ?? 0), language),
                })}
          </Text>
        </View>
      ) : null}
      {r.bankIn > 0 ? (
        <Text className="text-xs text-muted">{t('daily.bankNote', { amount: formatMoney(r.bankIn, language) })}</Text>
      ) : null}
    </View>
  );
}

function Line({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="text-sm text-muted">{label}</Text>
      <Text weight="semibold" className="text-base" style={color ? { color } : undefined}>
        {value}
      </Text>
    </View>
  );
}

function ListTitle({ title, count, total }: { title: string; count: number; total: string }) {
  return (
    <View className="flex-row items-center justify-between gap-2 pt-1">
      <Text weight="bold" className="text-base">
        {title} <Text className="text-sm text-muted">· {count}</Text>
      </Text>
      <Text weight="semibold" className="text-sm text-muted">
        {total}
      </Text>
    </View>
  );
}

function IncomeList({ report: r }: { report: Report }) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <View className="gap-2.5">
      <ListTitle
        title={t('daily.received')}
        count={r.income.length}
        total={formatMoney(Math.round((r.cashIn + r.bankIn) * 1000) / 1000, language)}
      />
      {r.income.length === 0 ? (
        <Text className="text-sm text-muted">{t('daily.noIncome')}</Text>
      ) : (
        r.income.map((x) => {
          const cash = x.kind === 'CASH';
          const color = cash ? GREEN : BLUE;
          const Icon = cash ? Banknote : CreditCard;
          return (
            <View key={x.id} className="flex-row items-center gap-3 rounded-2xl bg-surface p-3" style={shadow.card}>
              <View className="h-10 w-10 items-center justify-center rounded-xl" style={{ backgroundColor: tint(color, 0.1) }}>
                <Icon size={19} color={color} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text weight="semibold" className="text-sm" numberOfLines={1}>
                  {x.guest ?? '—'}
                </Text>
                <Text className="text-xs text-faint" numberOfLines={1}>
                  {[x.ref, cash ? t('daily.cash') : x.kind === 'BOOKING' ? t('daily.booking') : t('daily.card')]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {x.receiptMissing ? (
                  <Text weight="semibold" className="text-xs" style={{ color: RED }}>
                    {t('daily.receiptMissing')}
                  </Text>
                ) : null}
              </View>
              <Text weight="bold" className="text-base">
                {formatMoney(x.amount, language)}
              </Text>
            </View>
          );
        })
      )}
    </View>
  );
}

function ExpenseList({ report: r }: { report: Report }) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <View className="gap-2.5">
      <ListTitle title={t('daily.expenses')} count={r.expenses.length} total={formatMoney(r.expensesTotal, language)} />
      {r.expenses.length === 0 ? (
        <Text className="text-sm text-muted">{t('daily.noExpenses')}</Text>
      ) : (
        r.expenses.map((x) => (
          <View key={x.id} className="flex-row items-center gap-3 rounded-2xl bg-surface p-3" style={shadow.card}>
            <View className="h-10 w-10 items-center justify-center rounded-xl" style={{ backgroundColor: tint(RED, 0.1) }}>
              <ReceiptText size={19} color={RED} />
            </View>
            <View className="flex-1 gap-0.5">
              <Text weight="semibold" className="text-sm" numberOfLines={2}>
                {x.memo ?? x.vendor ?? '—'}
              </Text>
              <Text className="text-xs text-faint" numberOfLines={1}>
                {[x.ref, x.status].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Text weight="bold" className="text-base" style={{ color: RED }}>
              {formatMoney(x.amount, language)}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}
