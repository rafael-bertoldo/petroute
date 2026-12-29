import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PetRecord } from '../api/types';
import { useAppTheme } from '../hooks/useAppTheme';
import { formatPickupDate } from '../lib/date';
import { isActiveTrip } from '../lib/driverPriority';
import { formatRoundTripEstimate } from '../lib/estimate';
import { formatPetNames } from '../lib/petNames';
import { getPaymentLabel } from '../lib/payment';
import { getOperationalStatus } from '../lib/status';
import { minTouchTarget, radii, spacing, type } from '../theme/tokens';

type RecordCardProps = {
  record: PetRecord;
  onPress: () => void;
};

/**
 * Read-only daily-list card. Status controls and Waze live on the detail screen.
 */
export function RecordCard({ record, onPress }: RecordCardProps) {
  const theme = useAppTheme();
  const operationalStatus = getOperationalStatus(record);
  const activeTrip = isActiveTrip(record);
  const estimateLabel = formatRoundTripEstimate(record);
  const paymentLabel = getPaymentLabel(record);
  const trimmedObservations = record.observations?.trim() ?? '';
  const hasObservations = trimmedObservations.length > 0;

  const toneColor =
    operationalStatus.tone === 'success'
      ? theme.colors.success
      : operationalStatus.tone === 'info'
        ? theme.colors.info
        : theme.colors.textMuted;

  const toneSurface =
    operationalStatus.tone === 'success'
      ? theme.colors.successSurface
      : operationalStatus.tone === 'info'
        ? theme.colors.infoSurface
        : theme.colors.surfaceMuted;

  const accessibilityLabel = [
    formatPetNames(record.pets),
    `Tutor: ${record.tutor}`,
    activeTrip ? 'Em rota' : null,
    `Distância e tempo ida e volta: ${estimateLabel}`,
    hasObservations ? `Observações: ${trimmedObservations}` : null,
    `Status: ${operationalStatus.label}`,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <Pressable
      testID={`record-card-${record.id}`}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: activeTrip ? theme.colors.infoSurface : theme.colors.surface,
          borderColor: activeTrip ? theme.colors.infoBorder : theme.colors.border,
          opacity: pressed ? 0.92 : 1,
        },
        activeTrip && {
          borderLeftWidth: 4,
          borderLeftColor: theme.colors.info,
        },
      ]}
    >
      <View style={styles.heading}>
        <Text style={[styles.time, { color: theme.colors.text }]}>
          {record.pickupTime || 'Sem horário'}
        </Text>
        <View style={[styles.badge, { backgroundColor: toneSurface }]}>
          <Text style={[styles.badgeText, { color: toneColor }]}>
            {activeTrip ? 'Em rota' : operationalStatus.label}
          </Text>
        </View>
      </View>

      <Text style={[styles.pets, { color: theme.colors.text }]}>
        {record.pets.join(' · ') || 'Sem pets'}
      </Text>
      <Text style={[styles.tutor, { color: theme.colors.textMuted }]}>
        Tutor: {record.tutor}
      </Text>

      <Text
        numberOfLines={2}
        style={[styles.address, { color: theme.colors.text }]}
      >
        {record.address || 'Não informado'}
      </Text>
      {hasObservations ? (
        <Text
          testID={`record-observations-${record.id}`}
          numberOfLines={2}
          style={[styles.observations, { color: theme.colors.textMuted }]}
        >
          {trimmedObservations}
        </Text>
      ) : null}

      <View style={styles.metaRow}>
        <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
          {formatPickupDate(record.pickupDate)}
        </Text>
        <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
          {paymentLabel}
        </Text>
      </View>

      <Text
        testID={`record-estimate-${record.id}`}
        accessibilityLabel={`Distância e tempo ida e volta: ${estimateLabel}`}
        style={[styles.estimate, { color: theme.colors.textMuted }]}
      >
        Ida e volta: {estimateLabel}
      </Text>

      <Text style={[styles.status, { color: toneColor }]}>
        Status: {operationalStatus.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: minTouchTarget,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  time: {
    fontSize: type.display,
    fontWeight: '800',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  badge: {
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    maxWidth: 160,
  },
  badgeText: {
    fontSize: type.caption,
    fontWeight: '700',
  },
  pets: {
    fontSize: type.title,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  tutor: {
    fontSize: type.body,
  },
  address: {
    fontSize: type.body,
    lineHeight: 21,
  },
  observations: {
    fontSize: type.caption,
    lineHeight: 18,
    fontWeight: '500',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  meta: {
    fontSize: type.caption,
    fontWeight: '600',
  },
  estimate: {
    fontSize: type.caption,
    fontWeight: '600',
  },
  status: {
    fontSize: type.body,
    fontWeight: '700',
  },
});
