// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signupMock = vi.hoisted(() => vi.fn());
const fetchSignupAvailabilityMock = vi.hoisted(() => vi.fn(async () => true));
const useAuthMock = vi.hoisted(() =>
  vi.fn(() => ({
    status: 'anonymous' as const,
    user: null,
    login: vi.fn(),
    signup: signupMock,
    logout: vi.fn(),
  })),
);

vi.mock('../hooks/AuthProvider', () => ({
  useAuth: () => useAuthMock(),
}));

vi.mock('../authSession', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../authSession')>();
  return {
    ...actual,
    fetchSignupAvailability: fetchSignupAvailabilityMock,
    AuthApiError: actual.AuthApiError,
  };
});

import { AuthApiError } from '../authSession';
import SignupPage from './SignupPage';

beforeEach(() => {
  signupMock.mockReset();
  fetchSignupAvailabilityMock.mockReset();
  fetchSignupAvailabilityMock.mockResolvedValue(true);
  useAuthMock.mockReturnValue({
    status: 'anonymous',
    user: null,
    login: vi.fn(),
    signup: signupMock,
    logout: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
});

describe('SignupPage', () => {
  it('shows unavailable message when signup is gated off', async () => {
    fetchSignupAvailabilityMock.mockResolvedValue(false);
    render(
      <MemoryRouter>
        <SignupPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/ainda não está disponível/i)).toBeTruthy();
    expect(screen.queryByLabelText('Nome da loja')).toBeNull();
  });

  it('submits signup and navigates to Agenda when available', async () => {
    signupMock.mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/cadastro']}>
        <Routes>
          <Route path="/cadastro" element={<SignupPage />} />
          <Route path="/agenda" element={<h1>Agenda</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Cadastrar minha loja' })).toBeTruthy();
    await user.type(screen.getByLabelText('Nome da loja'), 'Pet Shop Novo');
    await user.type(screen.getByLabelText('E-mail do administrador'), 'dono@loja.test');
    await user.type(screen.getByLabelText('Senha'), 'Senha1234');
    await user.click(screen.getByRole('button', { name: 'Criar loja e entrar' }));

    await waitFor(() => {
      expect(signupMock).toHaveBeenCalledWith({
        shopName: 'Pet Shop Novo',
        shopAddress: null,
        email: 'dono@loja.test',
        password: 'Senha1234',
      });
    });
    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
  });

  it('shows EMAIL_TAKEN errors from the API', async () => {
    signupMock.mockRejectedValue(new AuthApiError('EMAIL_TAKEN', 'Este e-mail já está em uso.', 409));
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <SignupPage />
      </MemoryRouter>,
    );

    expect(await screen.findByLabelText('Nome da loja')).toBeTruthy();
    await user.type(screen.getByLabelText('Nome da loja'), 'Loja');
    await user.type(screen.getByLabelText('E-mail do administrador'), 'dup@loja.test');
    await user.type(screen.getByLabelText('Senha'), 'Senha1234');
    await user.click(screen.getByRole('button', { name: 'Criar loja e entrar' }));

    expect(await screen.findByText('Este e-mail já está em uso.')).toBeTruthy();
  });
});
