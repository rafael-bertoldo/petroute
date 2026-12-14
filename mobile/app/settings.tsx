import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { NavButton } from '../src/components/NavButton';
import { PlaceholderScreen } from '../src/components/PlaceholderScreen';
import { useAppTheme } from '../src/hooks/useAppTheme';
import { radii, spacing } from '../src/theme/tokens';

export default function SettingsScreen() {
  const theme = useAppTheme();
  const router = useRouter();

  function goBackToHome() {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }

  return (
    <PlaceholderScreen
      eyebrow="Ajustes"
      title="Configurações"
      description="Em construção. Permissões de localização, notificações e preferências serão configuradas aqui."
    >
      <View
        style={[
          styles.panel,
          { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
        ]}
      >
        <Text style={[styles.panelTitle, { color: theme.colors.text }]}>
          Nada para configurar ainda
        </Text>
        <Text style={[styles.panelText, { color: theme.colors.textMuted }]}>
          Esta rota existe apenas para validar o fluxo de navegação até /settings.
        </Text>
      </View>

      <NavButton
        label="Voltar para Pets do dia"
        variant="secondary"
        onPress={goBackToHome}
      />
    </PlaceholderScreen>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  panelTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  panelText: {
    fontSize: 15,
    lineHeight: 22,
  },
});
