import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PetRecord } from '../api/types';
import { useAppTheme } from '../hooks/useAppTheme';
import { formatPickupDate } from '../lib/date';
import { isActiveTrip } from '../lib/driverPriority';
import { formatRoundTripEstimate } from '../lib/estimate';
import { formatPetNames } from '../lib/petNames';
import { getOperationalStatus } from '../lib/status';
import { minTouchTarget, radii, spacing } from '../theme/tokens';

type RecordCardProps = {
  record: PetRecord;
  onPress: () => void;
};

/**
 * Read-only daily-list card. It intentionally has no status controls: card A7
 * owns pickup/return mutations and the `Retornando a loja` toggle, and card A8
 * owns the Waze deep link.
 */
export function RecordCard({ record, onPress }: RecordCardProps) {
  const theme = useAppTheme();
  const operationalStatus = getOperationalStatus(record);
  const activeTrip = isActiveTrip(record);
  const estimateLabel = formatRoundTripEstimate(record);

  const toneColor =
    operationalStatus.tone === 'success'
      ? theme.colors.success
      : operationalStatus.tone === 'info'
        ? theme.colors.info
        : theme.colors.textMuted;

  const accessibilityLabel = [
    formatPetNames(record.pets),
    `Tutor: ${record.tutor}`,
    activeTrip ? 'Em rota' : null,
    `Distância e tempo ida e volta: ${estimateLabel}`,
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
          backgroundColor: theme.colors.surface,
          borderColor: activeTrip ? theme.colors.info : theme.colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.heading}>
        <View style={styles.identity}>
          <Text style={[styles.pets, { color: theme.colors.text }]}>
            {record.pets.join(' · ') || 'Sem pets'}
          </Text>
          <Text style={[styles.tutor, { color: theme.colors.textMuted }]}>
            Tutor: {record.tutor}
          </Text>
        </View>

        {activeTrip && (
          <View
            style={[styles.badge, { backgroundColor: theme.colors.infoSurface }]}
          >
            <Text style={[styles.badgeText, { color: theme.colors.info }]}>
              Em rota
            </Text>
          </View>
        )}
      </View>

      <Text
        numberOfLines={2}
        style={[styles.address, { color: theme.colors.text }]}
      >
        {record.address || 'Não informado'}
      </Text>

      <View style={styles.details}>
        <View style={styles.detail}>
          <Text style={[styles.detailLabel, { color: theme.colors.textMuted }]}>
            Data da coleta
          </Text>
          <Text style={[styles.detailValue, { color: theme.colors.text }]}>
            {formatPickupDate(record.pickupDate)}
          </Text>
        </View>
        <View style={styles.detail}>
          <Text style={[styles.detailLabel, { color: theme.colors.textMuted }]}>
            Horário da coleta
          </Text>
          <Text style={[styles.detailValue, { color: theme.colors.text }]}>
            {record.pickupTime || 'Não informado'}
          </Text>
        </View>
      </View>

      <View style={styles.detail}>
        <Text style={[styles.detailLabel, { color: theme.colors.textMuted }]}>
          Distância e tempo (ida e volta)
        </Text>
        <Text
          testID={`record-estimate-${record.id}`}
          accessibilityLabel={`Distância e tempo ida e volta: ${estimateLabel}`}
          style={[styles.detailValue, { color: theme.colors.text }]}
        >
          {estimateLabel}
        </Text>
      </View>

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
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  identity: {
    flex: 1,
    gap: spacing.xs / 2,
  },
  pets: {
    fontSize: 18,
    fontWeight: '700',
  },
  tutor: {
    fontSize: 15,
  },
  badge: {
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  address: {
    fontSize: 15,
    lineHeight: 21,
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  detail: {
    gap: spacing.xs / 2,
  },
  detailLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  detailValue: {
    fontSize: 15,
    fontWeight: '600',
  },
  status: {
    fontSize: 14,
    fontWeight: '600',
  },
});
