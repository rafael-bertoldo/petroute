import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityRole,
  type AccessibilityState,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useAppTheme } from '../hooks/useAppTheme';
import { minTouchTarget, radii, spacing } from '../theme/tokens';

type ActionButtonVariant = 'primary' | 'secondary';

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ActionButtonVariant;
  /** Blocks presses and exposes `accessibilityState.disabled`. */
  disabled?: boolean;
  /** Exposes `accessibilityState.busy` for in-flight operations. */
  busy?: boolean;
  /** Optional trailing badge (`Ativo`, `Atualizando...`). */
  badge?: string;
  /** Defaults to `button`; the `Retornando a loja` toggle uses `switch`. */
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/**
 * Shared action control for card A7 (status transitions and the
 * `Retornando a loja` toggle). Unlike `NavButton`, it supports `disabled`
 * (with the matching accessibility state), `busy`, and a trailing badge, and
 * keeps the 48 px minimum touch target.
 *
 * `busy` is only an accessibility/visual hint: callers are responsible for
 * blocking repeat presses (the hooks also run with `retry: 0`).
 */
export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  busy = false,
  badge,
  accessibilityRole = 'button',
  accessibilityState,
  accessibilityLabel,
  style,
  testID,
}: ActionButtonProps) {
  const theme = useAppTheme();
  const isPrimary = variant === 'primary';
  const isBlocked = disabled || busy;

  return (
    <Pressable
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{
        ...accessibilityState,
        disabled: isBlocked,
        busy,
      }}
      disabled={isBlocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: isPrimary ? theme.colors.primary : theme.colors.surface,
          borderColor: isPrimary ? theme.colors.primary : theme.colors.border,
          opacity: isBlocked ? 0.6 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      <Text
        style={[
          styles.label,
          { color: isPrimary ? theme.colors.onPrimary : theme.colors.text },
        ]}
      >
        {label}
      </Text>
      {badge ? (
        <View
          style={[
            styles.badge,
            {
              backgroundColor: isPrimary
                ? theme.colors.onPrimary
                : theme.colors.surfaceMuted,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: isPrimary ? theme.colors.primary : theme.colors.textMuted },
            ]}
          >
            {badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md - 2,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  badge: {
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs / 2,
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
