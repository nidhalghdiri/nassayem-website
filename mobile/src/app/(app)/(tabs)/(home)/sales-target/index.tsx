import { Stack } from "expo-router";
import { ChevronLeft, ChevronRight, Target } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { I18nManager, Pressable, ScrollView, View } from "react-native";

import { buildingLabel } from "@shared/buildingLabel";

import { Chip } from "@/components/reception/building-picker";
import { DailyRevenueSection } from "@/components/reception/daily-revenue";
import { Screen } from "@/components/ui/screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Text } from "@/components/ui/text";
import type { SalesTarget, TargetRow } from "@/lib/api/reception";
import { useLanguage } from "@/lib/i18n/use-language";
import { formatMonth, formatRials } from "@/lib/reception/labels";
import { useDailyRevenue, useSalesTarget } from "@/lib/reception/queries";
import { colors, shadow, tint } from "@/lib/theme";

type Figures = Omit<TargetRow, "building">;
type T = ReturnType<typeof useTranslation>["t"];

/** Colour for how much of the target is reached. */
function progressColor(percent: number): string {
  if (percent >= 100) return "#15803d";
  if (percent >= 75) return "#2a7475";
  if (percent >= 50) return "#d97706";
  return "#dc2626";
}

const pct = (part: number, whole: number) =>
  whole > 0 ? (part / whole) * 100 : 0;

/** تقرير هدف المبيعات — each building's monthly target against revenue achieved, live from NetSuite. */
export default function SalesTargetScreen() {
  const { t } = useTranslation();
  const [month, setMonth] = useState<string | undefined>(undefined);
  // Selected tab: a building id, or null for all buildings.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const query = useSalesTarget(month);
  const data = query.data;
  const several = (data?.buildings.length ?? 0) > 1;
  const scope =
    picked !== undefined && (picked === null ? several : data?.buildings.some((r) => r.building.id === picked))
      ? picked
      : several
        ? null
        : (data?.buildings[0]?.building.id ?? null);
  const revenue = useDailyRevenue(data?.month, scope);
  const row = scope ? data?.buildings.find((r) => r.building.id === scope) : undefined;

  async function refresh() {
    setRefreshing(true);
    try {
      await Promise.all([query.refreshFresh(), revenue.refreshFresh()]);
    } catch {
      // Keep the last report.
    }
    setRefreshing(false);
  }

  return (
    <>
      <Stack.Screen options={{ title: t("features.salesTarget.title") }} />
      {!data && query.isPending ? (
        <LoadingState />
      ) : !data && query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : data ? (
        <Screen refreshing={refreshing} onRefresh={refresh}>
          <MonthSwitcher
            data={data}
            loading={query.isFetching && !refreshing}
            onChange={setMonth}
          />
          {data.buildings.length === 0 || !data.total ? (
            <EmptyState message={t("reception.noBuildings")} />
          ) : (
            <>
              {several ? (
                <BuildingTabs data={data} value={scope} onChange={setPicked} />
              ) : null}
              <Overview
                data={data}
                figures={row ?? data.total}
                title={row ? buildingLabel(row.building, false) : t("target.allBuildings")}
              />
              {scope === null && several ? (
                <View className="gap-3">
                  <Text weight="bold" className="pt-2 text-base">
                    {t("target.byBuilding")}
                  </Text>
                  {data.buildings.map((r) => (
                    <BuildingCard key={r.building.id} row={r} onPress={() => setPicked(r.building.id)} />
                  ))}
                </View>
              ) : null}
              <DailyRevenueSection
                data={revenue.data}
                loading={revenue.isFetching && !refreshing}
                error={revenue.error}
                onRetry={() => revenue.refetch()}
              />
            </>
          )}
        </Screen>
      ) : null}
    </>
  );
}

/** "All" and one tab per building, like the other reception screens. */
function BuildingTabs({
  data,
  value,
  onChange,
}: {
  data: SalesTarget;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
      <Chip label={t("target.allBuildings")} selected={value === null} onPress={() => onChange(null)} />
      {data.buildings.map((r) => (
        <Chip
          key={r.building.id}
          label={buildingLabel(r.building, language === "en")}
          selected={value === r.building.id}
          onPress={() => onChange(r.building.id)}
        />
      ))}
    </ScrollView>
  );
}

function MonthSwitcher({
  data,
  loading,
  onChange,
}: {
  data: SalesTarget;
  loading: boolean;
  onChange: (m: string) => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const flip = { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] };
  const isCurrent = data.month === data.today.slice(0, 7);
  const daysLeft = data.daysInMonth - data.daysPassed;

  return (
    <View className="flex-row items-center gap-2">
      <ArrowButton
        label={t("target.previousMonth")}
        onPress={() => onChange(data.previous)}
      >
        <ChevronLeft size={22} color={colors.brand} style={flip} />
      </ArrowButton>
      <View
        className="flex-1 items-center gap-0.5"
        style={{ opacity: loading ? 0.5 : 1 }}
      >
        <Text weight="bold" className="text-lg">
          {formatMonth(data.month, language)}
        </Text>
        <Text className="text-xs text-muted">
          {isCurrent
            ? t("target.daysLeft", {
                passed: data.daysPassed,
                total: data.daysInMonth,
                count: daysLeft,
              })
            : t("target.closed")}
        </Text>
      </View>
      <ArrowButton
        label={t("target.nextMonth")}
        disabled={!data.next}
        onPress={() => data.next && onChange(data.next)}
      >
        <ChevronRight
          size={22}
          color={data.next ? colors.brand : colors.faint}
          style={flip}
        />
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
      style={shadow.card}
    >
      {children}
    </Pressable>
  );
}

