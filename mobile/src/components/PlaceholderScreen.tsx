import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { BrandBackdrop } from './BrandBackdrop';
import { useAppTheme } from '../hooks/useAppTheme';
import { spacing } from '../theme/tokens';

type PlaceholderScreenProps = {
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
};

/**
 * Shared shell for the A3 placeholder routes. Keeps background, spacing and
 * typography consistent until the real screens land in A5/A6.
 */
export function PlaceholderScreen({
  eyebrow,
  title,
  description,
  children,
}: PlaceholderScreenProps) {
  const theme = useAppTheme();

  return (
    <BrandBackdrop>
      <ScrollView
        style={{ backgroundColor: 'transparent' }}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
        <Text style={[styles.eyebrow, { color: theme.colors.textMuted }]}>{eyebrow}</Text>
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: theme.colors.text }]}
        >
          {title}
        </Text>
        <Text style={[styles.description, { color: theme.colors.textMuted }]}>{description}</Text>
        {children}
      </ScrollView>
    </BrandBackdrop>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  eyebrow: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
  },
  description: {
    fontSize: 16,
    lineHeight: 24,
  },
});
