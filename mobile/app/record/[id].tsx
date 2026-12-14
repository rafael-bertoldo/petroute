import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { NavButton } from '../../src/components/NavButton';
import { PlaceholderScreen } from '../../src/components/PlaceholderScreen';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { radii, spacing } from '../../src/theme/tokens';

export default function RecordDetailScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;

  function goBackToHome() {
    // Deep links can open this route directly, so fall back to home when
    // there is no in-app history to pop.
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }

  return (
    <PlaceholderScreen
      eyebrow="Cadastro"
      title="Detalhe"
      description="Em construção. Os dados operacionais do pet e da parada serão exibidos aqui."
    >
      <View
        style={[
          styles.panel,
          { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
        ]}
      >
        <Text style={[styles.label, { color: theme.colors.textMuted }]}>ID do cadastro</Text>
        <Text
          selectable
          testID="record-id"
          style={[styles.value, { color: theme.colors.text }]}
        >
          {id ?? 'Não informado'}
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
    gap: spacing.xs,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  value: {
    fontSize: 18,
    fontWeight: '600',
  },
});
