import { QueryClientProvider } from '@tanstack/react-query';
import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
  type Theme,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAppLifecycle } from '../src/hooks/useAppLifecycle';
import { useAppTheme } from '../src/hooks/useAppTheme';
import { queryClient } from '../src/query/queryClient';
import type { AppTheme } from '../src/theme/tokens';

/**
 * Must live inside `QueryClientProvider`: it wires online/focus managers and
 * refetches the records query when the app returns to the foreground.
 */
function AppLifecycle() {
  useAppLifecycle();
  return null;
}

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
    <QueryClientProvider client={queryClient}>
      <AppLifecycle />
      <SafeAreaProvider>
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
    </QueryClientProvider>
  );
}
