// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PetRecord } from '../types';
import DayRoute, { EMPTY_ROUTE_MESSAGE, UNSAVED_NOTE } from './DayRoute';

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

function plan(overrides: Record<string, unknown> = {}) {
  return {
    routeDate: today,
    version: 2,
    source: 'manual' as const,
    updatedAt: `${today}T17:00:00.000Z`,
    origin: 'shop' as const,
    stops: [
      { sequence: 1, recordId: 'a', kind: 'pickup' as const, pickupTime: '10:00', hasCoordinates: true, excludedFromTotal: false },
      { sequence: 2, recordId: 'b', kind: 'pickup' as const, pickupTime: '11:00', hasCoordinates: true, excludedFromTotal: false },
    ],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  optimizeRoute.mockReset();
  saveRouteOrder.mockReset();
  getRouteMetrics.mockReset();
  vi.useRealTimers();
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

  it('lists today eligible stops as unsaved and saves the first manual order', async () => {
    saveRouteOrder.mockResolvedValue(plan({ version: 1, source: 'manual' }));
    const onSaved = vi.fn();
    render(
      <DayRoute
        today={today}
        items={[
          record('b', { pickupTime: '11:00' }),
          record('a', { pickupTime: '09:00' }),
          record('service', { pickupStatus: 'coletado', returnStatus: 'pendente' }),
        ]}
        routePlan={null}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByText(UNSAVED_NOTE)).toBeTruthy();
    expect(screen.getByText('a')).toBeTruthy();
    expect(screen.getByText('b')).toBeTruthy();
    expect(screen.queryByText('service')).toBeNull();
    expect(getRouteMetrics).not.toHaveBeenCalled();
    expect(saveRouteOrder).not.toHaveBeenCalled();
    expect(optimizeRoute).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Descer parada a/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ordem' }));

    await waitFor(() => expect(saveRouteOrder).toHaveBeenCalledTimes(1));
    expect(saveRouteOrder.mock.calls[0][0]).toMatchObject({
      expectedVersion: 0,
      source: 'manual',
    });
    expect(saveRouteOrder.mock.calls[0][0].stops.map((stop: { recordId: string }) => stop.recordId)).toEqual(['b', 'a']);
    expect(onSaved).toHaveBeenCalled();
  });

  it('shows the empty message only when there are no eligible stops', () => {
    render(
      <DayRoute
        today={today}
        items={[record('other', { pickupDate: '2026-12-28' })]}
        routePlan={null}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByText(EMPTY_ROUTE_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(UNSAVED_NOTE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salvar ordem' })).toBeNull();
    expect(getRouteMetrics).not.toHaveBeenCalled();
  });

  it('calls metrics once on open, not on a status change that leaves the stops', async () => {
    vi.useFakeTimers();
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });
    const saved = plan();
    const { rerender } = render(
      <DayRoute today={today} items={[record('a'), record('b')]} routePlan={saved} onSaved={vi.fn()} />,
    );

    await vi.advanceTimersByTimeAsync(300);
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);

    rerender(
      <DayRoute
        today={today}
        items={[record('a', { pickupStatus: 'a_caminho' }), record('b')]}
        routePlan={{ ...saved, stops: [...saved.stops] }}
        onSaved={vi.fn()}
      />,
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);

    rerender(
      <DayRoute
        today={today}
        items={[record('a'), record('b')]}
        routePlan={{
          ...saved,
          updatedAt: `${today}T18:00:00.000Z`,
          stops: [saved.stops[0]],
        }}
        onSaved={vi.fn()}
      />,
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(getRouteMetrics).toHaveBeenCalledTimes(2);
  });

  it('reverts to the saved order when saving fails', async () => {
    const { ApiError } = await import('../api');
    saveRouteOrder.mockRejectedValue(new ApiError('ROUTE_CONFLICT', 'A lista da rota mudou. Recarregue e tente de novo.'));
    const onSaved = vi.fn();
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });

    render(<DayRoute today={today} items={[record('a'), record('b')]} routePlan={plan()} onSaved={onSaved} />);

    fireEvent.click(screen.getAllByRole('button', { name: /Descer parada/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ordem' }));

    expect(await screen.findByText(/A lista da rota mudou/)).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });
});
