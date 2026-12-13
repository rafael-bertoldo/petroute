import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { NavButton } from '../src/components/NavButton';
import { PlaceholderScreen } from '../src/components/PlaceholderScreen';
import { useAppTheme } from '../src/hooks/useAppTheme';
import { radii, spacing } from '../src/theme/tokens';

export default function HomeScreen() {
  const theme = useAppTheme();
  const router = useRouter();

  return (
    <PlaceholderScreen
      eyebrow="Lista diária"
      title="Pets do dia"
      description="Em construção. A lista de pets e paradas do dia será exibida aqui nas próximas etapas."
    >
      <View
        style={[
          styles.panel,
          { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
        ]}
      >
        <Text style={[styles.panelTitle, { color: theme.colors.text }]}>
          Nenhuma parada para mostrar
        </Text>
        <Text style={[styles.panelText, { color: theme.colors.textMuted }]}>
          Esta tela valida a navegação base. Nenhum cadastro real ou fictício é exibido ainda.
        </Text>
      </View>

      <View style={styles.actions}>
        <NavButton
          label="Abrir detalhe de exemplo"
          onPress={() => router.push('/record/exemplo-1')}
        />
        <Text style={[styles.hint, { color: theme.colors.textMuted }]}>
          Fluxo lista → detalhe.
        </Text>

        <NavButton
          label="Abrir configurações"
          variant="secondary"
          onPress={() => router.push('/settings')}
        />
        <Text style={[styles.hint, { color: theme.colors.textMuted }]}>
          Permissões e ajustes do aplicativo.
        </Text>
      </View>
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
  actions: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  hint: {
    fontSize: 13,
    marginLeft: spacing.xs,
  },
});
