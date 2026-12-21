import { Plus, X } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui/text';
import { ADD_ACTIONS, FEATURES, openAdd, type AddKey } from '@/lib/features';
import { colors, shadow, tint } from '@/lib/theme';

/** The raised round "+" in the middle of the tab bar. */
export function AddTabButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <View className="flex-1 items-center">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('add.open')}
        onPress={onPress}
        className="-mt-6 h-16 w-16 items-center justify-center rounded-full border-4 border-surface bg-brand active:opacity-85"
        style={{ boxShadow: '0px 6px 16px rgba(42,116,117,0.35)' }}>
        <Plus size={30} color="#ffffff" strokeWidth={2.6} />
      </Pressable>
    </View>
  );
}

/** Bottom sheet listing what can be added, as six large, labelled tiles. */
export function AddSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  function choose(key: AddKey) {
    onClose();
    openAdd(key);
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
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

        <View className="rounded-t-[28px] bg-background px-4 pt-3" style={{ paddingBottom: insets.bottom + 20 }}>
          <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-border" />

          <View className="mb-4 flex-row items-center gap-3 px-1">
            <View className="flex-1 gap-0.5">
              <Text weight="bold" className="text-2xl">
                {t('add.title')}
              </Text>
              <Text className="text-sm text-muted">{t('add.subtitle')}</Text>
            </View>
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

          <View className="flex-row flex-wrap gap-3">
            {ADD_ACTIONS.map(({ key, feature }) => {
              const { icon: Icon, color } = FEATURES[feature];
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  onPress={() => choose(key)}
                  className="min-h-[112px] grow basis-[45%] gap-2.5 rounded-2xl bg-surface p-4 active:opacity-80"
                  style={shadow.card}>
                  <View
                    className="h-12 w-12 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: tint(color, 0.12) }}>
                    <Icon size={24} color={color} />
                  </View>
                  <View className="gap-0.5">
                    <Text weight="bold" className="text-base">
                      {t(`add.${key}.title`)}
                    </Text>
                    <Text className="text-xs leading-4 text-muted" numberOfLines={2}>
                      {t(`add.${key}.description`)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}
