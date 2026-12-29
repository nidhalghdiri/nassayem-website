import { FileSignature, LogIn, LogOut, TriangleAlert, XCircle, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { Text } from '@/components/ui/text';
import { ApiError } from '@/lib/api/client';
import {
  ACTION_REFUSALS,
  type ReservationAction,
  type ReservationActionResult,
  type ReservationActions,
  type ReservationDetail,
} from '@/lib/api/reception';
import { useLanguage } from '@/lib/i18n/use-language';
import { formatDay, formatMoney } from '@/lib/reception/labels';
import { useReservationActions, useRunReservationAction } from '@/lib/reception/queries';
import { colors } from '@/lib/theme';

type ButtonLabel = 'resActions.checkIn' | 'resActions.createContracts' | 'resActions.checkOut' | 'resActions.cancel';

const BUTTONS: Record<ReservationAction, { label: ButtonLabel; icon: LucideIcon; variant: 'primary' | 'secondary' | 'danger' }> = {
  CHECK_IN: { label: 'resActions.checkIn', icon: LogIn, variant: 'primary' },
  CREATE_CONTRACTS: { label: 'resActions.createContracts', icon: FileSignature, variant: 'primary' },
  CHECK_OUT: { label: 'resActions.checkOut', icon: LogOut, variant: 'secondary' },
  CANCEL: { label: 'resActions.cancel', icon: XCircle, variant: 'danger' },
};

/**
 * Check-in, create contracts, check-out and cancel — the reservation form's
 * buttons, shown only when NetSuite allows them, each with the same warnings.
 */
export function ReservationActionsSection({ data }: { data: ReservationDetail }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const r = data.reservation;
  const open = r.status === 'PENDING' || r.status === 'CHECKED_IN';
  const query = useReservationActions(r.id, open);
  const run = useRunReservationAction(r.id);
  const [running, setRunning] = useState<ReservationAction | null>(null);

  if (!open) return null;
  const a = query.data;

  async function perform(action: ReservationAction) {
    setRunning(action);
    try {
      const result = await run.mutateAsync(action);
      Alert.alert(doneTitle(action, result, t), doneNotes(result, t).join('\n') || undefined);
    } catch (error) {
      Alert.alert(refusalText(error, t));
    } finally {
      setRunning(null);
    }
  }

  function confirm(action: ReservationAction) {
    if (!a) return;
    const guest = r.guestName ?? '';
    const units = a.units.join('، ') || '—';
    const lines: string[] = [];
    let title = '';
    if (action === 'CHECK_IN') {
      title = t('resActions.confirmCheckInTitle', { guest });
      if (r.startDate && r.startDate !== a.today) lines.push(`⚠️ ${t('resActions.earlyCheckIn', { date: formatDay(r.startDate, language) })}`);
      lines.push(t('resActions.confirmCheckIn', { units }));
    } else if (action === 'CANCEL') {
      title = t('resActions.confirmCancelTitle', { ref: r.ref ?? '' });
      lines.push(t('resActions.confirmCancel'));
    } else if (action === 'CREATE_CONTRACTS') {
      title = t('resActions.confirmContractsTitle', { count: a.contractPeriods.length });
      a.contractPeriods.forEach((p) =>
        lines.push(t('resActions.period', { from: formatDay(p.start, language, false), to: formatDay(p.end, language), days: p.days })),
      );
    } else {
      title = t('resActions.confirmCheckOutTitle', { guest });
      if (r.endDate && r.endDate !== a.today) lines.push(`⚠️ ${t('resActions.earlyCheckOut', { date: formatDay(r.endDate, language) })}`);
      if (!a.contractIds.length) lines.push(`⚠️ ${t('resActions.noContracts')}`);
      const balance = data.customer?.balance ?? 0;
      if (balance > 0.0005) lines.push(`⚠️ ${t('resActions.owes', { amount: formatMoney(balance, language) })}`);
      lines.push(t('resActions.confirmCheckOut', { units }));
    }
    Alert.alert(title, lines.join('\n\n'), [
      { text: t('resActions.back'), style: 'cancel' },
      {
        text: t(BUTTONS[action].label),
        style: action === 'CANCEL' ? 'destructive' : 'default',
        onPress: () => perform(action),
      },
    ]);
  }

  return (
    <Section title={t('resActions.title')}>
      {query.isPending ? (
        <View className="flex-row items-center gap-2 py-2">
          <ActivityIndicator color={colors.brand} />
          <Text className="text-sm text-muted">{t('resActions.loading')}</Text>
        </View>
      ) : !a ? (
        <Button label={t('common.retry')} variant="secondary" onPress={() => query.refetch()} />
      ) : (
        <View className="gap-2.5">
          <Notes actions={a} />
          {a.actions.map((action) => {
            const blocked =
              (action === 'CHECK_IN' && !!a.checkIn && (a.checkIn.notReady.length > 0 || a.checkIn.waterMissing.length > 0)) ||
              (action === 'CHECK_OUT' && !!a.checkOut && a.checkOut.waterMissing.length > 0);
            const b = BUTTONS[action];
            return (
              <Button
                key={action}
                label={t(b.label)}
                icon={b.icon}
                variant={b.variant}
                loading={running === action}
                disabled={blocked || running !== null || query.isFetching}
                onPress={() => confirm(action)}
              />
            );
          })}
        </View>
      )}
    </Section>
  );
}

/** Why a button is off, and the contracts already made. */
function Notes({ actions: a }: { actions: ReservationActions }) {
  const { t } = useTranslation();
  const notes: string[] = [];
  if (a.checkIn?.notReady.length) notes.push(t('resActions.unitsNotReady', { units: a.checkIn.notReady.join('، ') }));
  if (a.checkIn?.waterMissing.length) notes.push(t('resActions.waterIn', { units: a.checkIn.waterMissing.join('، ') }));
  if (a.checkOut?.waterMissing.length) notes.push(t('resActions.waterOut', { units: a.checkOut.waterMissing.join('، ') }));
  return (
    <>
      {notes.map((n) => (
        <View key={n} className="flex-row items-start gap-2 rounded-xl bg-amber-50 p-3">
          <TriangleAlert size={16} color={colors.warning} style={{ marginTop: 2 }} />
          <Text className="flex-1 text-sm text-amber-800">{n}</Text>
        </View>
      ))}
      {a.status === 'CHECKED_IN' ? (
        <Text className="text-sm text-muted">
          {a.contractIds.length ? t('resActions.contractsDone', { count: a.contractIds.length }) : t('resActions.noContractsYet')}
        </Text>
      ) : null}
    </>
  );
}

type T = ReturnType<typeof useTranslation>['t'];

function doneTitle(action: ReservationAction, result: ReservationActionResult, t: T) {
  if (action === 'CHECK_IN') return t('resActions.doneCheckIn');
  if (action === 'CANCEL') return t('resActions.doneCancel');
  if (action === 'CHECK_OUT') return t('resActions.doneCheckOut');
  return t('resActions.doneContracts', { count: result.contracts ?? 0 });
}

function doneNotes(result: ReservationActionResult, t: T) {
  const notes: string[] = [];
  if (result.brokerWarning) notes.push(t('resActions.brokerWarning', { message: result.brokerWarning }));
  if (result.journalQueued === false) notes.push(t('resActions.journalNotQueued'));
  return notes;
}

function refusalText(error: unknown, t: T) {
  if (error instanceof ApiError && error.code === 'REJECTED') {
    const [code, units = ''] = error.message.split('|');
    if ((ACTION_REFUSALS as readonly string[]).includes(code)) {
      return t(`resActions.errors.${code as (typeof ACTION_REFUSALS)[number]}`, { units: units.split(',').join('، ') });
    }
  }
  return error instanceof Error ? error.message : String(error);
}
