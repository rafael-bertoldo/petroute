import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { STATUS_ERROR_MESSAGE } from '../../src/api/records';
import type { PetRecord, RecordStatusPatch } from '../../src/api/types';
import { ActionButton } from '../../src/components/ActionButton';
import { BrandBackdrop } from '../../src/components/BrandBackdrop';
import { NavButton } from '../../src/components/NavButton';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { useIsOnline } from '../../src/hooks/useIsOnline';
import { useRecord } from '../../src/hooks/useRecord';
import { useRecordStatusMutation } from '../../src/hooks/useRecordStatusMutation';
import { useRecords } from '../../src/hooks/useRecords';
import { formatPickupDate } from '../../src/lib/date';
import { isActiveTrip } from '../../src/lib/driverPriority';
import { formatRoundTripEstimate } from '../../src/lib/estimate';
import { formatPetNames } from '../../src/lib/petNames';
import {
  formatBrl,
  getPaymentLabel,
  resolvePaymentStatus,
} from '../../src/lib/payment';
import { getOperationalStatus, isCompletedRecord } from '../../src/lib/status';
import { openWaze, WAZE_ERROR_MESSAGE } from '../../src/lib/waze';
import {
  minTouchTarget,
  radii,
  spacing,
  type AppTheme,
} from '../../src/theme/tokens';

/**
 * Record detail (cards A6/A7).
 *
 * There is no `GET /api/records/:id` endpoint, so the screen derives the
 * record from the cached list through `useRecord`. `useRecords` is only used
 * here to expose the same query's `refetch` for the first-load retry.
 *
 * Card A7 adds the pickup/return transition controls in the detail screen
 * only: list cards stay read-only to avoid accidental taps while driving.
 * Mutations are optimistic, roll back on `ApiError`, and reconcile with the
 * 2 s poll. The Waze link belongs to card A8.
 */
export default function RecordDetailScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const online = useIsOnline();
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
    <BrandBackdrop>
      <View style={[styles.screen, { backgroundColor: 'transparent' }]}>
        <Stack.Screen options={{ title }} />
        <OfflineBanner visible={!online} />
        {content}
      </View>
    </BrandBackdrop>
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
      style={{ backgroundColor: 'transparent' }}
      contentContainerStyle={styles.stateContent}
      contentInsetAdjustmentBehavior="automatic"
    >
      {children}
    </ScrollView>
  );
}

type StatusControl = 'pickup' | 'return';

