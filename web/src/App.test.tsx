// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, PetRecord } from './types';

const getStateMock = vi.hoisted(() => vi.fn());
vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>();
  return { ...actual, getState: getStateMock };
});

import App from './App';

const emptyState: AppState = { items: [], returningToStore: false };

function navLink(name: string) {
  const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
  return within(nav).getByRole('link', { name });
}

const record: PetRecord = {
  id: 'record-1',
  tutor: 'Ana',
  address: 'Rua das Flores, 10',
  pets: ['Rex'],
  pickupDate: '2026-12-09',
  pickupTime: '14:30',
  observations: null,
  paid: true,
  paymentStatus: 'pago',
  outstandingAmount: null,
  createdAt: '2026-12-09T12:00:00.000Z',
  pickupStatus: 'pendente',
  returnStatus: 'pendente',
  completed: false,
};

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  window.localStorage.clear();
  getStateMock.mockReset();
  getStateMock.mockResolvedValue(emptyState);
});

afterEach(() => {
  cleanup();
});

describe('App admin navigation', () => {
  it('redirects / to /dashboard and marks Dashboard as the current page', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Dashboard do dia' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));

    const dashboardLink = navLink('Dashboard');
    expect(dashboardLink.getAttribute('aria-current')).toBe('page');
    expect(dashboardLink.className).toContain('primary-nav-link-active');
  });

  it('exposes the four destinations in the primary navigation', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'Dashboard do dia' });

    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(nav).toBeTruthy();
    for (const label of ['Dashboard', 'Recepção', 'Motorista', 'Em breve']) {
      expect(within(nav).getByRole('link', { name: label })).toBeTruthy();
    }
  });

  it('navigates between areas without a reload and keeps the active item marked', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Dashboard do dia' });

    await user.click(navLink('Recepção'));
    expect(await screen.findByRole('heading', { name: 'Recepção' })).toBeTruthy();
    expect(navLink('Recepção').getAttribute('aria-current')).toBe('page');

    await user.click(navLink('Motorista'));
    expect(await screen.findByRole('heading', { name: 'Motorista' })).toBeTruthy();
    expect(navLink('Motorista').getAttribute('aria-current')).toBe('page');

    await user.click(navLink('Em breve'));
    expect(await screen.findByRole('heading', { name: 'Em breve' })).toBeTruthy();
    expect(navLink('Em breve').getAttribute('aria-current')).toBe('page');
    expect(navLink('Dashboard').getAttribute('aria-current')).toBeNull();
  });

  it('keeps polling data when switching between operational screens', async () => {
    const loadedState: AppState = { items: [record], returningToStore: false };
    getStateMock.mockResolvedValue(loadedState);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Dashboard do dia' });

    await user.click(navLink('Recepção'));
    expect((await screen.findAllByText('Rex')).length).toBeGreaterThanOrEqual(1);
    const callsAfterReceptionLoad = getStateMock.mock.calls.length;
    expect(callsAfterReceptionLoad).toBeGreaterThanOrEqual(1);

    await user.click(navLink('Motorista'));
    expect(await screen.findByRole('heading', { name: 'Motorista' })).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
    expect(getStateMock.mock.calls.length).toBe(callsAfterReceptionLoad);

    await user.click(navLink('Recepção'));
    expect(await screen.findByRole('heading', { name: 'Recepção' })).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
    expect(getStateMock.mock.calls.length).toBe(callsAfterReceptionLoad);
  });

  it('keeps loaded data when stopping by the future screen', async () => {
    const loadedState: AppState = { items: [record], returningToStore: false };
    getStateMock.mockResolvedValue(loadedState);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Dashboard do dia' });

    await user.click(navLink('Recepção'));
    expect((await screen.findAllByText('Rex')).length).toBeGreaterThanOrEqual(1);
    const callsAfterLoad = getStateMock.mock.calls.length;

    await user.click(navLink('Em breve'));
    expect(await screen.findByRole('heading', { name: 'Em breve' })).toBeTruthy();
    expect(getStateMock.mock.calls.length).toBe(callsAfterLoad);

    await user.click(navLink('Recepção'));
    expect(await screen.findByRole('heading', { name: 'Recepção' })).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
  });

  it('renders the provisional future screen without calling the API', async () => {
    window.history.replaceState({}, '', '/futuro');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Em breve' })).toBeTruthy();
    expect(screen.getByText('Novo módulo em construção.')).toBeTruthy();
    expect(getStateMock).not.toHaveBeenCalled();
  });

  it('keeps the selected theme when switching screens', async () => {
    getStateMock.mockResolvedValue(emptyState);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Dashboard do dia' });

    await user.click(screen.getByRole('button', { name: 'Ativar modo escuro' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    await user.click(navLink('Recepção'));
    expect(await screen.findByRole('heading', { name: 'Recepção' })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Ativar modo claro' })).toBeTruthy();
  });

  it('redirects unknown routes to /dashboard', async () => {
    window.history.replaceState({}, '', '/rota-inexistente');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Dashboard do dia' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
  });
});
