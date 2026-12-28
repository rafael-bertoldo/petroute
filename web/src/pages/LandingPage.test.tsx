// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const useAuthMock = vi.hoisted(() =>
  vi.fn(() => ({
    status: 'anonymous' as 'anonymous' | 'authenticated' | 'loading',
    user: null as null | { id: string; email: string; role: string; shopId: string },
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
  })),
);

vi.mock('../hooks/AuthProvider', () => ({
  useAuth: () => useAuthMock(),
}));

import LandingPage from './LandingPage';

afterEach(() => {
  cleanup();
  useAuthMock.mockReset();
  useAuthMock.mockReturnValue({
    status: 'anonymous',
    user: null,
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
  });
});

describe('LandingPage', () => {
  it('shows public landing CTAs and real product features for anonymous visitors', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /Coletas e devoluções sob controle/i })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Entrar' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Cadastrar minha loja' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Agenda de coletas' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'App do motorista' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mapa ao vivo' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Taxa de entrega por distância' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.getByText(/taxa de entrega por distância — tudo no mesmo fluxo/i)).toBeTruthy();
    expect(screen.getByText(/totais de tele-entrega registrados/i)).toBeTruthy();
    expect(screen.queryByText(/\btele por\b/i)).toBeNull();
    expect(screen.queryByText(/Recursos já disponíveis no produto/i)).toBeNull();
    expect(screen.getByRole('heading', { name: /Pronto para organizar as rotas/i })).toBeTruthy();
  });

  it('redirects authenticated users to Agenda', async () => {
    useAuthMock.mockReturnValue({
      status: 'authenticated',
      user: { id: 'u1', email: 'a@b.co', role: 'admin', shopId: 's1' },
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/agenda" element={<h1>Agenda</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Agenda' })).toBeTruthy());
  });
});
