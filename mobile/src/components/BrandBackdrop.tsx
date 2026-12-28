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
 * Opaque branded backdrop for a single driver screen.
 * Solid theme base under the image so stack transitions do not show the previous screen.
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
    <View style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <ImageBackground source={portraitBg} style={styles.fill} imageStyle={styles.image}>
        <View style={[styles.fill, { backgroundColor: overlay }]}>{children}</View>
      </ImageBackground>
    </View>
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
