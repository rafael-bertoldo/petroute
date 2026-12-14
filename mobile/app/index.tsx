import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { NavButton } from '../src/components/NavButton';
import { OfflineBanner } from '../src/components/OfflineBanner';
import { RecordCard } from '../src/components/RecordCard';
import { ReturningToggle } from '../src/components/ReturningToggle';
import { useAppTheme } from '../src/hooks/useAppTheme';
import { useIsOnline } from '../src/hooks/useIsOnline';
import { useRecords } from '../src/hooks/useRecords';
import { useReturningToStoreMutation } from '../src/hooks/useReturningToStoreMutation';
import {
  formatPickupDate,
  getRecordDates,
  reconcileRecordDate,
} from '../src/lib/date';
import { sortActiveTripRecords } from '../src/lib/driverPriority';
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

/**
 * Mirrors the web date tabs: keep the current selection while it exists,
 * otherwise reconcile to the earliest available date.
 */
function useReconciledRecordDate(dates: string[]) {
  const [current, setCurrent] = useState<string | null>(null);
  const datesKey = dates.join('\u0001');

  useEffect(() => {
    setCurrent((value) => reconcileRecordDate(value, dates));
    // `datesKey` is the stable identity of the date list; using the array
    // itself would reconcile on every poll even when the dates did not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datesKey]);

  const selected =
    current && dates.includes(current) ? current : (dates[0] ?? null);

  return [selected, setCurrent] as const;
}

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
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <OfflineBanner visible={offline} />
      <View style={styles.stateContent}>{children}</View>
    </View>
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

  const returningToStore = data?.returningToStore ?? false;

  function handleReturningToggle() {
    if (returningMutation.isPending) {
      return;
    }

    // Always send the inverted current value (MOBILE.md §3.3). The optimistic
    // flip and the rollback live in the hook; the error copy is rendered by
    // `ReturningToggle`.
    void returningMutation.mutateAsync(!returningToStore).catch(() => undefined);
  }

  const items = data?.items ?? [];
  const activeItems = items.filter((record) => !isCompletedRecord(record));
  const concludedItems = items.filter(isCompletedRecord);

  const activeDates = getRecordDates(activeItems);
  const concludedDates = getRecordDates(concludedItems);
  const [activeDate, setActiveDate] = useReconciledRecordDate(activeDates);
  const [concludedDate, setConcludedDate] = useReconciledRecordDate(concludedDates);

  const dates = segment === 'active' ? activeDates : concludedDates;
  const selectedDate = segment === 'active' ? activeDate : concludedDate;
  const segmentRecords = segment === 'active' ? activeItems : concludedItems;
  const visibleRecords =
    segment === 'active'
      ? sortActiveTripRecords(
          segmentRecords.filter((record) => record.pickupDate === selectedDate),
        )
      : segmentRecords.filter((record) => record.pickupDate === selectedDate);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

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

  if (items.length === 0) {
    return (
      <StateScreen theme={theme} offline={!online}>
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.stateText, { color: theme.colors.textMuted }]}
        >
          Nenhum cadastro ainda. Volte à recepção para cadastrar.
        </Text>
      </StateScreen>
    );
  }

  const selectedCounts = new Map<string, number>();
  for (const record of segmentRecords) {
    selectedCounts.set(
      record.pickupDate,
      (selectedCounts.get(record.pickupDate) ?? 0) + 1,
    );
  }

  const emptyMessage =
    segment === 'active'
      ? 'Nenhum cadastro ativo nesta data.'
      : 'Nenhum cadastro concluído nesta data.';

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <OfflineBanner visible={!online} />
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
        keyExtractor={(record) => record.id}
        renderItem={({ item }) => (
          <RecordCard
            record={item}
            onPress={() =>
              router.push(`/record/${encodeURIComponent(item.id)}`)
            }
          />
        )}
        ListHeaderComponent={
          dates.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityRole="tablist"
              accessibilityLabel="Datas com cadastros"
              style={styles.dateScroll}
              contentContainerStyle={styles.dateList}
            >
              {dates.map((date) => {
                const selected = date === selectedDate;
                const count = selectedCounts.get(date) ?? 0;

                return (
                  <Pressable
                    key={date}
                    testID={`date-chip-${date}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${formatPickupDate(date)}, ${count} cadastro${
                      count === 1 ? '' : 's'
                    }`}
                    onPress={() =>
                      segment === 'active'
                        ? setActiveDate(date)
                        : setConcludedDate(date)
                    }
                    style={({ pressed }) => [
                      styles.dateChip,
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
                        styles.dateLabel,
                        {
                          color: selected
                            ? theme.colors.onPrimary
                            : theme.colors.text,
                        },
                      ]}
                    >
                      {formatPickupDate(date)}
                    </Text>
                    <Text
                      style={[
                        styles.dateCount,
                        {
                          color: selected
                            ? theme.colors.onPrimary
                            : theme.colors.textMuted,
                        },
                      ]}
                    >
                      {count}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : undefined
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
  dateScroll: {
    marginBottom: spacing.md,
  },
  dateList: {
    gap: spacing.sm,
  },
  dateChip: {
    minHeight: minTouchTarget,
    minWidth: 84,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dateLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  dateCount: {
    fontSize: 13,
    fontWeight: '700',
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
