// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PetRecord } from '../types';

vi.mock('../date', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../date')>();
  return { ...actual, getTodayIsoDate: () => '2026-12-29' };
});

vi.mock('../hooks/AppStateProvider', () => ({
  useAppStateContext: () => ({
    state: {
      items: [
        {
          id: 'on-route',
          tutor: 'Ana',
          address: 'Rua A, 1',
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
          latitude: -30,
          longitude: -51,
        } satisfies PetRecord,
        {
          id: 'in-service',
          tutor: 'Bia',
          address: 'Rua B, 2',
          cep: null,
          pets: ['Mel'],
          pickupDate: '2026-12-29',
          pickupTime: '11:00',
          paid: true,
          paymentStatus: 'pago',
          createdAt: '2026-12-29T12:00:00.000Z',
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          completed: false,
          latitude: -30.1,
          longitude: -51.1,
        } satisfies PetRecord,
      ],
      returningToStore: false,
      routePlan: {
        routeDate: '2026-12-29',
        version: 1,
        source: 'manual',
        updatedAt: '2026-12-29T17:00:00.000Z',
        origin: 'shop',
        stops: [
          {
            sequence: 1,
            recordId: 'on-route',
            kind: 'pickup',
            pickupTime: '10:00',
            hasCoordinates: true,
            excludedFromTotal: false,
          },
        ],
      },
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
    getRouteMetrics: vi.fn(async () => ({ method: null, stops: [] })),
  };
});

import DriverPage from './DriverPage';

afterEach(() => {
  cleanup();
});

describe('DriverPage saved route', () => {
  it('keeps in-service pets visible after the numbered plan', () => {
    render(<DriverPage />);
    expect(screen.getByLabelText('Parada 1')).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThan(0);
    expect(screen.getByText('Fora da rota de hoje')).toBeTruthy();
    expect(screen.getAllByText('Mel').length).toBeGreaterThan(0);
  });
});
