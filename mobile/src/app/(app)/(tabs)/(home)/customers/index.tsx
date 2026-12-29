import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ChevronRight, Contact, Search } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, I18nManager, Pressable, TextInput, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Text } from '@/components/ui/text';
import type { Customer } from '@/lib/api/reception';
import { fontFamily } from '@/lib/fonts';
import { useLanguage } from '@/lib/i18n/use-language';
import { useCustomerSearch } from '@/lib/reception/queries';
import { colors, shadow } from '@/lib/theme';

/**
 * العملاء — search every NetSuite customer. Opened from كشف حساب with
 * `pick=statement`, a tap goes straight to that customer's statement.
 */
export default function CustomersScreen() {
  const { t } = useTranslation();
  const { pick } = useLocalSearchParams<{ pick?: string }>();
  const forStatement = pick === 'statement';
  const language = useLanguage();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');

  // Wait until the receptionist stops typing: each search is a NetSuite call.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 450);
    return () => clearTimeout(timer);
  }, [text]);

  const query = useCustomerSearch(term);
  const searching = term.length >= 2;
  const customers = searching ? (query.data ?? []) : [];

  return (
    <>
      <Stack.Screen options={{ title: forStatement ? t('features.statement.title') : t('features.customers.title') }} />
      <FlatList
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        data={customers}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => <CustomerRow customer={item} forStatement={forStatement} />}
        ListHeaderComponent={
          <View className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
            <Search size={18} color={colors.faint} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('reception.searchCustomers')}
              placeholderTextColor={colors.faint}
              autoCorrect={false}
              autoFocus
              returnKeyType="search"
              onSubmitEditing={() => setTerm(text.trim())}
              clearButtonMode="while-editing"
              className="flex-1 py-3 text-base text-ink"
              style={{ fontFamily: fontFamily(language, 'regular'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
            />
            {searching && query.isFetching ? <ActivityIndicator color={colors.brand} /> : null}
          </View>
        }
        ListEmptyComponent={
          !searching ? (
            <EmptyState icon={Contact} message={t('reception.searchHint')} />
          ) : query.isPending ? undefined : query.isError ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : (
            <EmptyState icon={Search} message={t('reception.noCustomers')} />
          )
        }
      />
    </>
  );
}

function CustomerRow({ customer: c, forStatement }: { customer: Customer; forStatement: boolean }) {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.push(
          forStatement
            ? { pathname: '/statement/[id]', params: { id: c.id } }
            : { pathname: '/customers/[id]', params: { id: c.id } },
        )
      }
      className="flex-row items-center gap-3 rounded-2xl bg-surface p-3.5 active:opacity-80"
      style={shadow.card}>
      <Avatar name={c.name} size={44} />
      <View className="flex-1 gap-1">
        <Text weight="semibold" className="text-base" numberOfLines={1}>
          {c.name}
        </Text>
        <Text className="text-sm text-muted" numberOfLines={1}>
          {[c.phone, c.idPassport, c.nationality].filter(Boolean).join(' · ') || c.number}
        </Text>
        {c.blacklisted ? <Badge label={t('reception.blacklisted')} className="bg-red-100 text-red-700" /> : null}
      </View>
      <ChevronRight size={18} color={colors.faint} style={{ transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] }} />
    </Pressable>
  );
}
