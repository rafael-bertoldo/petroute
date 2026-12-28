/**
 * Color and layout tokens for the driver app.
 *
 * Palette is locked to the reception web app (`web/src/index.css` US-03 visual
 * system) so light/dark and status tones stay identical across clients.
 * Layout tokens (spacing, radius, type) can evolve independently of color.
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
  /** In-transit border for glanceable cards. */
  infoBorder: string;
  /** Error-state text. */
  danger: string;
  /** Subtle background behind an error block. */
  dangerSurface: string;
  /** Focus ring / interactive accent (web `--focus`). */
  focus: string;
};

export type AppTheme = {
  mode: ThemeMode;
  colors: ThemeColors;
};

/** Mirrors web `:root` / `[data-theme=dark]` color tokens exactly. */
export const webPalette = {
  light: {
    background: '#F7F8FC',
    surface: '#FFFFFF',
    surfaceMuted: '#F1F0F7',
    text: '#111827',
    textMuted: '#4B5563',
    primary: '#5B21B6',
    primaryHover: '#3B0764',
    onPrimary: '#FFFFFF',
    border: '#CBD5E1',
    accent: '#2563EB',
    onAccent: '#FFFFFF',
    focus: '#2563EB',
    success: '#166534',
    successSurface: '#ECFDF5',
    info: '#C2410C',
    infoSurface: '#FFF7ED',
    infoBorder: '#FDBA74',
    danger: '#991B1B',
    dangerSurface: '#FEF2F2',
  },
  dark: {
    background: '#0F172A',
    surface: '#111827',
    surfaceMuted: '#1F2937',
    text: '#F8FAFC',
    textMuted: '#CBD5E1',
    primary: '#8B5CF6',
    primaryHover: '#7C3AED',
    onPrimary: '#FFFFFF',
    border: '#374151',
    accent: '#60A5FA',
    onAccent: '#0F172A',
    focus: '#93C5FD',
    success: '#86EFAC',
    successSurface: '#14532D',
    info: '#FDBA74',
    infoSurface: '#431407',
    infoBorder: '#9A3412',
    danger: '#FECACA',
    dangerSurface: '#450A0A',
  },
} as const;

export const lightTheme: AppTheme = {
  mode: 'light',
  colors: {
    background: webPalette.light.background,
    surface: webPalette.light.surface,
    surfaceMuted: webPalette.light.surfaceMuted,
    text: webPalette.light.text,
    textMuted: webPalette.light.textMuted,
    primary: webPalette.light.primary,
    onPrimary: webPalette.light.onPrimary,
    border: webPalette.light.border,
    accent: webPalette.light.accent,
    onAccent: webPalette.light.onAccent,
    success: webPalette.light.success,
    successSurface: webPalette.light.successSurface,
    info: webPalette.light.info,
    infoSurface: webPalette.light.infoSurface,
    infoBorder: webPalette.light.infoBorder,
    danger: webPalette.light.danger,
    dangerSurface: webPalette.light.dangerSurface,
    focus: webPalette.light.focus,
  },
};

export const darkTheme: AppTheme = {
  mode: 'dark',
  colors: {
    background: webPalette.dark.background,
    surface: webPalette.dark.surface,
    surfaceMuted: webPalette.dark.surfaceMuted,
    text: webPalette.dark.text,
    textMuted: webPalette.dark.textMuted,
    primary: webPalette.dark.primary,
    onPrimary: webPalette.dark.onPrimary,
    border: webPalette.dark.border,
    accent: webPalette.dark.accent,
    onAccent: webPalette.dark.onAccent,
    success: webPalette.dark.success,
    successSurface: webPalette.dark.successSurface,
    info: webPalette.dark.info,
    infoSurface: webPalette.dark.infoSurface,
    infoBorder: webPalette.dark.infoBorder,
    danger: webPalette.dark.danger,
    dangerSurface: webPalette.dark.dangerSurface,
    focus: webPalette.dark.focus,
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
} as const;

export const type = {
  caption: 13,
  body: 15,
  bodyStrong: 16,
  title: 18,
  display: 22,
  hero: 28,
} as const;

/** Minimum accessible touch target (Android/iOS guidance is 44-48 px). */
export const minTouchTarget = 48;
