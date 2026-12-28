import { QueryClientProvider } from '@tanstack/react-query';
import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
  type Theme,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '../src/auth/AuthProvider';
import {
  BindDeviceScreen,
  CheckingDeviceScreen,
} from '../src/components/BindDeviceScreen';
import { useAppLifecycle } from '../src/hooks/useAppLifecycle';
import { useDriverLocationShare } from '../src/hooks/useDriverLocationShare';
import { useAppTheme } from '../src/hooks/useAppTheme';
// Registers TaskManager.defineTask at module scope (required for background GPS).
import '../src/location/backgroundLocationTask';
import { queryClient } from '../src/query/queryClient';
import type { AppTheme } from '../src/theme/tokens';

const headerMark = require('../assets/logo-mark.png');

function HeaderTitle({ title, color }: { title: string; color: string }) {
  return (
    <View style={headerStyles.row} accessibilityRole="header">
      <View style={headerStyles.markSurface}>
        <Image source={headerMark} style={headerStyles.mark} accessibilityIgnoresInvertColors />
      </View>
      <Text style={[headerStyles.title, { color }]} numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

/**
 * Must live inside `QueryClientProvider`: it wires online/focus managers and
 * refetches the records query when the app returns to the foreground.
 * Mounted only after the device session is confirmed, so the socket handshake
 * can include the device token already loaded into memory.
 */
function AppLifecycle() {
  useAppLifecycle();
  useDriverLocationShare();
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

function DriverShell({ theme }: { theme: AppTheme }) {
  const { status, sessionConfirmed } = useAuth();
  const gated = status !== 'ready';

  return (
    <View style={styles.root}>
      {status === 'ready' && sessionConfirmed ? <AppLifecycle /> : null}
      <View
        style={styles.root}
        accessibilityElementsHidden={gated}
        importantForAccessibility={gated ? 'no-hide-descendants' : 'auto'}
      >
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: theme.colors.surface },
            headerTintColor: theme.colors.primary,
            headerTitleStyle: { fontSize: 18, fontWeight: '700' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: theme.colors.background },
            headerTitle: ({ children }) => (
              <HeaderTitle title={typeof children === 'string' ? children : 'PetRoute'} color={theme.colors.primary} />
            ),
          }}
        >
          <Stack.Screen name="index" options={{ title: 'Pets do dia' }} />
          <Stack.Screen name="record/[id]" options={{ title: 'Detalhe' }} />
          <Stack.Screen name="settings" options={{ title: 'Configurações' }} />
          <Stack.Screen name="invite" options={{ headerShown: false, title: 'Convite' }} />
        </Stack>
      </View>
      {gated ? (
        <View
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.background, zIndex: 2 }]}
        >
          {status === 'unbound' ? <BindDeviceScreen /> : <CheckingDeviceScreen />}
        </View>
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  const appTheme = useAppTheme();
  const isDark = appTheme.mode === 'dark';
  const navigationTheme = buildNavigationTheme(isDark ? DarkTheme : DefaultTheme, appTheme);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SafeAreaProvider>
          <ThemeProvider value={navigationTheme}>
            <StatusBar style={isDark ? 'light' : 'dark'} />
            <DriverShell theme={appTheme} />
          </ThemeProvider>
        </SafeAreaProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});

const headerStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 260,
  },
  markSurface: {
    width: 28,
    height: 28,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#F7F8FC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mark: {
    width: 22,
    height: 22,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    flexShrink: 1,
  },
});
