/**
 * Color and layout tokens for the driver app.
 *
 * The palette is derived from the existing PetRoute brand (`#1b4965`) and is
 * intentionally small: only the values the placeholder screens need today.
 * Later cards (A5/A6) can extend this file without changing its shape.
 */

export type ThemeMode = 'light' | 'dark';

export type ThemeColors = {
  /** Full-screen background. Never pure white. */
  background: string;
  /** Cards, sheets and header surfaces. */
  surface: string;
  /** Subtle secondary surfaces (badges, muted blocks). */
  surfaceMuted: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  border: string;
  accent: string;
  onAccent: string;
};

export type AppTheme = {
  mode: ThemeMode;
  colors: ThemeColors;
};

export const brand = {
  primary: '#1b4965',
  primaryDark: '#123449',
  primaryLight: '#3f7f9e',
  backgroundLight: '#f5f7fa',
  backgroundDark: '#0e1a23',
} as const;

export const lightTheme: AppTheme = {
  mode: 'light',
  colors: {
    background: brand.backgroundLight,
    surface: '#ffffff',
    surfaceMuted: '#e9eef3',
    text: '#152530',
    textMuted: '#526575',
    primary: brand.primary,
    onPrimary: '#ffffff',
    border: '#d3dde5',
    accent: '#2f6f53',
    onAccent: '#ffffff',
  },
};

export const darkTheme: AppTheme = {
  mode: 'dark',
  colors: {
    background: brand.backgroundDark,
    surface: '#16252f',
    surfaceMuted: '#1f3543',
    text: '#e7eef3',
    textMuted: '#a3b5c2',
    primary: '#7fb3ce',
    onPrimary: '#0e1a23',
    border: '#2b4555',
    accent: '#7fce9f',
    onAccent: '#0e1a23',
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
} as const;

/** Minimum accessible touch target (Android/iOS guidance is 44-48 px). */
export const minTouchTarget = 48;