/** The month at a glance: how much of the target is reached, and what is still needed. */
function Overview({
  data,
  figures: f,
  title,
}: {
  data: SalesTarget;
  figures: Figures;
  title: string;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const percent = pct(f.achieved, f.target);
  const color = progressColor(percent);
  const remaining = Math.max(0, f.target - f.achieved);
  const daysLeft = data.daysInMonth - data.daysPassed;
  const isCurrent = data.month === data.today.slice(0, 7);
  const perDay =
    isCurrent && daysLeft > 0 && remaining > 0 ? remaining / daysLeft : null;

  return (
    <View className="gap-4 rounded-3xl bg-surface p-5" style={shadow.raised}>
      <View className="flex-row items-center gap-3">
        <View
          className="h-11 w-11 items-center justify-center rounded-2xl"
          style={{ backgroundColor: tint(color, 0.12) }}
        >
          <Target size={22} color={color} />
        </View>
        <Text weight="semibold" className="flex-1 text-base" numberOfLines={1}>
          {title}
        </Text>
      </View>

      <View className="flex-row items-end justify-between gap-3">
        <View className="gap-0.5">
          <Text weight="semibold" className="text-xs text-muted">
            {t("target.achieved")}
          </Text>
          <Text weight="bold" className="text-2xl">
            {formatRials(f.achieved, language)}
          </Text>
          <Text className="text-sm text-muted">
            {t("target.of", { target: formatRials(f.target, language) })}
          </Text>
        </View>
        <Text weight="bold" className="text-4xl" style={{ color }}>
          {f.target > 0 ? `${Math.round(percent)}%` : "—"}
        </Text>
      </View>

      <ProgressBar
        target={f.target}
        achieved={f.achieved}
        color={color}
        height={12}
      />

      <View className="flex-row flex-wrap gap-2">
        <Stat
          label={t("target.remaining")}
          value={
            remaining > 0
              ? formatRials(remaining, language)
              : t("target.reached")
          }
          tone={remaining > 0 ? colors.ink : "#15803d"}
        />
        {perDay !== null ? (
          <Stat
            label={t("target.perDay")}
            value={formatRials(perDay, language)}
            tone="#d97706"
          />
        ) : null}
      </View>
    </View>
  );
}

/** Achieved against the target. */
function ProgressBar({
  target,
  achieved,
  color,
  height = 8,
}: {
  target: number;
  achieved: number;
  color: string;
  height?: number;
}) {
  const width = Math.min(100, (achieved / Math.max(target, achieved, 1)) * 100);
  return (
    <View
      className="overflow-hidden rounded-full"
      style={{ height, backgroundColor: tint(color, 0.12) }}
    >
      <View style={{ width: `${width}%`, height, backgroundColor: color }} />
    </View>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <View className="min-w-[45%] flex-1 gap-0.5 rounded-2xl bg-background px-3 py-2.5">
      <Text className="text-xs text-muted" numberOfLines={1}>
        {label}
      </Text>
      <Text
        weight="bold"
        className="text-base"
        style={{ color: tone }}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

function BuildingCard({ row, onPress }: { row: TargetRow; onPress: () => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const percent = pct(row.achieved, row.target);
  const color = progressColor(percent);
  const remaining = Math.max(0, row.target - row.achieved);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-2.5 rounded-2xl bg-surface p-4 active:opacity-80"
      style={shadow.card}
    >
      <View className="flex-row items-center justify-between gap-3">
        <Text weight="semibold" className="flex-1 text-base" numberOfLines={1}>
          {buildingLabel(row.building, language === "en")}
        </Text>
        <View
          className="rounded-full px-2.5 py-0.5"
          style={{ backgroundColor: tint(color, 0.12) }}
        >
          <Text weight="bold" className="text-sm" style={{ color }}>
            {row.target > 0 ? `${Math.round(percent)}%` : t("target.noTarget")}
          </Text>
        </View>
      </View>
      <ProgressBar target={row.target} achieved={row.achieved} color={color} />
      <View className="flex-row justify-between gap-2">
        <Text className="text-sm">
          <Text weight="bold" className="text-sm">
            {formatRials(row.achieved, language)}
          </Text>
          <Text className="text-sm text-muted">
            {" "}
            / {formatRials(row.target, language)}
          </Text>
        </Text>
        <Text className="text-xs text-muted">
          {remainingText(remaining, row.target, language, t)}
        </Text>
      </View>
    </Pressable>
  );
}

function remainingText(
  remaining: number,
  target: number,
  language: "en" | "ar",
  t: T,
): string {
  if (target <= 0) return "";
  return remaining > 0
    ? t("target.left", { amount: formatRials(remaining, language) })
    : t("target.reached");
}
