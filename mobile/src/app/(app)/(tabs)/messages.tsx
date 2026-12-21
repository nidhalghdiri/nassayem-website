import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppHeader } from '@/components/app-header';
import { ComingSoon } from '@/components/coming-soon';
import { FEATURES } from '@/lib/features';

export default function MessagesScreen() {
  const { t } = useTranslation();
  return (
    <View className="flex-1 bg-background">
      <AppHeader title={t('features.messages.title')} />
      <ComingSoon
        icon={FEATURES.messages.icon}
        color={FEATURES.messages.color}
        title={t('features.messages.title')}
        description={t('features.messages.description')}
      />
    </View>
  );
}
