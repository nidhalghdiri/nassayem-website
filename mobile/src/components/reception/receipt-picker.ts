import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

import { useErrorMessage } from '@/components/ui/states';

type Photo = { uri: string; width: number; height: number };
type Upload = (v: { paymentId: string; photo: Photo }) => Promise<unknown>;

/** Camera or photo library → a payment's bank slip in NetSuite. */
export function useReceiptPicker(upload: Upload) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  async function send(paymentId: string, result: ImagePicker.ImagePickerResult) {
    if (result.canceled || !result.assets[0]) return;
    const { uri, width, height } = result.assets[0];
    setUploadingId(paymentId);
    try {
      await upload({ paymentId, photo: { uri, width, height } });
    } catch (error) {
      Alert.alert(errorMessage(error));
    } finally {
      setUploadingId(null);
    }
  }

  function pick(paymentId: string) {
    Alert.alert(t('daily.addReceipt'), undefined, [
      {
        text: t('daily.takePhoto'),
        onPress: async () => {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) return Alert.alert(t('daily.cameraDenied'));
          await send(paymentId, await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 }));
        },
      },
      {
        text: t('daily.choosePhoto'),
        // The system photo picker needs no permission prompt.
        onPress: async () =>
          send(paymentId, await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })),
      },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  }

  return { pick, uploadingId };
}
