import { StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '../hooks/useAppTheme';
import { spacing } from '../theme/tokens';
import { ActionButton } from './ActionButton';

type ReturningToggleProps = {
  returningToStore: boolean;
  pending: boolean;
  error: boolean;
  onPress: () => void;
};

/**
 * Global `Retornando a loja` control (card A7).
 *
 * It lives in the daily-list header, above the segments. Pressing it sends the
 * inverted current value; the optimistic flag comes from the shared
 * `['records']` cache, so the switch flips before the request resolves and
 * rolls back if the server rejects it.
 *
 * The `em_servico` side effect of the `false` value is backend-owned and
 * visible on the cards after the next realtime invalidation or 5-minute fallback poll.
 */
export function ReturningToggle({
  returningToStore,
  pending,
  error,
  onPress,
}: ReturningToggleProps) {
  const theme = useAppTheme();

  return (
    <View style={styles.wrapper}>
      <ActionButton
        testID="returning-toggle"
        accessibilityRole="switch"
        accessibilityLabel="Retornando a loja"
        accessibilityState={{ checked: returningToStore }}
        label="Retornando a loja"
        badge={pending ? 'Atualizando...' : returningToStore ? 'Ativo' : undefined}
        variant={returningToStore ? 'primary' : 'secondary'}
        busy={pending}
        disabled={pending}
        onPress={onPress}
        style={styles.toggle}
      />
      {error && (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.errorText, { color: theme.colors.danger }]}
        >
          Não foi possível atualizar o status de retorno à loja.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  toggle: {
    alignSelf: 'flex-start',
  },
  errorText: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
});
