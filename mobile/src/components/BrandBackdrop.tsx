import type { ReactNode } from 'react';
import { ImageBackground, StyleSheet, View } from 'react-native';

import { useAppTheme } from '../hooks/useAppTheme';

const portraitBg = require('../../assets/bg-portrait.jpg');

type BrandBackdropProps = {
  children: ReactNode;
  /** When true, skip artwork (e.g. full-bleed map). */
  disabled?: boolean;
};

/**
 * Subtle branded backdrop for driver main screens.
 * Overlay strength follows light/dark so content stays readable; cards stay opaque.
 */
export function BrandBackdrop({ children, disabled = false }: BrandBackdropProps) {
  const theme = useAppTheme();
  const overlay =
    theme.mode === 'dark' ? 'rgba(15, 23, 42, 0.78)' : 'rgba(247, 248, 252, 0.86)';

  if (disabled) {
    return <View style={[styles.fill, { backgroundColor: theme.colors.background }]}>{children}</View>;
  }

  return (
    <ImageBackground source={portraitBg} style={styles.fill} imageStyle={styles.image}>
      <View style={[styles.fill, { backgroundColor: overlay }]}>{children}</View>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  image: {
    resizeMode: 'cover',
    opacity: 0.55,
  },
});
