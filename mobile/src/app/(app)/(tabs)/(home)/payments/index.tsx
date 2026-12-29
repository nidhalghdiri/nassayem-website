import { router, Stack } from "expo-router";
import { HandCoins, Plus, Search } from "lucide-react-native";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  I18nManager,
  Pressable,
  RefreshControl,
  SectionList,
  TextInput,
  View,
} from "react-native";

import { BuildingPicker } from "@/components/reception/building-picker";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Text } from "@/components/ui/text";
import type { Payment, PaymentRange } from "@/lib/api/reception";
import { fontFamily } from "@/lib/fonts";
import { useLanguage } from "@/lib/i18n/use-language";
import {
  daysBetween,
  formatMoney,
  formatWeekday,
  PAYMENT_KIND,
} from "@/lib/reception/labels";
import { usePayments } from "@/lib/reception/queries";
import { colors, shadow, tint } from "@/lib/theme";

type Group = { key: string; title: string; total: number; data: Payment[] };

/** دفعات العملاء — money received from guests at a building, live from NetSuite. */
export default function PaymentsScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const [range, setRange] = useState<PaymentRange>("today");
  const [buildingId, setBuildingId] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const query = usePayments(range, buildingId);
  const data = query.data;
  // While switching ranges, keepPreviousData shows the old list: hide it.
  const current = data && data.range === range ? data : undefined;

  const groups = useMemo(() => {
    if (!current) return [];
    const term = search.trim().toLowerCase();
    const list = current.payments.filter(
      (p) =>
        !term ||
        [p.customerName, p.ref, p.note, p.txnRef, p.collectedBy].some((v) =>
          (v ?? "").toLowerCase().includes(term),
        ),
    );
    const out: Group[] = [];
    for (const p of list) {
      const key = p.date ?? "";
      let g = out.find((x) => x.key === key);
      if (!g) {
        const diff = key ? daysBetween(current.date, key) : null;
        const title =
          diff === 0
            ? t("reservations.today")
            : diff === -1
              ? t("reservations.yesterday")
              : key
                ? formatWeekday(key, language)
                : "—";
        g = { key, title, total: 0, data: [] };
        out.push(g);
      }
      g.total += p.amount;
      g.data.push(p);
    }
    return out;
  }, [current, search, language, t]);

  async function refresh() {
    setRefreshing(true);
    try {
      await query.refreshFresh();
    } catch {
      // Keep the last list.
    }
    setRefreshing(false);
  }

  const header = (
    <View className="gap-3 pb-1">
      {data ? (
        <BuildingPicker
          buildings={data.buildings}
          value={data.buildingId}
          onChange={setBuildingId}
        />
      ) : null}
      <Segmented
        value={range}
        onChange={setRange}
        options={[
          { value: "today", label: t("payments.today") },
          { value: "week", label: t("payments.week") },
          { value: "month", label: t("payments.month") },
        ]}
      />
      {current && current.payments.length > 0 ? (
        <View className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
          <Search size={18} color={colors.faint} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t("payments.search")}
            placeholderTextColor={colors.faint}
            autoCorrect={false}
            clearButtonMode="while-editing"
            className="flex-1 py-3 text-base text-ink"
            style={{
              fontFamily: fontFamily(language, "regular"),
              textAlign: I18nManager.isRTL ? "right" : "left",
            }}
          />
        </View>
      ) : null}
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t("features.payments.title"),
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("newPay.take")}
              hitSlop={8}
              onPress={() =>
                router.push({
                  pathname: "/payments/new",
                  params: data?.buildingId ? { building: data.buildingId } : {},
                })
              }
              className="flex-row items-center gap-1 px-1"
            >
              <Plus size={20} color={colors.brand} />
              <Text weight="semibold" className="text-sm text-brand">
                {t("newPay.add")}
              </Text>
            </Pressable>
          ),
        }}
      />
      <SectionList
        className="flex-1 bg-background"
        contentContainerClassName="px-4 pb-10 pt-2"
        sections={groups}
        keyExtractor={(p) => p.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        renderSectionHeader={({ section }) => (
          <DayHeader group={section as Group} />
        )}
        renderItem={({ item }) => <PaymentCard payment={item} />}
        ItemSeparatorComponent={() => <View className="h-2.5" />}
        ListEmptyComponent={
          !current && (query.isPending || query.isFetching) ? (
            <LoadingState />
          ) : query.isError && !current ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : data && data.buildings.length === 0 ? (
            <EmptyState message={t("reception.noBuildings")} />
          ) : (
            <EmptyState
              icon={HandCoins}
              message={
                search ? t("payments.noMatch") : t(`payments.empty.${range}`)
              }
            />
          )
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        }
      />
    </>
  );
}

function DayHeader({ group }: { group: Group }) {
  const language = useLanguage();
  return (
    <View className="flex-row items-center justify-between gap-2 pb-2.5 pt-4">
      <Text weight="bold" className="text-base text-ink">
        {group.title}
      </Text>
      <Text weight="semibold" className="text-sm text-muted">
        {formatMoney(Math.round(group.total * 1000) / 1000, language)}
      </Text>
    </View>
  );
}

function PaymentCard({ payment: p }: { payment: Payment }) {
  const language = useLanguage();
  const meta = PAYMENT_KIND[p.kind];
  const Icon = meta.icon;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.push({ pathname: "/payments/[id]", params: { id: p.id } })
      }
      className="flex-row items-center gap-3 rounded-2xl bg-surface p-3 active:opacity-80"
      style={shadow.card}
    >
      <View
        className="h-11 w-11 items-center justify-center rounded-xl"
        style={{ backgroundColor: tint(meta.color, 0.1) }}
      >
        <Icon size={20} color={meta.color} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text weight="semibold" className="text-base" numberOfLines={1}>
          {p.customerName ?? "—"}
        </Text>
        {p.note ? (
          <Text className="text-xs text-muted" numberOfLines={1}>
            {p.note}
          </Text>
        ) : null}
        <Text className="text-xs text-faint" numberOfLines={1}>
          {[p.ref, p.collectedBy].filter(Boolean).join(" · ")}
        </Text>
      </View>
      <View className="items-end gap-0.5">
        <Text weight="bold" className="text-base">
          {formatMoney(p.amount, language)}
        </Text>
        <Text weight="medium" className="text-xs" style={{ color: meta.color }}>
          {meta[language]}
        </Text>
      </View>
    </Pressable>
  );
}
