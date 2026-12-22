/**
 * Non-blocking connectivity notice (card A9).
 *
 * It is rendered inline at the top of the list/detail screen, never as an
 * overlay or full-screen state: cached data stays readable and interactive
 * while the app is offline. It disappears as soon as connectivity returns.
 */

import { StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '../hooks/useAppTheme';
import { radii, spacing } from '../theme/tokens';

export const OFFLINE_BANNER_MESSAGE = 'Sem conexão. Tentando reconectar...';
export const BIND_OFFLINE_BANNER_MESSAGE = 'Sem conexão. O vínculo precisa de internet.';

export function OfflineBanner({
  visible,
  message = OFFLINE_BANNER_MESSAGE,
}: {
  visible: boolean;
  message?: string;
}) {
  const theme = useAppTheme();

  if (!visible) {
    return null;
  }

  return (
    <View
      testID="offline-banner"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        {
          backgroundColor: theme.colors.surfaceMuted,
          borderColor: theme.colors.border,
        },
      ]}
    >
      <Text style={[styles.text, { color: theme.colors.textMuted }]}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
  },
  text: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    fontWeight: '600',
  },
});
