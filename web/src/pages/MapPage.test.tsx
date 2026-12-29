// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppState, DriverLocationState, PetRecord } from '../types';

const getDriverLocationMock = vi.hoisted(() => vi.fn());
vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, getDriverLocation: getDriverLocationMock };
});

vi.mock('../components/DriverMap', () => ({
  default: ({ tracking, location }: { tracking: boolean; location: { lat: number } | null }) => (
    <div>
      {location ? `marker:${location.lat}` : 'no-marker'}
      <span>{tracking ? 'tracking-live' : 'tracking-idle'}</span>
    </div>
  ),
}));

const appState: { current: AppState } = {
  current: { items: [], returningToStore: false },
};

vi.mock('../hooks/AppStateProvider', () => ({
  useAppStateContext: () => ({
    state: appState.current,
    loading: false,
    error: false,
    refresh: vi.fn(),
  }),
}));

vi.mock('../realtime', () => ({
  subscribeRealtime: vi.fn(() => () => {}),
  subscribeRealtimeConnect: vi.fn(() => () => {}),
  isDuplicateEvent: vi.fn(() => false),
}));

import MapPage from './MapPage';

const today = new Date();
const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

function record(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'record-1',
    tutor: 'Ana',
    address: 'Rua das Flores, 10',
    cep: null,
    pets: ['Rex'],
    pickupDate: todayIso,
    pickupTime: '14:30',
    observations: null,
    paid: true,
    paymentStatus: 'pago',
    outstandingAmount: null,
    createdAt: '2026-12-09T12:00:00.000Z',
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    completed: false,
    latitude: null,
    longitude: null,
    ...overrides,
  };
}

const liveLocation: DriverLocationState = {
  tracking: true,
  location: {
    driverId: 'single-driver',
    lat: -30.03,
    lng: -51.23,
    accuracyM: 10,
    heading: null,
    speedMps: null,
    timestamp: '2026-12-24T12:00:00.000Z',
    updatedAt: '2026-12-24T12:00:00.000Z',
  },
};

afterEach(() => {
  cleanup();
  getDriverLocationMock.mockReset();
});

