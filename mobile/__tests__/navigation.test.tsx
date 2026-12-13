import { act, fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

/**
 * Expo Router 58 applies navigation asynchronously. Flush the pending updates
 * inside act() before asserting on the next screen so screen transitions and
 * the router state are settled.
 */
async function pressButton(button: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    fireEvent.press(button);
  });
}

describe('base navigation', () => {
  it('renders the home placeholder at the root route', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    expect(screen).toHavePathname('/');
    expect(screen.getByText(/Em construção\. A lista de pets/)).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Abrir detalhe de exemplo' }),
    ).toBeOnTheScreen();
  });

  it('navigates from home to the record detail with the route param', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    await pressButton(screen.getByRole('button', { name: 'Abrir detalhe de exemplo' }));

    expect(await screen.findByTestId('record-id')).toHaveTextContent('exemplo-1');
    expect(screen).toHavePathname('/record/exemplo-1');
  });

  it('navigates from home to settings', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    await pressButton(screen.getByRole('button', { name: 'Abrir configurações' }));

    expect(
      await screen.findByText(/Permissões de localização, notificações/),
    ).toBeOnTheScreen();
    expect(screen).toHavePathname('/settings');
  });

  it('returns home from the detail screen using the back action', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    await pressButton(screen.getByRole('button', { name: 'Abrir detalhe de exemplo' }));
    expect(await screen.findByTestId('record-id')).toBeOnTheScreen();

    await pressButton(screen.getByRole('button', { name: 'Voltar para Pets do dia' }));

    expect(await screen.findByText(/Em construção\. A lista de pets/)).toBeOnTheScreen();
    expect(screen).toHavePathname('/');
  });

  it('renders the not-found screen for an unknown route', async () => {
    await renderRouter('./app', { initialUrl: '/rota-que-nao-existe' });

    expect(await screen.findByText('Rota não encontrada')).toBeOnTheScreen();
  });

  it('resolves the /record/:id deep-link path directly', async () => {
    await renderRouter('./app', { initialUrl: '/record/deep-link-42' });

    expect(await screen.findByTestId('record-id')).toHaveTextContent('deep-link-42');
    expect(screen).toHavePathname('/record/deep-link-42');
  });
});