function StatusControlRow({
  theme,
  control,
  label,
  doneLabel,
  status,
  pendingControl,
  fieldError,
  onAction,
}: {
  theme: AppTheme;
  control: StatusControl;
  label: string;
  doneLabel: string;
  status: PetRecord['pickupStatus'] | PetRecord['returnStatus'];
  pendingControl: StatusControl | null;
  fieldError: string | undefined;
  onAction: (control: StatusControl, patch: RecordStatusPatch) => void;
}) {
  const isDone = status === 'coletado' || status === 'entregue';

  return (
    <View style={styles.statusAction}>
      {pendingControl === control ? (
        <ActionButton
          testID={`${control}-status-action`}
          label="Atualizando status..."
          disabled
          busy
          onPress={() => undefined}
        />
      ) : isDone ? (
        <Text
          testID={`${control}-status-done`}
          style={[styles.statusDone, { color: theme.colors.textMuted }]}
        >
          {doneLabel}
        </Text>
      ) : (
        <ActionButton
          testID={`${control}-status-action`}
          label={label}
          disabled={pendingControl !== null}
          onPress={() =>
            onAction(
              control,
              control === 'pickup'
                ? { pickupStatus: status === 'pendente' ? 'a_caminho' : 'coletado' }
                : { returnStatus: status === 'pendente' ? 'a_caminho' : 'entregue' },
            )
          }
        />
      )}
      {fieldError ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.statusFieldError, { color: theme.colors.danger }]}
        >
          {fieldError}
        </Text>
      ) : null}
    </View>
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
  const statusMutation = useRecordStatusMutation();
  const [pendingControl, setPendingControl] = useState<StatusControl | null>(
    null,
  );
  const [wazeFailed, setWazeFailed] = useState(false);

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

  const statusError = statusMutation.isError ? statusMutation.error : null;
  // The generic copy is always shown; the server message is added only when it
  // carries different information (for example `Cadastro não encontrado.`).
  const specificStatusError =
    statusError && statusError.message !== STATUS_ERROR_MESSAGE
      ? statusError.message
      : null;

  async function runStatusAction(
    control: StatusControl,
    patch: RecordStatusPatch,
  ) {
    if (pendingControl !== null) {
      return;
    }

    setPendingControl(control);
    try {
      await statusMutation.mutateAsync({ id: record.id, patch });
    } catch {
      // The rollback is done by the hook; `statusMutation.error` renders the
      // `ApiError` (message + per-field validation) below.
    } finally {
      setPendingControl(null);
    }
  }

  async function runOpenWaze() {
    setWazeFailed(false);
    // `openWaze` never throws: it returns a result so a missing Waze app (or
    // both URLs failing) stays a non-blocking inline message.
    const result = await openWaze(
      record.address,
      undefined,
      record.latitude != null && record.longitude != null
        ? { latitude: record.latitude, longitude: record.longitude }
        : null,
    );
    if (!result.ok) {
      setWazeFailed(true);
    }
  }

  const hasAddress = record.address.trim().length > 0;

  const pickupDate = record.pickupDate.trim()
    ? formatPickupDate(record.pickupDate)
    : 'Não informada';
  const pickupTime = record.pickupTime.trim() || 'Não informado';
  const observations =
    record.observations && record.observations.trim().length > 0
      ? record.observations
      : 'Nenhuma observação';
  const estimateLabel = formatRoundTripEstimate(record);

  return (
    <ScrollView
      testID="record-detail"
      style={{ backgroundColor: 'transparent' }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      <View
        style={[
          styles.statusBlock,
          {
            backgroundColor: activeTrip ? theme.colors.infoSurface : theme.colors.surface,
            borderColor: activeTrip ? theme.colors.infoBorder : theme.colors.border,
            borderLeftWidth: activeTrip ? 4 : StyleSheet.hairlineWidth,
            borderLeftColor: activeTrip ? theme.colors.info : theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.timeHero, { color: theme.colors.text }]}>
          {pickupTime}
        </Text>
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
        <Text style={[styles.addressHero, { color: theme.colors.text }]}>
          {record.address || 'Endereço não informado'}
        </Text>
        {completed && (
          <Text
            style={[styles.completedNote, { color: theme.colors.textMuted }]}
          >
            Retirada coletada · Devolução entregue
          </Text>
        )}
      </View>

      {!completed && (
        <View testID="status-actions" style={styles.actionsBlock}>
          <StatusControlRow
            theme={theme}
            control="pickup"
            label={
              record.pickupStatus === 'pendente'
                ? 'Retirada: marcar a caminho'
                : 'Retirada: marcar coletado'
            }
            doneLabel="Retirada: coletado"
            status={record.pickupStatus}
            pendingControl={pendingControl}
            fieldError={statusError?.fields.pickupStatus}
            onAction={(control, patch) => {
              void runStatusAction(control, patch);
            }}
          />
          <StatusControlRow
            theme={theme}
            control="return"
            label={
              record.returnStatus === 'pendente'
                ? 'Devolução: marcar a caminho'
                : 'Devolução: marcar entregue'
            }
            doneLabel="Devolução: entregue"
            status={record.returnStatus}
            pendingControl={pendingControl}
            fieldError={statusError?.fields.returnStatus}
            onAction={(control, patch) => {
              void runStatusAction(control, patch);
            }}
          />
          {statusError && (
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.statusErrorPanel,
                {
                  backgroundColor: theme.colors.dangerSurface,
                  borderColor: theme.colors.danger,
                },
              ]}
            >
              <Text
                style={[styles.statusErrorText, { color: theme.colors.danger }]}
              >
                {STATUS_ERROR_MESSAGE}
              </Text>
              {specificStatusError && (
                <Text
                  style={[
                    styles.statusErrorText,
                    { color: theme.colors.danger },
                  ]}
                >
                  {specificStatusError}
                </Text>
              )}
            </View>
          )}
        </View>
      )}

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
        {hasAddress && (
          <ActionButton
            testID="waze-action"
            variant={activeTrip ? 'primary' : 'secondary'}
            label="Abrir no Waze"
            accessibilityLabel={`Abrir endereço no Waze: ${record.address.trim()}`}
            onPress={() => {
              void runOpenWaze();
            }}
            style={styles.wazeButton}
          />
        )}
        {wazeFailed && (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.wazeError, { color: theme.colors.danger }]}
          >
            {WAZE_ERROR_MESSAGE}
          </Text>
        )}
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

      <Section theme={theme} title="Distância e tempo (ida e volta)">
        <Text
          testID="record-estimate"
          accessibilityLabel={`Distância e tempo ida e volta: ${estimateLabel}`}
          style={[styles.value, { color: theme.colors.text }]}
        >
          {estimateLabel}
        </Text>
        <Text style={[styles.estimateHint, { color: theme.colors.textMuted }]}>
          Estimativa da rota loja ↔ tutor.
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
  timeHero: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  addressHero: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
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
  actionsBlock: {
    gap: spacing.md,
  },
  statusAction: {
    gap: spacing.xs,
  },
  statusDone: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '600',
  },
  statusFieldError: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  statusErrorPanel: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  statusErrorText: {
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
  wazeButton: {
    marginTop: spacing.xs,
  },
  wazeError: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  estimateHint: {
    fontSize: 13,
    lineHeight: 18,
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