describe('MapPage', () => {
  it('shows live location while a trip is active', async () => {
    appState.current = {
      items: [record({ pickupStatus: 'a_caminho' })],
      returningToStore: false,
    };
    getDriverLocationMock.mockResolvedValue(liveLocation);

    render(<MapPage />);

    expect(await screen.findByText('Localização do motorista em tempo real.')).toBeTruthy();
    expect(screen.getByText('marker:-30.03')).toBeTruthy();
    expect(screen.getByText('tracking-live')).toBeTruthy();
    expect(screen.getByText('Retirada a caminho')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Próximas coletas/ })).toBeTruthy();
  });

  it('shows the last active location when the driver is idle', async () => {
    appState.current = {
      items: [record()],
      returningToStore: false,
    };
    getDriverLocationMock.mockResolvedValue({
      tracking: false,
      location: {
        driverId: 'single-driver',
        lat: -30.1,
        lng: -51.2,
        accuracyM: null,
        heading: null,
        speedMps: null,
        timestamp: '2026-12-24T11:00:00.000Z',
        updatedAt: '2026-12-24T11:00:00.000Z',
      },
    });

    render(<MapPage />);

    expect(await screen.findByText(/Última localização ativa em/)).toBeTruthy();
    expect(screen.getByText('tracking-idle')).toBeTruthy();
    expect(screen.getAllByText('Sem localização no mapa').length).toBeGreaterThan(0);
  });

  it('treats returning-to-store as live tracking even without an a_caminho trip', async () => {
    appState.current = {
      items: [record({ pickupStatus: 'coletado', latitude: -30.1, longitude: -51.2 })],
      returningToStore: true,
    };
    getDriverLocationMock.mockResolvedValue({
      tracking: true,
      location: {
        driverId: 'single-driver',
        lat: -30.05,
        lng: -51.21,
        accuracyM: null,
        heading: null,
        speedMps: null,
        timestamp: '2026-12-24T12:10:00.000Z',
        updatedAt: '2026-12-24T12:10:00.000Z',
      },
    });

    render(<MapPage />);

    expect(await screen.findByText('Localização do motorista em tempo real.')).toBeTruthy();
    expect(screen.getByText('Motorista retornando à loja')).toBeTruthy();
    expect(screen.getByText('marker:-30.05')).toBeTruthy();
    expect(screen.getByText('tracking-live')).toBeTruthy();
    expect(screen.getByText('A caminho da loja')).toBeTruthy();
  });

  it('splits today records into coletas, em serviço and devoluções with counts', async () => {
    appState.current = {
      items: [
        record({ id: 'p1', pets: ['Rex'], pickupStatus: 'pendente', pickupTime: '09:00' }),
        record({
          id: 's1',
          pets: ['Mimi', 'Bob'],
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
          pickupTime: '10:00',
          latitude: -30,
          longitude: -51,
        }),
        record({
          id: 'd1',
          pets: ['Nina'],
          pickupStatus: 'coletado',
          returnStatus: 'a_caminho',
          pickupTime: '11:00',
          latitude: -30.1,
          longitude: -51.1,
        }),
        record({
          id: 'done',
          pets: ['Done'],
          pickupStatus: 'coletado',
          returnStatus: 'entregue',
          completed: true,
          pickupTime: '08:00',
        }),
      ],
      returningToStore: false,
    };
    getDriverLocationMock.mockResolvedValue({ tracking: false, location: null });

    render(<MapPage />);

    expect(screen.getByRole('heading', { name: 'Rota do dia' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Otimizar rota' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Próximas coletas \(1\)/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Em serviço \(1\)/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Próximas devoluções \(1\)/ })).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThan(0);
    expect(screen.getByText('Mimi e Bob')).toBeTruthy();
    expect(screen.getAllByText('Nina').length).toBeGreaterThan(0);
    expect(screen.getByText('Aguardando coleta')).toBeTruthy();
    expect(screen.getByText('Devolução a caminho')).toBeTruthy();
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('moves a record across groups when status changes without remounting page logic', async () => {
    appState.current = {
      items: [record({ id: 'flow', pets: ['Rex'], pickupStatus: 'pendente' })],
      returningToStore: false,
    };
    getDriverLocationMock.mockResolvedValue({ tracking: false, location: null });

    const { rerender } = render(<MapPage />);
    expect(screen.getByRole('heading', { name: /Próximas coletas \(1\)/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Em serviço \(0\)/ })).toBeTruthy();

    appState.current = {
      items: [
        record({
          id: 'flow',
          pets: ['Rex'],
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
      ],
      returningToStore: false,
    };
    rerender(<MapPage />);
    expect(screen.getByRole('heading', { name: /Próximas coletas \(0\)/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Em serviço \(1\)/ })).toBeTruthy();

    appState.current = {
      items: [
        record({
          id: 'flow',
          pets: ['Rex'],
          pickupStatus: 'coletado',
          returnStatus: 'a_caminho',
        }),
      ],
      returningToStore: false,
    };
    rerender(<MapPage />);
    expect(screen.getByRole('heading', { name: /Próximas devoluções \(1\)/ })).toBeTruthy();
    expect(screen.getByText('Devolução a caminho')).toBeTruthy();

    appState.current = {
      items: [
        record({
          id: 'flow',
          pets: ['Rex'],
          pickupStatus: 'coletado',
          returnStatus: 'entregue',
          completed: true,
        }),
      ],
      returningToStore: false,
    };
    rerender(<MapPage />);
    expect(screen.getByRole('heading', { name: /Próximas devoluções \(0\)/ })).toBeTruthy();
    expect(screen.getByText('Nenhuma devolução pronta ou a caminho no momento.')).toBeTruthy();
  });
});
