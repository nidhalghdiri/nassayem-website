import { X } from 'lucide-react-native';
import { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useLanguage } from '@/lib/i18n/use-language';
import { addDaysIso, formatDay, formatMonth } from '@/lib/reception/labels';
import { colors, shadow } from '@/lib/theme';

const MONTHS_AHEAD = 12;
const MONTHS_BACK = 36;

type Props = {
  visible: boolean;
  today: string;
  from: string;
  to: string;
  /** Longest stay the report accepts. */
  maxNights?: number;
  /** Past mode (statements): a from/to period up to today, newest month first. */
  past?: boolean;
  onClose: () => void;
  onApply: (from: string, to: string) => void;
};

/**
 * Check-in / check-out picker, like booking apps: scroll the months, tap the
 * arrival day, then the departure day. Days before today are off — or, in
 * past mode, days after today.
 */
export function DateRangeSheet({ visible, today, from, to, maxNights, past = false, onClose, onApply }: Props) {
  const { t } = useTranslation();
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [start, setStart] = useState<string | null>(from);
  const [end, setEnd] = useState<string | null>(to);

  // Each opening starts from the dates in use (state adjusted while rendering).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setStart(from);
      setEnd(to);
    }
  }

  const months = useMemo(() => {
    const [y, m] = today.split('-').map(Number);
    return Array.from({ length: past ? MONTHS_BACK : MONTHS_AHEAD }, (_, i) => {
      const d = new Date(Date.UTC(y, m - 1 + (past ? -i : i), 1));
      return d.toISOString().slice(0, 7);
    });
  }, [today, past]);

  function tap(day: string) {
    // A period may start and end on the same day; a stay needs one night.
    if (!start || end || (past ? day < start : day <= start)) {
      setStart(day);
      setEnd(null);
    } else {
      setEnd(day);
    }
  }

  const lastEnd = start && !end && maxNights ? addDaysIso(start, maxNights) : null;
  const nights = start && end ? Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) : 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          className="absolute inset-0 bg-black/45"
          onPress={onClose}
        />
        <View className="rounded-t-[28px] bg-background" style={{ height: height * 0.86, paddingBottom: insets.bottom + 12 }}>
          <View className="mt-3 h-1.5 w-12 self-center rounded-full bg-border" />
          <View className="flex-row items-center gap-3 px-4 pb-2 pt-3">
            <Text weight="bold" className="flex-1 text-xl">
              {past ? t('statement.pickPeriod') : t('avail.pickDates')}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              hitSlop={8}
              onPress={onClose}
              className="h-10 w-10 items-center justify-center rounded-full bg-surface active:opacity-70"
              style={shadow.card}>
              <X size={20} color={colors.ink} />
            </Pressable>
          </View>

          <View className="flex-row gap-2 px-4 pb-3">
            <DateBox
              label={past ? t('statement.from') : t('avail.checkIn')}
              value={start ? formatDay(start, language, past) : null}
              active={!start || !!end}
            />
            <DateBox
              label={past ? t('statement.to') : t('avail.checkOut')}
              value={end ? formatDay(end, language, past) : null}
              active={!!start && !end}
            />
          </View>

          <Weekdays />

          <FlatList
            data={months}
            keyExtractor={(m) => m}
            initialNumToRender={2}
            windowSize={5}
            contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12 }}
            renderItem={({ item }) => (
              <MonthGrid
                month={item}
                label={formatMonth(item, language)}
                today={today}
                past={past}
                start={start}
                end={end}
                lastEnd={lastEnd}
                onTap={tap}
              />
            )}
          />

          <View className="flex-row items-center gap-3 border-t border-border px-4 pt-3">
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setStart(null);
                setEnd(null);
              }}
              hitSlop={8}
              className="px-2 py-3 active:opacity-60">
              <Text weight="semibold" className="text-base text-muted underline">
                {t('avail.clear')}
              </Text>
            </Pressable>
            <Button
              className="flex-1"
              label={
                past
                  ? t('statement.apply')
                  : nights > 0
                    ? t('avail.showNights', { count: nights })
                    : t('avail.pickCheckOut')
              }
              disabled={!start || !end}
              onPress={() => start && end && onApply(start, end)}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function DateBox({ label, value, active }: { label: string; value: string | null; active: boolean }) {
  return (
    <View
      className={`flex-1 gap-0.5 rounded-2xl border-2 bg-surface px-3 py-2 ${active ? 'border-brand' : 'border-transparent'}`}
      style={shadow.card}>
      <Text className="text-xs text-muted">{label}</Text>
      <Text weight="bold" className={`text-base ${value ? '' : 'text-faint'}`}>
        {value ?? '—'}
      </Text>
    </View>
  );
}

function Weekdays() {
  const language = useLanguage();
  // 2023-01-01 was a Sunday: the week starts on Sunday as in the dashboard.
  const names = useMemo(() => {
    const f = new Intl.DateTimeFormat(language === 'ar' ? 'ar-OM' : 'en-GB', { weekday: 'narrow', timeZone: 'UTC' });
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2023, 0, 1 + i))));
  }, [language]);
  return (
    <View className="flex-row border-b border-border px-3 pb-2">
      {names.map((n, i) => (
        <Text key={i} className="flex-1 text-center text-xs text-muted">
          {n}
        </Text>
      ))}
    </View>
  );
}

const MonthGrid = memo(function MonthGrid({
  month,
  label,
  today,
  past,
  start,
  end,
  lastEnd,
  onTap,
}: {
  month: string;
  label: string;
  today: string;
  past: boolean;
  start: string | null;
  end: string | null;
  lastEnd: string | null;
  onTap: (day: string) => void;
}) {
  const [y, m] = month.split('-').map(Number);
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];

  return (
    <View className="pt-4">
      <Text weight="bold" className="mb-2 px-1 text-base">
        {label}
      </Text>
      <View className="flex-row flex-wrap">
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, height: 46 }} />;
          const disabled = past ? day > today : day < today || (lastEnd !== null && day > lastEnd);
          const isEdge = day === start || day === end;
          const inRange = !!start && !!end && day > start && day < end;
          // The band joins check-in to check-out behind the circles.
          const bandStart = !!start && !!end && start !== end && day === start;
          const bandEnd = !!start && !!end && start !== end && day === end;
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityState={{ disabled, selected: isEdge }}
              disabled={disabled}
              onPress={() => onTap(day)}
              style={{ width: `${100 / 7}%`, height: 46 }}
              className="items-center justify-center">
              {inRange || bandStart || bandEnd ? (
                <View
                  className="absolute bg-brand-50"
                  style={{
                    top: 4,
                    bottom: 4,
                    start: bandStart ? '50%' : 0,
                    end: bandEnd ? '50%' : 0,
                  }}
                />
              ) : null}
              <View
                className={`h-10 w-10 items-center justify-center rounded-full ${isEdge ? 'bg-brand' : ''} ${
                  day === today && !isEdge ? 'border border-ink' : ''
                }`}>
                <Text
                  weight={isEdge ? 'bold' : 'medium'}
                  className={`text-sm ${isEdge ? 'text-white' : disabled ? 'text-faint line-through' : ''}`}>
                  {Number(day.slice(8))}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
});
