import { Stack, useRouter } from 'expo-router';

import { NavButton } from '../src/components/NavButton';
import { PlaceholderScreen } from '../src/components/PlaceholderScreen';

export default function NotFoundScreen() {
  const router = useRouter();

  return (
    <>
      <Stack.Screen options={{ title: 'Não encontrado' }} />
      <PlaceholderScreen
        eyebrow="Rota inválida"
        title="Rota não encontrada"
        description="O caminho acessado não existe no aplicativo. Use o botão abaixo para voltar à tela inicial."
      >
        <NavButton label="Voltar para Pets do dia" onPress={() => router.replace('/')} />
      </PlaceholderScreen>
    </>
  );
}
