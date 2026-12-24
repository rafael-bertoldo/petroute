// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeStatus } from '../realtime';

const statusState: { current: RealtimeStatus } = { current: 'connected' };

vi.mock('../hooks/AppStateProvider', () => ({
  useAppStateContext: () => ({
    realtimeStatus: statusState.current,
  }),
}));

import RealtimeReconnectModal from './RealtimeReconnectModal';

afterEach(() => {
  cleanup();
  statusState.current = 'connected';
});

describe('RealtimeReconnectModal', () => {
  it('does not show a connection badge while connected', () => {
    render(<RealtimeReconnectModal />);
    expect(screen.queryByText('Tempo real conectado')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Reconectando' })).toBeNull();
  });

  it('opens a modal when the connection drops', () => {
    statusState.current = 'reconnecting';
    render(<RealtimeReconnectModal />);

    expect(screen.queryByText('Reconectando em tempo real…')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Reconectando' })).toBeTruthy();
    expect(screen.getByText('A conexão em tempo real caiu. Tentando reconectar…')).toBeTruthy();
  });

  it('closes the modal when the connection is restored', () => {
    statusState.current = 'reconnecting';
    const { rerender } = render(<RealtimeReconnectModal />);
    expect(screen.getByRole('dialog', { name: 'Reconectando' })).toBeTruthy();

    statusState.current = 'connected';
    rerender(<RealtimeReconnectModal />);
    expect(screen.queryByRole('dialog', { name: 'Reconectando' })).toBeNull();
  });

  it('lets the receptionist dismiss the modal while reconnecting', async () => {
    const user = userEvent.setup();
    statusState.current = 'reconnecting';
    render(<RealtimeReconnectModal />);

    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.queryByRole('dialog', { name: 'Reconectando' })).toBeNull();
  });
});
