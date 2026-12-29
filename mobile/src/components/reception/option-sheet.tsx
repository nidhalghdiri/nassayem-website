import { Check, Search, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, I18nManager, Modal, Pressable, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui/text';
import { fontFamily } from '@/lib/fonts';
import { useLanguage } from '@/lib/i18n/use-language';
import { colors, shadow } from '@/lib/theme';

export type SheetOption = { id: string; name: string };

type Props = {
  visible: boolean;
  title: string;
  options: SheetOption[];
  value: string | null;
  /** Adds a "None" row that clears the choice. */
  noneLabel?: string;
  /** Shows a search box (long lists such as country codes). */
  searchable?: boolean;
  onClose: () => void;
  onPick: (id: string | null) => void;
};

/** A bottom sheet to pick one item of a NetSuite list. */
export function OptionSheet({ visible, title, options, value, noneLabel, searchable = false, onClose, onPick }: Props) {
  const { t } = useTranslation();
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [text, setText] = useState('');

  const rows = useMemo(() => {
    const term = text.trim().toLowerCase();
    const digits = term.replace(/\D/g, '');
    const list = term
      ? options.filter((o) => o.name.toLowerCase().includes(term) || (digits.length > 0 && o.name.includes(`+${digits}`)))
      : options;
    return noneLabel && !term ? [{ id: '', name: noneLabel }, ...list] : list;
  }, [options, text, noneLabel]);

  function close() {
    setText('');
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <View className="flex-1 justify-end">
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} className="absolute inset-0 bg-black/45" onPress={close} />
        <View
          className="rounded-t-[28px] bg-background"
          style={{ maxHeight: height * 0.8, minHeight: searchable ? height * 0.8 : undefined, paddingBottom: insets.bottom + 12 }}>
          <View className="mt-3 h-1.5 w-12 self-center rounded-full bg-border" />
          <View className="flex-row items-center gap-3 px-4 pb-2 pt-3">
            <Text weight="bold" className="flex-1 text-xl">
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              hitSlop={8}
              onPress={close}
              className="h-10 w-10 items-center justify-center rounded-full bg-surface active:opacity-70"
              style={shadow.card}>
              <X size={20} color={colors.ink} />
            </Pressable>
          </View>

          {searchable ? (
            <View className="mx-4 mb-2 min-h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
              <Search size={18} color={colors.faint} />
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder={t('newRes.search')}
                placeholderTextColor={colors.faint}
                autoCorrect={false}
                className="flex-1 py-3 text-base text-ink"
                style={{ fontFamily: fontFamily(language, 'regular'), textAlign: I18nManager.isRTL ? 'right' : 'left' }}
              />
            </View>
          ) : null}

          <FlatList
            data={rows}
            keyExtractor={(o) => o.id || 'none'}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, gap: 6 }}
            renderItem={({ item }) => {
              const selected = (item.id || null) === value;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setText('');
                    onPick(item.id || null);
                  }}
                  className={`min-h-12 flex-row items-center gap-3 rounded-xl px-4 py-3 active:opacity-70 ${selected ? 'bg-brand-50' : 'bg-surface'}`}>
                  <Text weight={selected ? 'semibold' : 'regular'} className={`flex-1 text-base ${item.id ? '' : 'text-muted'}`}>
                    {item.name}
                  </Text>
                  {selected ? <Check size={18} color={colors.brand} /> : null}
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}
