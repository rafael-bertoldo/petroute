// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppState, PetRecord } from '../types';
import { AppStateProvider } from '../hooks/AppStateProvider';
import DriverPage from './DriverPage';
import MapPage from './MapPage';

const { getState, getRouteMetrics, getDriverLocation } = vi.hoisted(() => ({
  getState: vi.fn(),
  getRouteMetrics: vi.fn(),
  getDriverLocation: vi.fn(),
}));

vi.mock('../date', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../date')>();
  return { ...actual, getTodayIsoDate: () => '2026-12-29' };
});

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    getState: (...args: unknown[]) => getState(...args),
    getRouteMetrics: (...args: unknown[]) => getRouteMetrics(...args),
    getDriverLocation: (...args: unknown[]) => getDriverLocation(...args),
  };
});

vi.mock('../components/DriverMap', () => ({
  default: () => <div>map-stub</div>,
}));

vi.mock('../realtime', () => ({
  connectRealtime: vi.fn(),
  disconnectRealtime: vi.fn(),
  subscribeRealtime: vi.fn(() => () => {}),
  subscribeRealtimeConnect: vi.fn(() => () => {}),
  subscribeRealtimeStatus: vi.fn((cb: (s: string) => void) => {
    cb('disconnected');
    return () => {};
  }),
  getRealtimeStatus: vi.fn(() => 'disconnected'),
  isDuplicateEvent: vi.fn(() => false),
}));

import * as realtime from '../realtime';

function record(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Ana',
    address: 'Rua das Flores, 10',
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
    ...overrides,
  };
}

const plan = {
  routeDate: '2026-12-29',
  version: 1,
  source: 'manual' as const,
  updatedAt: '2026-12-29T17:00:00.000Z',
  origin: 'shop' as const,
  stops: [
    {
      sequence: 1,
      recordId: 'rec-1',
      kind: 'pickup' as const,
      pickupTime: '10:00',
      hasCoordinates: true,
      excludedFromTotal: false,
    },
  ],
};

function stateWith(items: PetRecord[], routePlan = plan): AppState {
  return { items, returningToStore: false, routePlan };
}

function captureConnect(): { fire: () => void } {
  let handler: (() => void) | undefined;
  vi.mocked(realtime.subscribeRealtimeConnect).mockImplementation((cb: () => void) => {
    handler = cb;
    return () => {};
  });
  return {
    fire() {
      handler?.();
    },
  };
}

afterEach(() => {
  cleanup();
  getState.mockReset();
  getRouteMetrics.mockReset();
  getDriverLocation.mockReset();
  vi.mocked(realtime.subscribeRealtimeConnect).mockReset();
  vi.mocked(realtime.subscribeRealtimeConnect).mockReturnValue(() => {});
  vi.useRealTimers();
});

describe('first socket connect resyncs records', () => {
  it('shows a reception map change that landed between the initial GET and connect', async () => {
    const connect = captureConnect();
    getState
      .mockResolvedValueOnce(stateWith([record({ pets: ['Rex'] })]))
      .mockResolvedValueOnce(stateWith([record({ pets: ['Luna'], pickupStatus: 'a_caminho' })]));
    getDriverLocation.mockResolvedValue({ tracking: false, location: null });
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });

    render(
      <MemoryRouter initialEntries={['/mapa']}>
        <AppStateProvider>
          <MapPage />
        </AppStateProvider>
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('Rex')).length).toBeGreaterThan(0);
    await act(async () => {
      connect.fire();
      await Promise.resolve();
    });
    expect((await screen.findAllByText('Luna')).length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Rex')).toHaveLength(0);
  });

  it('shows a driver-web change that landed between the initial GET and connect', async () => {
    const connect = captureConnect();
    getState
      .mockResolvedValueOnce(stateWith([record({ pets: ['Rex'] })]))
      .mockResolvedValueOnce(stateWith([record({ pets: ['Luna'], pickupStatus: 'a_caminho' })]));
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });

    render(
      <MemoryRouter initialEntries={['/motorista']}>
        <AppStateProvider>
          <DriverPage />
        </AppStateProvider>
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('Rex')).length).toBeGreaterThan(0);
    await act(async () => {
      connect.fire();
      await Promise.resolve();
    });
    expect((await screen.findAllByText('Luna')).length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Rex')).toHaveLength(0);
  });

  it('resyncs again on reconnect', async () => {
    const connect = captureConnect();
    getState
      .mockResolvedValueOnce(stateWith([record({ pets: ['Rex'] })]))
      .mockResolvedValueOnce(stateWith([record({ pets: ['Luna'] })]))
      .mockResolvedValueOnce(stateWith([record({ pets: ['Mel'] })]));
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });

    render(
      <MemoryRouter initialEntries={['/motorista']}>
        <AppStateProvider>
          <DriverPage />
        </AppStateProvider>
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('Rex')).length).toBeGreaterThan(0);
    await act(async () => {
      connect.fire();
      await Promise.resolve();
    });
    expect((await screen.findAllByText('Luna')).length).toBeGreaterThan(0);
    await act(async () => {
      connect.fire();
      await Promise.resolve();
    });
    expect((await screen.findAllByText('Mel')).length).toBeGreaterThan(0);
  });

  it('calls metrics once on open even with the extra records GET, and once more when stops change', async () => {
    vi.useFakeTimers();
    const connect = captureConnect();
    getState.mockResolvedValue(stateWith([record()]));
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });
    getDriverLocation.mockResolvedValue({ tracking: false, location: null });

    render(
      <MemoryRouter initialEntries={['/mapa']}>
        <AppStateProvider>
          <MapPage />
        </AppStateProvider>
      </MemoryRouter>,
    );

    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);

    await act(async () => {
      connect.fire();
      await Promise.resolve();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(getState.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);

    getState.mockResolvedValue(
      stateWith([record()], { ...plan, updatedAt: '2026-12-29T18:00:00.000Z', stops: [] }),
    );
    await act(async () => {
      connect.fire();
      await Promise.resolve();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(getRouteMetrics).toHaveBeenCalledTimes(2);
  });

  it('calls metrics once on Atualizar lista when the saved order did not change', async () => {
    vi.useFakeTimers();
    getState.mockResolvedValue(stateWith([record()]));
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });

    render(
      <MemoryRouter initialEntries={['/motorista']}>
        <AppStateProvider>
          <DriverPage />
        </AppStateProvider>
      </MemoryRouter>,
    );

    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);
  });
});
