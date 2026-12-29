// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PetRecord } from '../types';
import DayRoute from './DayRoute';

const optimizeRoute = vi.fn();
const saveRouteOrder = vi.fn();
const getRouteMetrics = vi.fn();

vi.mock('../api', () => ({
  ApiError: class ApiError extends Error {
    code: string;
    fields: Record<string, string>;
    constructor(code: string, message: string, fields: Record<string, string> = {}) {
      super(message);
      this.code = code;
      this.fields = fields;
    }
  },
  optimizeRoute: (...args: unknown[]) => optimizeRoute(...args),
  saveRouteOrder: (...args: unknown[]) => saveRouteOrder(...args),
  getRouteMetrics: (...args: unknown[]) => getRouteMetrics(...args),
}));

const today = '2026-12-29';

function record(id: string, overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id,
    tutor: 'Ana',
    address: 'Rua A, 1',
    cep: null,
    pets: [id],
    pickupDate: today,
    pickupTime: '10:00',
    paid: true,
    paymentStatus: 'pago',
    createdAt: `${today}T12:00:00.000Z`,
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    completed: false,
    latitude: -30,
    longitude: -51,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  optimizeRoute.mockReset();
  saveRouteOrder.mockReset();
  getRouteMetrics.mockReset();
});

describe('DayRoute', () => {
  it('shows a suggestion without saving until Usar esta ordem', async () => {
    optimizeRoute.mockResolvedValue({
      method: 'tomtom_shortest',
      orderChosenBy: 'distance',
      distanceMetric: 'tomtom_road',
      distanceIsApproximate: true,
      trafficAffects: 'time_only',
      totalDistanceKm: 18.4,
      totalDurationMin: 42,
      excludedFromTotalCount: 0,
      attribution: '© TomTom',
      orderedStops: [
        { recordId: 'b', kind: 'pickup', sequence: 1, hasCoordinates: true, excludedFromTotal: false },
        { recordId: 'a', kind: 'pickup', sequence: 2, hasCoordinates: true, excludedFromTotal: false },
      ],
    });
    saveRouteOrder.mockResolvedValue({
      routeDate: today,
      version: 1,
      source: 'optimized',
      updatedAt: `${today}T17:00:00.000Z`,
      origin: 'shop',
      stops: [],
    });

    const onSaved = vi.fn();
    render(
      <DayRoute
        today={today}
        items={[record('a'), record('b')]}
        routePlan={null}
        onSaved={onSaved}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Otimizar rota' }));

    expect(await screen.findByText(/18,4 km pelas ruas/)).toBeTruthy();
    expect(screen.getByText('© TomTom')).toBeTruthy();
    expect(saveRouteOrder).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Usar esta ordem' }));
    await waitFor(() => expect(saveRouteOrder).toHaveBeenCalledTimes(1));
    expect(saveRouteOrder.mock.calls[0][0].source).toBe('optimized');
    expect(saveRouteOrder.mock.calls[0][0].stops.map((stop: { recordId: string }) => stop.recordId)).toEqual(['b', 'a']);
  });

  it('reverts to the saved order when saving fails', async () => {
    const { ApiError } = await import('../api');
    saveRouteOrder.mockRejectedValue(new ApiError('ROUTE_CONFLICT', 'A lista da rota mudou. Recarregue e tente de novo.'));
    const onSaved = vi.fn();
    const plan = {
      routeDate: today,
      version: 2,
      source: 'manual' as const,
      updatedAt: `${today}T17:00:00.000Z`,
      origin: 'shop' as const,
      stops: [
        { sequence: 1, recordId: 'a', kind: 'pickup' as const, pickupTime: '10:00', hasCoordinates: true, excludedFromTotal: false },
        { sequence: 2, recordId: 'b', kind: 'pickup' as const, pickupTime: '11:00', hasCoordinates: true, excludedFromTotal: false },
      ],
    };
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });

    render(<DayRoute today={today} items={[record('a'), record('b')]} routePlan={plan} onSaved={onSaved} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Descer parada' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ordem' }));

    expect(await screen.findByText(/A lista da rota mudou/)).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });
});
