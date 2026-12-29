import { Search } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, I18nManager, Pressable, TextInput, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Text } from '@/components/ui/text';
import type { Customer } from '@/lib/api/reception';
import { fontFamily } from '@/lib/fonts';
import { useLanguage } from '@/lib/i18n/use-language';
import { useCustomerSearch } from '@/lib/reception/queries';
import { colors } from '@/lib/theme';

/** Search NetSuite customers inline and pick one (new reservation, new payment). */
export function GuestSearch({ onPick }: { onPick: (c: Customer) => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 450);
    return () => clearTimeout(timer);
  }, [text]);
  const query = useCustomerSearch(term);
  const results = term.length >= 2 ? (query.data ?? []).slice(0, 8) : [];

  return (
    <View className="gap-2">
      <View className="min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
        <Search size={18} color={colors.faint} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t('newRes.searchGuest')}
          placeholderTextColor={colors.faint}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => setTerm(text.trim())}
          className="flex-1 py-3 text-base text-ink"
          style={{ fontFamily: fontFamily(language, 'regular'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
        />
        {term.length >= 2 && query.isFetching ? <ActivityIndicator color={colors.brand} /> : null}
      </View>
      {term.length >= 2 && !query.isFetching && results.length === 0 ? (
        <Text className="text-sm text-muted">{t('reception.noCustomers')}</Text>
      ) : null}
      {results.map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="button"
          onPress={() => onPick(c)}
          className="flex-row items-center gap-3 rounded-xl bg-background p-3 active:opacity-70">
          <Avatar name={c.name} size={36} />
          <View className="flex-1 gap-0.5">
            <Text weight="semibold" className="text-sm" numberOfLines={1}>
              {c.name}
            </Text>
            <Text className="text-xs text-muted" numberOfLines={1}>
              {[c.phone, c.idPassport].filter(Boolean).join(' · ') || c.number}
            </Text>
          </View>
          {c.blacklisted ? (
            <Text weight="semibold" className="text-xs text-red-700">
              {t('reception.blacklisted')}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

