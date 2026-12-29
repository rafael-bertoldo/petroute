import { useRouter } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BrandBackdrop } from '../src/components/BrandBackdrop';
import { LocationShareBanner } from '../src/components/LocationShareBanner';
import { NavButton } from '../src/components/NavButton';
import { OfflineBanner } from '../src/components/OfflineBanner';
import { RecordCard } from '../src/components/RecordCard';
import { ReturningToggle } from '../src/components/ReturningToggle';
import { useLocationShareStatus } from '../src/hooks/useDriverLocationShare';
import { useAppTheme } from '../src/hooks/useAppTheme';
import { useIsOnline } from '../src/hooks/useIsOnline';
import { useRecords } from '../src/hooks/useRecords';
import { useReturningToStoreMutation } from '../src/hooks/useReturningToStoreMutation';
import { useRouteMetrics } from '../src/hooks/useRouteMetrics';
import { getTodayIsoDate } from '../src/lib/date';
import { sortActiveTripRecords } from '../src/lib/driverPriority';
import { formatKm, formatRouteTotals, stopKey } from '../src/lib/route';
import { offerReturningWazePrompt } from '../src/lib/returningWazePrompt';
import { isCompletedRecord } from '../src/lib/status';
import {
  minTouchTarget,
  radii,
  spacing,
  type AppTheme,
} from '../src/theme/tokens';

type Segment = 'active' | 'concluded';

const SEGMENT_LABELS: Record<Segment, string> = {
  active: 'Em andamento',
  concluded: 'Concluídas',
};

function StateScreen({
  theme,
  offline,
  children,
}: {
  theme: AppTheme;
  offline: boolean;
  children: ReactNode;
}) {
  return (
    <BrandBackdrop>
      <View style={[styles.screen, { backgroundColor: 'transparent' }]}>
        <OfflineBanner visible={offline} />
        <View style={styles.stateContent}>{children}</View>
      </View>
    </BrandBackdrop>
  );
}

function LoadingScreen({
  theme,
  offline,
}: {
  theme: AppTheme;
  offline: boolean;
}) {
  return (
    <StateScreen theme={theme} offline={offline}>
      <ActivityIndicator
        testID="records-loading"
        size="large"
        color={theme.colors.primary}
      />
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.stateText, { color: theme.colors.text }]}
      >
        Carregando cadastros...
      </Text>
    </StateScreen>
  );
}

