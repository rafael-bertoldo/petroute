// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PetRecord } from '../types';

vi.mock('../hooks/AppStateProvider', () => ({
  useAppStateContext: () => ({
    state: {
      items: [
        {
          id: 'driver-1',
          tutor: 'Ana',
          address: 'Rua Sem Pin, 1',
          cep: null,
          pets: ['Rex'],
          pickupDate: '2026-12-29',
          pickupTime: '10:00',
          paid: true,
          paymentStatus: 'pago',
          createdAt: '2026-12-29T12:00:00.000Z',
          pickupStatus: 'pendente',
          returnStatus: 'pendente',
          completed: false,
          latitude: null,
          longitude: null,
          mapLocationStatus: 'not_found',
        } satisfies PetRecord,
      ],
      returningToStore: false,
    },
    refresh: vi.fn(),
    loading: false,
    error: null,
  }),
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    updateStatus: vi.fn(),
    setReturningToStore: vi.fn(),
  };
});

import DriverPage from './DriverPage';

afterEach(() => {
  cleanup();
});

describe('DriverPage address warnings', () => {
  it('does not show reception unlocated “salvar de novo” copy on active driver cards', () => {
    render(<DriverPage />);
    expect(screen.getAllByText('Rex').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Endereço não localizado no mapa/i)).toBeNull();
    expect(screen.queryByText(/salve de novo/i)).toBeNull();
  });
});
