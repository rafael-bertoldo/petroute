import { useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode, useEffect } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { NavButton } from '../src/components/NavButton';
import { OfflineBanner } from '../src/components/OfflineBanner';
import { RecordCard } from '../src/components/RecordCard';
import { ReturningToggle } from '../src/components/ReturningToggle';
import { DriverLocationStatusBanner } from '../src/components/DriverLocationStatusBanner';
import { useAppTheme } from '../src/hooks/useAppTheme';
import { useIsOnline } from '../src/hooks/useIsOnline';
import { useRecords } from '../src/hooks/useRecords';
import { useReturningToStoreMutation } from '../src/hooks/useReturningToStoreMutation';
import { useDriverLocationSharingStatus } from '../src/hooks/useDriverLocationSharingStatus';
import {
  startDriverLocationSharing,
  stopDriverLocationSharing,
} from '../src/location/driverLocationSharing';
import { getTodayIsoDate } from '../src/lib/date';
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
  const locationStatus = useDriverLocationSharingStatus();

  // Inicia o compartilhamento de localização quando a HomeScreen monta
  // e o app está ativo. O efeito limpa ao desmontar.
  useEffect(() => {
    void startDriverLocationSharing();
    return () => {
      void stopDriverLocationSharing();
    };
  }, []);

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

  // Inicia o compartilhamento de localização quando a tela/HomeScreen monta.
  

  const items = data?.items ?? [];
  const today = getTodayIsoDate();
  const todayItems = items.filter((record) => record.pickupDate === today);
  const activeItems = todayItems.filter((record) => !isCompletedRecord(record));
  const concludedItems = todayItems.filter(isCompletedRecord);

  const segmentRecords = segment === 'active' ? activeItems : concludedItems;
  const visibleRecords =
    segment === 'active'
      ? sortActiveTripRecords(segmentRecords)
      : segmentRecords;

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

  if (todayItems.length === 0) {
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
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <OfflineBanner visible={!online} />
      <ReturningToggle
        returningToStore={returningToStore}
        pending={returningMutation.isPending}
        error={returningMutation.isError}
        onPress={handleReturningToggle}
      />

      <DriverLocationStatusBanner status={locationStatus} />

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
          <View style={styles.todayHeader}>
            <Text style={[styles.todayTitle, { color: theme.colors.text }]}>Pets de hoje</Text>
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