export default function HomeScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const online = useIsOnline();
  const { data, isPending, isError, refetch } = useRecords();
  const returningMutation = useReturningToStoreMutation();
  const [segment, setSegment] = useState<Segment>('active');
  const [refreshing, setRefreshing] = useState(false);
  // Sync lock: `isPending` only flips after a re-render, so a double tap in the
  // same frame would otherwise fire two PATCHes (and two Waze offers).
  const returningToggleLockRef = useRef(false);

  const returningToStore = data?.returningToStore ?? false;
  const locationShareStatus = useLocationShareStatus();

  function handleReturningToggle() {
    if (returningMutation.isPending || returningToggleLockRef.current) {
      return;
    }

    // Always send the inverted current value (MOBILE.md §3.3). The optimistic
    // flip and the rollback live in the hook; the error copy is rendered by
    // `ReturningToggle`. The Waze offer runs only after the server confirms a
    // false → true activation from this tap — never on deactivate, error,
    // poll/socket, or a cold start that already has the flag on.
    returningToggleLockRef.current = true;
    const nextValue = !returningToStore;
    const shopAddress = data?.shopAddress;
    void returningMutation
      .mutateAsync(nextValue)
      .then((confirmed) => {
        if (nextValue && confirmed) {
          offerReturningWazePrompt({ shopAddress });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        returningToggleLockRef.current = false;
      });
  }

  const items = data?.items ?? [];
  const today = getTodayIsoDate();
  const savedPlan = data?.routePlan?.routeDate === today ? data.routePlan : null;
  const { metrics, refresh: refreshMetrics } = useRouteMetrics(
    savedPlan != null,
    savedPlan ? `${savedPlan.version}:${savedPlan.updatedAt}` : null,
  );
  const planVisits = savedPlan
    ? savedPlan.stops.flatMap((stop) => {
        const record = items.find((item) => item.id === stop.recordId);
        return record ? [{ record, kind: stop.kind, sequence: stop.sequence }] : [];
      })
    : [];
  const todayItems = items.filter((record) => record.pickupDate === today);
  const planRecordIds = new Set(planVisits.map((visit) => visit.record.id));
  const listedToday = [
    ...planVisits.map((visit) => visit.record),
    ...todayItems.filter((record) => !planRecordIds.has(record.id)),
  ];
  const uniqueListed = listedToday.filter(
    (record, index) => listedToday.findIndex((item) => item.id === record.id) === index,
  );
  const leftoverActive = sortActiveTripRecords(
    todayItems.filter((record) => !isCompletedRecord(record) && !planRecordIds.has(record.id)),
  );
  const activeItems = uniqueListed.filter((record) => !isCompletedRecord(record));
  const concludedItems = todayItems.filter(isCompletedRecord);

  const visibleVisits =
    segment === 'active' ? planVisits.filter((visit) => !isCompletedRecord(visit.record)) : [];
  const segmentRecords = segment === 'active' ? activeItems : concludedItems;
  const visibleRecords =
    segment === 'active' && visibleVisits.length > 0
      ? [...visibleVisits.map((visit) => visit.record), ...leftoverActive]
      : segment === 'active'
        ? sortActiveTripRecords(segmentRecords)
        : segmentRecords;

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
      await refreshMetrics();
    } finally {
      setRefreshing(false);
    }
  }, [refetch, refreshMetrics]);

  if (isPending) {
    return <LoadingScreen theme={theme} offline={!online} />;
  }

  // A first-load failure has no data to show. Failures after the first success
  // keep the last list on screen and are deliberately silent (MOBILE.md §4).
  if (isError && data === undefined) {
    return (
      <StateScreen theme={theme} offline={!online}>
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
            Não foi possível carregar os cadastros.
          </Text>
        </View>
        <NavButton
          label="Tentar novamente"
          onPress={() => {
            void refetch();
          }}
        />
      </StateScreen>
    );
  }

  if (data === undefined) {
    return <LoadingScreen theme={theme} offline={!online} />;
  }

  if (uniqueListed.length === 0) {
    return (
      <StateScreen theme={theme} offline={!online}>
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.stateText, { color: theme.colors.textMuted }]}
        >
          Não há pets agendados hoje
        </Text>
      </StateScreen>
    );
  }

  const emptyMessage =
    segment === 'active'
      ? 'Nenhum cadastro ativo para hoje.'
      : 'Nenhum cadastro concluído para hoje.';

  return (
    <BrandBackdrop>
    <View style={[styles.screen, { backgroundColor: 'transparent' }]}>
      <OfflineBanner visible={!online} />
      <LocationShareBanner status={locationShareStatus} theme={theme} />
      <ReturningToggle
        returningToStore={returningToStore}
        pending={returningMutation.isPending}
        error={returningMutation.isError}
        onPress={handleReturningToggle}
      />

      <View
        accessibilityRole="tablist"
        accessibilityLabel="Cadastros do motorista"
        style={[
          styles.segments,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        {(Object.keys(SEGMENT_LABELS) as Segment[]).map((key) => {
          const selected = segment === key;
          const count =
            key === 'active' ? activeItems.length : concludedItems.length;

          return (
            <Pressable
              key={key}
              testID={`segment-${key}`}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${SEGMENT_LABELS[key]}, ${count} cadastro${
                count === 1 ? '' : 's'
              }`}
              onPress={() => setSegment(key)}
              style={({ pressed }) => [
                styles.segment,
                {
                  backgroundColor: selected
                    ? theme.colors.primary
                    : theme.colors.surface,
                  borderColor: selected
                    ? theme.colors.primary
                    : theme.colors.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.segmentLabel,
                  {
                    color: selected
                      ? theme.colors.onPrimary
                      : theme.colors.text,
                  },
                ]}
              >
                {SEGMENT_LABELS[key]}
              </Text>
              <View
                style={[
                  styles.countBadge,
                  {
                    backgroundColor: selected
                      ? theme.colors.onPrimary
                      : theme.colors.surfaceMuted,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.countText,
                    {
                      color: selected
                        ? theme.colors.primary
                        : theme.colors.textMuted,
                    },
                  ]}
                >
                  {count}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={visibleRecords}
        keyExtractor={(record, index) => {
          const visit = visibleVisits[index];
          return visit ? stopKey({ recordId: visit.record.id, kind: visit.kind }) : record.id;
        }}
        renderItem={({ item, index }) => {
          const visit = visibleVisits[index];
          const metric =
            visit && metrics && metrics.method
              ? metrics.stops.find((stop) => stopKey(stop) === stopKey({ recordId: visit.record.id, kind: visit.kind }))
              : undefined;
          const leftoverStart = !visit && visibleVisits.length > 0 && index === visibleVisits.length;
          return (
            <View>
              {visit ? (
                <Text
                  testID={`route-sequence-${visit.sequence}`}
                  style={[styles.todayTitle, { color: theme.colors.primary }]}
                >
                  {visit.sequence}
                </Text>
              ) : leftoverStart ? (
                <Text style={[styles.todayTitle, { color: theme.colors.textMuted }]}>
                  Fora da rota de hoje
                </Text>
              ) : null}
              <RecordCard
                record={item}
                onPress={() =>
                  router.push(`/record/${encodeURIComponent(item.id)}`)
                }
              />
              {metric?.distanceToNextKm != null ? (
                <Text style={[styles.emptyText, { color: theme.colors.textMuted }]}>
                  Cerca de {formatKm(metric.distanceToNextKm)} km até a próxima parada
                </Text>
              ) : null}
            </View>
          );
        }}
        ListHeaderComponent={
          <View style={styles.todayHeader}>
            <Text style={[styles.todayTitle, { color: theme.colors.text }]}>
              {segment === 'active' ? 'Em andamento hoje' : 'Concluídas hoje'}
            </Text>
            {segment === 'active' && metrics && metrics.method ? (
              <>
                <Text style={[styles.emptyText, { color: theme.colors.textMuted }]}>
                  {formatRouteTotals(
                    metrics.method,
                    metrics.totalDistanceKm,
                    metrics.totalDurationMin,
                  )}
                </Text>
                {'attribution' in metrics && metrics.attribution ? (
                  <Text style={[styles.emptyText, { color: theme.colors.textMuted }]}>
                    {metrics.attribution}
                  </Text>
                ) : null}
                <Text style={[styles.emptyText, { color: theme.colors.textMuted }]}>
                  O cálculo começa na loja.
                </Text>
              </>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text style={[styles.emptyText, { color: theme.colors.textMuted }]}>
            {emptyMessage}
          </Text>
        }
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        contentContainerStyle={styles.listContent}
        refreshing={refreshing}
        onRefresh={() => {
          void handleRefresh();
        }}
        style={styles.list}
      />
    </View>
    </BrandBackdrop>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  stateContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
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
  segments: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.lg,
  },
  segment: {
    flex: 1,
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  countBadge: {
    minWidth: 24,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 13,
    fontWeight: '700',
  },
  list: {
    flex: 1,
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  todayHeader: {
    marginBottom: spacing.md,
  },
  todayTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  emptyText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  separator: {
    height: spacing.sm,
  },
});
