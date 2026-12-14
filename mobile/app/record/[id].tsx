import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { PetRecord } from '../../src/api/types';
import { NavButton } from '../../src/components/NavButton';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { useRecord } from '../../src/hooks/useRecord';
import { useRecords } from '../../src/hooks/useRecords';
import { formatPickupDate } from '../../src/lib/date';
import { isActiveTrip } from '../../src/lib/driverPriority';
import { formatPetNames } from '../../src/lib/petNames';
import {
  formatBrl,
  getPaymentLabel,
  resolvePaymentStatus,
} from '../../src/lib/payment';
import { getOperationalStatus, isCompletedRecord } from '../../src/lib/status';
import {
  minTouchTarget,
  radii,
  spacing,
  type AppTheme,
} from '../../src/theme/tokens';

/**
 * Read-only record detail (card A6).
 *
 * There is no `GET /api/records/:id` endpoint, so the screen derives the
 * record from the cached list through `useRecord`. `useRecords` is only used
 * here to expose the same query's `refetch` for the first-load retry.
 * Status actions and the `Retornando a loja` toggle belong to card A7, and the
 * Waze link belongs to card A8.
 */
export default function RecordDetailScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const recordId = typeof rawId === 'string' ? rawId : '';

  const lookup = useRecord(recordId);
  const { refetch } = useRecords();

  const record = lookup.status === 'found' ? lookup.record : undefined;
  const title = record?.pets.join(' · ') || 'Detalhe';

  function goBackToHome() {
    // Deep links can open this route directly, so fall back to home when
    // there is no in-app history to pop.
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }

  let content: ReactNode;

  if (!recordId) {
    // A missing id can never match a record, even while the list is loading.
    content = <NotFoundState theme={theme} onBack={goBackToHome} />;
  } else if (lookup.status === 'loading') {
    content = <LoadingState theme={theme} />;
  } else if (lookup.status === 'error') {
    content = (
      <ErrorState
        theme={theme}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  } else if (lookup.record) {
    // A background refetch failure keeps the cached record on screen: the A4
    // lookup only reports `error` when there is no data at all.
    content = (
      <DetailContent
        record={lookup.record}
        theme={theme}
        onBack={goBackToHome}
      />
    );
  } else {
    content = <NotFoundState theme={theme} onBack={goBackToHome} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Stack.Screen options={{ title }} />
      {content}
    </View>
  );
}

function LoadingState({ theme }: { theme: AppTheme }) {
  return (
    <StateScreen theme={theme}>
      <ActivityIndicator
        testID="record-detail-loading"
        size="large"
        color={theme.colors.primary}
      />
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.stateText, { color: theme.colors.text }]}
      >
        Carregando cadastro...
      </Text>
    </StateScreen>
  );
}

function ErrorState({
  theme,
  onRetry,
}: {
  theme: AppTheme;
  onRetry: () => void;
}) {
  return (
    <StateScreen theme={theme}>
      <View
        style={[
          styles.errorPanel,
          {
            backgroundColor: theme.colors.dangerSurface,
            borderColor: theme.colors.danger,
          },
        ]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.stateText, { color: theme.colors.danger }]}
        >
          Não foi possível carregar o cadastro.
        </Text>
      </View>
      <NavButton label="Tentar novamente" onPress={onRetry} />
    </StateScreen>
  );
}

function NotFoundState({
  theme,
  onBack,
}: {
  theme: AppTheme;
  onBack: () => void;
}) {
  return (
    <StateScreen theme={theme}>
      <Text
        accessibilityLiveRegion="polite"
        accessibilityRole="header"
        style={[styles.stateTitle, { color: theme.colors.text }]}
      >
        Registro não encontrado.
      </Text>
      <Text style={[styles.stateText, { color: theme.colors.textMuted }]}>
        Ele pode ter sido removido pela recepção.
      </Text>
      <NavButton
        label="Voltar para Pets do dia"
        variant="secondary"
        onPress={onBack}
      />
    </StateScreen>
  );
}

function StateScreen({
  theme,
  children,
}: {
  theme: AppTheme;
  children: ReactNode;
}) {
  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.stateContent}
      contentInsetAdjustmentBehavior="automatic"
    >
      {children}
    </ScrollView>
  );
}

