import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PetRecord } from '../api/types';
import { useAppTheme } from '../hooks/useAppTheme';
import { formatPickupDate } from '../lib/date';
import { isActiveTrip } from '../lib/driverPriority';
import { formatRoundTripEstimate } from '../lib/estimate';
import { formatPetNames } from '../lib/petNames';
import { getOperationalStatus } from '../lib/status';
import { minTouchTarget, radii, spacing, type } from '../theme/tokens';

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
          borderColor: activeTrip ? theme.colors.infoBorder : theme.colors.border,
          opacity: pressed ? 0.92 : 1,
        },
        activeTrip && {
          borderLeftWidth: 4,
          borderLeftColor: theme.colors.info,
          backgroundColor: theme.colors.infoSurface,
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

      <View
        style={[
          styles.primaryCue,
          { backgroundColor: theme.colors.primary },
        ]}
      >
        <Text style={[styles.primaryCueText, { color: theme.colors.onPrimary }]}>
          Abrir parada
        </Text>
      </View>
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
    fontSize: type.title,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  tutor: {
    fontSize: type.body,
  },
  badge: {
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  badgeText: {
    fontSize: type.caption,
    fontWeight: '700',
  },
  address: {
    fontSize: type.body,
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
    fontSize: type.caption,
    fontWeight: '700',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },
  detailValue: {
    fontSize: type.body,
    fontWeight: '600',
  },
  status: {
    fontSize: type.body,
    fontWeight: '700',
  },
  primaryCue: {
    marginTop: spacing.xs,
    minHeight: minTouchTarget,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  primaryCueText: {
    fontSize: type.bodyStrong,
    fontWeight: '700',
  },
});
