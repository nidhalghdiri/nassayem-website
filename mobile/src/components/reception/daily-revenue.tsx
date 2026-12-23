import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { ErrorState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { DailyRevenue } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { colors, shadow, tint } from '@/lib/theme';

const BAR = '#2980b9';
const TODAY = '#f59e0b';
const TARGET = '#e67e22';

const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

/** Colour for how much of the target is reached (same scale as the target screen). */
function tone(percent: number): string {
  if (percent >= 100) return '#15803d';
  if (percent >= 75) return '#2a7475';
  if (percent >= 50) return '#d97706';
  return '#dc2626';
}

function useNumber() {
  const language = useLanguage();
  const f = new Intl.NumberFormat(language === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { maximumFractionDigits: 0 });
  return (n: number) => f.format(Math.round(n));
}

/**
 * التقرير اليومي للإيرادات, as on the NetSuite reception dashboard: the three
 * periods of the month, every day against its target, and the chart.
 */
export function DailyRevenueSection({
  data,
  loading,
  error,
  onRetry,
}: {
  data: DailyRevenue | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  return (
    <View className="gap-3 pt-2">
      <View className="flex-row items-center gap-2">
        <Text weight="bold" className="flex-1 text-lg">
          {t('revenue.title')}
        </Text>
        {loading ? <ActivityIndicator size="small" color={colors.brand} /> : null}
      </View>
      {!data && error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : !data ? (
        <View className="items-center py-10">
          <ActivityIndicator color={colors.brand} />
        </View>
      ) : (
        <View className="gap-4" style={{ opacity: loading ? 0.5 : 1 }}>
          <WeeklyTable data={data} />
          <DailyTable data={data} />
          <RevenueChart data={data} />
        </View>
      )}
    </View>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-2 rounded-3xl bg-surface p-4" style={shadow.card}>
      <Text weight="bold" className="text-base">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Header + rows with four columns: label, revenue, target, percent. */
function Row({
  cells,
  header,
  highlight,
  total,
}: {
  cells: [React.ReactNode, string, string, string];
  header?: boolean;
  highlight?: boolean;
  total?: boolean;
}) {
  const bg = header ? colors.brand : highlight ? '#fff3cd' : total ? colors.brand50 : undefined;
  const color = header ? '#ffffff' : undefined;
  const weight = header || total || highlight ? 'bold' : 'regular';
  return (
    <View className="flex-row items-center rounded-lg px-2 py-2" style={{ backgroundColor: bg }}>
      <View className="flex-[1.3]">
        {typeof cells[0] === 'string' ? (
          <Text weight={weight} className="text-sm" style={{ color }}>
            {cells[0]}
          </Text>
        ) : (
          cells[0]
        )}
      </View>
      {cells.slice(1).map((c, i) => (
        <Text key={i} weight={weight} className="flex-1 text-center text-sm" style={{ color }} numberOfLines={1}>
          {c}
        </Text>
      ))}
    </View>
  );
}

function percentText(revenue: number, target: number) {
  return target > 0 ? `${pct(revenue, target).toFixed(1)}%` : '—';
}

function WeeklyTable({ data }: { data: DailyRevenue }) {
  const { t } = useTranslation();
  const num = useNumber();
  const isCurrent = data.month === data.today.slice(0, 7);
  const todayDay = Number(data.today.slice(8, 10));
  const m = data.month.slice(5, 7);

  return (
    <Card title={t('revenue.weekly')}>
      <Row header cells={[t('revenue.period'), t('revenue.revenue'), t('revenue.target'), t('revenue.percent')]} />
      {data.periods.map((p) => (
        <Row
          key={p.index}
          highlight={isCurrent && todayDay >= p.startDay && todayDay <= p.endDay}
          cells={[
            <View key="l">
              <Text weight="semibold" className="text-sm">
                {t('revenue.week', { n: p.index })}
              </Text>
              <Text className="text-[11px] text-muted">
                {`${String(p.startDay).padStart(2, '0')}-${String(p.endDay).padStart(2, '0')}/${m} · ${Math.round(p.share * 100)}%`}
              </Text>
            </View>,
            num(p.revenue),
            num(p.target),
            percentText(p.revenue, p.target),
          ]}
        />
      ))}
      {data.total ? (
        <Row
          total
          cells={[
            t('revenue.total'),
            num(data.total.revenue),
            num(data.total.target),
            percentText(data.total.revenue, data.total.target),
          ]}
        />
      ) : null}
    </Card>
  );
}

function DailyTable({ data }: { data: DailyRevenue }) {
  const { t } = useTranslation();
  const num = useNumber();
  return (
    <Card title={t('revenue.daily')}>
      <Row header cells={[t('revenue.day'), t('revenue.revenue'), t('revenue.target'), t('revenue.percent')]} />
      {data.days.map((d) => {
        return (
          <Row
            key={d.date}
            highlight={d.date === data.today}
            cells={[
              `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`,
              num(d.revenue),
              num(d.target),
              percentText(d.revenue, d.target),
            ]}
          />
        );
      })}
      {data.total ? (
        <Row
          total
          cells={[
            t('revenue.total'),
            num(data.total.revenue),
            num(data.total.target),
            percentText(data.total.revenue, data.total.target),
          ]}
        />
      ) : null}
    </Card>
  );
}

/** Revenue bars per day (today highlighted) and the daily target as a line. */
function RevenueChart({ data }: { data: DailyRevenue }) {
  const { t } = useTranslation();
  const num = useNumber();
  const [width, setWidth] = useState(0);
  const height = 220;
  const pad = { top: 12, bottom: 22, side: 34 };
  const max = Math.max(1, ...data.days.map((d) => Math.max(d.revenue, d.target))) * 1.1;
  const n = data.days.length;
  const plotW = Math.max(0, width - pad.side - 6);
  const plotH = height - pad.top - pad.bottom;
  const step = n > 0 ? plotW / n : 0;
  const x = (i: number) => pad.side + i * step;
  const y = (v: number) => pad.top + plotH - (Math.max(0, v) / max) * plotH;
  const totalTone = data.total ? tone(pct(data.total.revenue, data.total.target)) : colors.muted;

  return (
    <Card title={t('revenue.chart')}>
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            {[0, 0.5, 1].map((f) => (
              <Line key={f} x1={pad.side} x2={width} y1={y(max * f)} y2={y(max * f)} stroke={colors.border} strokeWidth={1} />
            ))}
            {[0.5, 1].map((f) => (
              <SvgText key={f} x={pad.side - 4} y={y(max * f) + 4} fontSize={9} fill={colors.muted} textAnchor="end">
                {num((max * f) / 1.1)}
              </SvgText>
            ))}
            {data.days.map((d, i) => (
              <Rect
                key={d.date}
                x={x(i) + step * 0.15}
                y={y(d.revenue)}
                width={Math.max(1, step * 0.7)}
                height={Math.max(0, pad.top + plotH - y(d.revenue))}
                rx={2}
                fill={d.date === data.today ? TODAY : BAR}
              />
            ))}
            <Polyline
              points={data.days.map((d, i) => `${x(i) + step / 2},${y(d.target)}`).join(' ')}
              fill="none"
              stroke={TARGET}
              strokeWidth={2}
            />
            {data.days.map((d, i) =>
              i % 5 === 0 || i === n - 1 ? (
                <SvgText key={d.date} x={x(i) + step / 2} y={height - 6} fontSize={9} fill={colors.muted} textAnchor="middle">
                  {Number(d.date.slice(8, 10))}
                </SvgText>
              ) : null,
            )}
          </Svg>
        ) : null}
      </View>
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
        <LegendItem color={BAR} label={t('revenue.revenue')} />
        <LegendItem color={TARGET} label={t('revenue.target')} line />
        <LegendItem color={TODAY} label={t('revenue.today')} />
      </View>
      {data.total ? (
        <View className="rounded-xl px-3 py-2" style={{ backgroundColor: tint(totalTone, 0.08) }}>
          <Text weight="semibold" className="text-sm" style={{ color: totalTone }}>
            {t('revenue.summary', {
              revenue: num(data.total.revenue),
              target: num(data.total.target),
              percent: pct(data.total.revenue, data.total.target).toFixed(1),
            })}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

function LegendItem({ color, label, line }: { color: string; label: string; line?: boolean }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View style={{ width: 14, height: line ? 3 : 10, borderRadius: 2, backgroundColor: color }} />
      <Text className="text-xs text-muted">{label}</Text>
    </View>
  );
}