function DetailContent({
  record,
  theme,
  onBack,
}: {
  record: PetRecord;
  theme: AppTheme;
  onBack: () => void;
}) {
  const operationalStatus = getOperationalStatus(record);
  const activeTrip = isActiveTrip(record);
  const completed = isCompletedRecord(record);
  const paymentStatus = resolvePaymentStatus(record);
  const toneColor =
    operationalStatus.tone === 'success'
      ? theme.colors.success
      : operationalStatus.tone === 'info'
        ? theme.colors.info
        : theme.colors.textMuted;

  const pickupDate = record.pickupDate.trim()
    ? formatPickupDate(record.pickupDate)
    : 'Não informada';
  const pickupTime = record.pickupTime.trim() || 'Não informado';
  const observations =
    record.observations && record.observations.trim().length > 0
      ? record.observations
      : 'Nenhuma observação';

  return (
    <ScrollView
      testID="record-detail"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      <View
        style={[
          styles.statusBlock,
          {
            backgroundColor: theme.colors.surface,
            borderColor: activeTrip ? theme.colors.info : theme.colors.border,
          },
        ]}
      >
        <View style={styles.statusRow}>
          {activeTrip && (
            <View
              style={[
                styles.badge,
                { backgroundColor: theme.colors.infoSurface },
              ]}
            >
              <Text style={[styles.badgeText, { color: theme.colors.info }]}>
                Em rota
              </Text>
            </View>
          )}
          <Text style={[styles.statusText, { color: toneColor }]}>
            Status: {operationalStatus.label}
          </Text>
        </View>
        {completed && (
          <Text
            style={[styles.completedNote, { color: theme.colors.textMuted }]}
          >
            Retirada coletada · Devolução entregue
          </Text>
        )}
      </View>

      <Section theme={theme} title="Pets">
        {record.pets.length > 0 ? (
          <View
            accessible
            accessibilityLabel={`Pets: ${formatPetNames(record.pets)}`}
            style={styles.chipRow}
          >
            {record.pets.map((pet, index) => (
              <View
                key={`${pet}-${index}`}
                style={[
                  styles.chip,
                  { backgroundColor: theme.colors.surfaceMuted },
                ]}
              >
                <Text style={[styles.chipText, { color: theme.colors.text }]}>
                  {pet}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.value, { color: theme.colors.textMuted }]}>
            Nenhum pet informado
          </Text>
        )}
      </Section>

      <Section theme={theme} title="Tutor">
        <Text style={[styles.value, { color: theme.colors.text }]}>
          {record.tutor || 'Não informado'}
        </Text>
      </Section>

      <Section theme={theme} title="Endereço">
        <Text selectable style={[styles.value, { color: theme.colors.text }]}>
          {record.address || 'Não informado'}
        </Text>
      </Section>

      <Section theme={theme} title="Data da coleta">
        <Text style={[styles.value, { color: theme.colors.text }]}>
          {pickupDate}
        </Text>
      </Section>

      <Section theme={theme} title="Horário da coleta">
        <Text style={[styles.value, { color: theme.colors.text }]}>
          {pickupTime}
        </Text>
      </Section>

      <Section theme={theme} title="Observações">
        <Text style={[styles.value, { color: theme.colors.text }]}>
          {observations}
        </Text>
      </Section>

      <Section theme={theme} title="Pagamento">
        <Text style={[styles.value, { color: theme.colors.text }]}>
          {getPaymentLabel(record)}
        </Text>
        {paymentStatus === 'pendente' && record.outstandingAmount != null && (
          <Field
            theme={theme}
            label="Valor pendente"
            value={formatBrl(record.outstandingAmount)}
          />
        )}
      </Section>

      <NavButton
        label="Voltar para Pets do dia"
        variant="secondary"
        onPress={onBack}
        style={styles.backButton}
      />
    </ScrollView>
  );
}

function Section({
  theme,
  title,
  children,
}: {
  theme: AppTheme;
  title: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[styles.sectionTitle, { color: theme.colors.textMuted }]}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function Field({
  theme,
  label,
  value,
  selectable = false,
}: {
  theme: AppTheme;
  label: string;
  value: string;
  selectable?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: theme.colors.textMuted }]}>
        {label}
      </Text>
      <Text
        selectable={selectable}
        style={[styles.fieldValue, { color: theme.colors.text }]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.lg,
  },
  statusBlock: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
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
  statusText: {
    fontSize: 17,
    fontWeight: '700',
  },
  completedNote: {
    fontSize: 15,
    lineHeight: 22,
  },
  section: {
    gap: spacing.xs,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  chipText: {
    fontSize: 15,
    fontWeight: '600',
  },
  value: {
    fontSize: 16,
    lineHeight: 23,
  },
  field: {
    gap: spacing.xs / 2,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  fieldValue: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '600',
  },
  backButton: {
    marginTop: spacing.sm,
    minHeight: minTouchTarget,
  },
  stateContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  stateTitle: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateText: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  errorPanel: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.md,
  },
});
