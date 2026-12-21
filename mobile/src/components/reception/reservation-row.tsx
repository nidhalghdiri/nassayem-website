import { ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, View } from 'react-native';

import { buildingLabel } from '@shared/buildingLabel';

import { Badge } from '@/components/ui/badge';
import { Text } from '@/components/ui/text';
import type { Reservation } from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatDay, formatMoney, RESERVATION_STATUS, reservationStatusLabel } from '@/lib/reception/labels';
import { colors } from '@/lib/theme';

/**
 * One reservation inside a detail screen. `show` picks the headline:
 * the guest (on a unit) or the unit (on a customer).
 */
export function ReservationRow({
  reservation: r,
  show,
  onPress,
}: {
  reservation: Reservation;
  show: 'guest' | 'unit';
  onPress?: () => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const headline =
    show === 'guest'
      ? (r.guestName ?? '—')
      : [r.unitCode, r.building ? buildingLabel(r.building, language === 'en') : null].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      className="flex-row items-center gap-3 border-t border-border pt-3 active:opacity-70">
      <View className="flex-1 gap-1.5">
        <View className="flex-row items-center justify-between gap-2">
          <Text weight="semibold" className="flex-1 text-base" numberOfLines={1}>
            {headline || '—'}
          </Text>
          <Badge label={reservationStatusLabel(r.status, language)} className={RESERVATION_STATUS[r.status].badge} />
        </View>
        <Text className="text-sm text-muted">
          {formatDay(r.startDate, language)} → {formatDay(r.endDate, language)}
          {r.nights ? ` · ${t('reception.nights', { count: r.nights })}` : ''}
        </Text>
        <Text className="text-xs text-faint">
          {[r.ref, r.amount !== null ? formatMoney(r.amount, language) : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {onPress ? (
        <ChevronRight size={18} color={colors.faint} style={{ transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] }} />
      ) : null}
    </Pressable>
  );
}

/** Label / value line on a detail card. */
export function InfoRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <View className="flex-row justify-between gap-4">
      <Text className="text-sm text-muted">{label}</Text>
      <Text weight="medium" className="flex-1 text-sm" style={{ textAlign: I18nManager.isRTL ? 'left' : 'right' }}>
        {value || '—'}
      </Text>
    </View>
  );
}
