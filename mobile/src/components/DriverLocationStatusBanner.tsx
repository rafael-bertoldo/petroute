import { StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '../hooks/useAppTheme';
import type { DriverLocationSharingStatus } from '../location/driverLocationSharing';
import { radii, spacing } from '../theme/tokens';

type Props = {
  status: DriverLocationSharingStatus;
};

type StatusCopy = {
  label: string;
  tone: 'info' | 'warning' | 'danger' | 'muted';
};

export function getDriverLocationStatusCopy(
  status: DriverLocationSharingStatus,
): StatusCopy | null {
  switch (status) {
    case 'sharing':
      return { label: 'Compartilhando localização', tone: 'info' };
    case 'waiting_connection':
      return { label: 'Aguardando conexão para enviar localização...', tone: 'warning' };
    case 'requesting_permission':
      return { label: 'Solicitando permissão de localização...', tone: 'muted' };
    case 'permission_denied':
      return { label: 'Permissão de localização negada', tone: 'danger' };
    case 'unavailable':
      return { label: 'Localização indisponível. Ative o GPS/serviço de localização.', tone: 'danger' };
    case 'error':
      return { label: 'Não foi possível compartilhar a localização.', tone: 'danger' };
    case 'idle':
    default:
      return null;
  }
}

export function DriverLocationStatusBanner({ status }: Props) {
  const theme = useAppTheme();
  const copy = getDriverLocationStatusCopy(status);
  if (!copy) return null;

  const palette = {
    info: {
      bg: theme.colors.surfaceMuted,
      border: theme.colors.primary,
      text: theme.colors.primary,
    },
    warning: {
      bg: theme.colors.surfaceMuted,
      border: theme.colors.accent,
      text: theme.colors.text,
    },
    danger: {
      bg: theme.colors.dangerSurface,
      border: theme.colors.danger,
      text: theme.colors.danger,
    },
    muted: {
      bg: theme.colors.surfaceMuted,
      border: theme.colors.border,
      text: theme.colors.textMuted,
    },
  }[copy.tone];

  return (
    <View
      testID="driver-location-status-banner"
      accessibilityRole="status"
      accessibilityLiveRegion="polite"
      accessibilityLabel={copy.label}
      style={[styles.banner, { backgroundColor: palette.bg, borderColor: palette.border }]}
    >
      <Text style={[styles.text, { color: palette.text }]}>{copy.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  text: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    fontWeight: '600',
  },
});
