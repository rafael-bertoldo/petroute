/**
 * Color and layout tokens for the driver app.
 *
 * The palette is derived from the existing PetRoute brand (`#1b4965`) and is
 * intentionally small: only the values the current screens need. Status tones
 * were added for the daily list (A5); later cards (A6+) can extend this file
 * without changing its shape.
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
  /** Positive/complete operational state text. */
  success: string;
  /** Subtle background behind a success badge. */
  successSurface: string;
  /** In-transit operational state text (also the active-trip border). */
  info: string;
  /** Subtle background behind an in-transit badge. */
  infoSurface: string;
  /** Error-state text. */
  danger: string;
  /** Subtle background behind an error block. */
  dangerSurface: string;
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
    success: '#1f6b4c',
    successSurface: '#e2f1e9',
    info: '#1d5f86',
    infoSurface: '#e1eff7',
    danger: '#a12c2c',
    dangerSurface: '#f8e4e4',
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
    success: '#8fdab0',
    successSurface: '#17362a',
    info: '#8fc7e6',
    infoSurface: '#15303f',
    danger: '#f0a3a3',
    dangerSurface: '#3a1e1e',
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
