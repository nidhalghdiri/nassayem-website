import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ComingSoon } from '@/components/coming-soon';
import { ADD_ACTIONS, FEATURES, isAddKey, isSoonFeature } from '@/lib/features';

/**
 * Placeholder for a feature that is not built yet. With `create=1` it is the
 * "New …" page opened from the center + button.
 */
export default function ComingSoonScreen() {
  const { t } = useTranslation();
  const { feature, create } = useLocalSearchParams<{ feature: string; create?: string }>();

  if (create && isAddKey(feature)) {
    const action = ADD_ACTIONS.find((a) => a.key === feature)!;
    const { icon, color } = FEATURES[action.feature];
    const title = t(`add.${feature}.title`);
    return (
      <>
        <Stack.Screen options={{ title }} />
        <ComingSoon icon={icon} color={color} title={title} description={t(`add.${feature}.description`)} />
      </>
    );
  }

  if (!isSoonFeature(feature)) return <Redirect href="/" />;
  const { icon, color } = FEATURES[feature];
  const title = t(`features.${feature}.title`);
  return (
    <>
      <Stack.Screen options={{ title }} />
      <ComingSoon icon={icon} color={color} title={title} description={t(`features.${feature}.description`)} />
    </>
  );
}
