import { Building2 } from 'lucide-react-native';
import { Pressable, ScrollView, View } from 'react-native';

import { buildingLabel } from '@shared/buildingLabel';

import { Text } from '@/components/ui/text';
import type { z } from 'zod';

import type { BuildingSchema } from '@/lib/api/schemas';
import { useLanguage } from '@/lib/i18n/use-language';
import { colors } from '@/lib/theme';

/** Building chips when the user has several buildings, the building's name when only one. */
export function BuildingPicker({
  buildings,
  value,
  onChange,
}: {
  buildings: z.infer<typeof BuildingSchema>[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const language = useLanguage();
  if (buildings.length === 0) return null;
  if (buildings.length === 1) {
    return (
      <View className="flex-row items-center gap-2">
        <Building2 size={18} color={colors.brand} />
        <Text weight="semibold" className="text-base">
          {buildingLabel(buildings[0], language === 'en')}
        </Text>
      </View>
    );
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
      {buildings.map((b) => (
        <Chip key={b.id} label={buildingLabel(b, language === 'en')} selected={b.id === value} onPress={() => onChange(b.id)} />
      ))}
    </ScrollView>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-9 justify-center rounded-full border px-4 ${selected ? 'border-brand bg-brand' : 'border-border bg-surface active:bg-brand-50'}`}>
      <Text weight="medium" className={`text-sm ${selected ? 'text-white' : 'text-ink'}`}>
        {label}
      </Text>
    </Pressable>
  );
}
