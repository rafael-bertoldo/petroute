import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
  type Theme,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAppTheme } from '../src/hooks/useAppTheme';
import type { AppTheme } from '../src/theme/tokens';

function buildNavigationTheme(base: Theme, appTheme: AppTheme): Theme {
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: appTheme.colors.primary,
      background: appTheme.colors.background,
      card: appTheme.colors.surface,
      text: appTheme.colors.text,
      border: appTheme.colors.border,
      notification: appTheme.colors.accent,
    },
  };
}

export default function RootLayout() {
  const appTheme = useAppTheme();
  const isDark = appTheme.mode === 'dark';
  const navigationTheme = buildNavigationTheme(isDark ? DarkTheme : DefaultTheme, appTheme);

  return (
    <SafeAreaProvider>
      {/*
       * Single mount point for future global providers (for example the
       * TanStack Query client added in card A4). Do not add data fetching here.
       */}
      <ThemeProvider value={navigationTheme}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: appTheme.colors.surface },
            headerTintColor: appTheme.colors.primary,
            headerTitleStyle: { fontSize: 18, fontWeight: '600' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: appTheme.colors.background },
          }}
        >
          <Stack.Screen name="index" options={{ title: 'Pets do dia' }} />
          <Stack.Screen name="record/[id]" options={{ title: 'Detalhe' }} />
          <Stack.Screen name="settings" options={{ title: 'Configurações' }} />
        </Stack>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
