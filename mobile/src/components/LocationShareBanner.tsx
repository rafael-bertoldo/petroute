import { StyleSheet, Text, View } from 'react-native';

import type { LocationShareStatus } from '../location/shareLocation';
import { radii, spacing, type AppTheme } from '../theme/tokens';

const COPY: Record<Exclude<LocationShareStatus, 'idle'>, string> = {
  sharing: 'Compartilhando localização',
  'permission-denied': 'Permissão de localização negada',
  unavailable: 'GPS indisponível',
  error: 'Localização indisponível',
};

export function LocationShareBanner({
  status,
  theme,
}: {
  status: LocationShareStatus;
  theme: AppTheme;
}) {
  if (status === 'idle') return null;

  const sharing = status === 'sharing';
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        {
          backgroundColor: sharing ? theme.colors.infoSurface : theme.colors.surfaceMuted,
          borderColor: sharing ? theme.colors.info : theme.colors.border,
        },
      ]}
    >
      <Text style={[styles.text, { color: sharing ? theme.colors.info : theme.colors.textMuted }]}>
        {COPY[status]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  text: {
    fontSize: 14,
    fontWeight: '600',
  },
});
