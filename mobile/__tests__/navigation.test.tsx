import { act, fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import type { AppState, PetRecord } from '../src/api/types';
import { saveDeviceToken } from '../src/auth/deviceToken';
import { queryClient } from '../src/query/queryClient';

/**
 * Expo Router 58 applies navigation asynchronously. Flush the pending updates
 * inside act() before asserting on the next screen so screen transitions and
 * the router state are settled.
 */
async function pressButton(button: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    fireEvent.press(button);
  });
}

function makeRecord(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Maria',
    address: 'Rua A, 123',
    pets: ['Rex', 'Mimi'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    observations: null,
    paymentStatus: 'pago',
    paid: true,
    outstandingAmount: null,
    estimatedRoundTripDistanceKm: null,
    estimatedRoundTripDurationMin: null,
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    serviceStatus: null,
    createdAt: '2026-12-03T21:00:00.000Z',
    completed: false,
    ...overrides,
  };
}

function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  } as unknown as Response;
}

function driverMeResponse(): Response {
  return jsonResponse({
    device: {
      id: 'dev-nav',
      shopId: 'shop-nav',
      label: null,
      platform: 'android',
      deviceId: 'device-nav',
      lastSeenAt: '2026-12-03T12:00:00.000Z',
      revokedAt: null,
    },
  });
}

function mockDriverApi(records: AppState) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/auth/driver/me')) return driverMeResponse();
    return jsonResponse(records);
  });
}

const originalFetch = global.fetch;
const fetchMock = jest.fn();

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 3, 12, 0, 0));
  fetchMock.mockReset();
  mockDriverApi({ items: [], returningToStore: false });
  global.fetch = fetchMock as unknown as typeof fetch;
  await saveDeviceToken('navigation-device-token');
});

afterEach(() => {
  jest.useRealTimers();
  queryClient.clear();
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

describe('base navigation', () => {
  it('renders the daily list at the root route', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    expect(screen).toHavePathname('/');
    expect(
      await screen.findByText(
        'Não há pets agendados hoje',
      ),
    ).toBeOnTheScreen();
  });

  it('navigates from a daily-list card to the record detail', async () => {
    mockDriverApi({ items: [makeRecord()], returningToStore: false });
    await renderRouter('./app', { initialUrl: '/' });

    await pressButton(await screen.findByTestId('record-card-rec-1'));

    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();
    expect(screen.getByText('Maria')).toBeOnTheScreen();
    expect(screen).toHavePathname('/record/rec-1');
  });

  it('renders the settings route', async () => {
    await renderRouter('./app', { initialUrl: '/settings' });

    expect(
      await screen.findByText(/Permissões de localização, notificações/),
    ).toBeOnTheScreen();
    expect(screen).toHavePathname('/settings');
  });

  it('returns home from the detail screen using the back action', async () => {
    mockDriverApi({ items: [makeRecord()], returningToStore: false });
    await renderRouter('./app', { initialUrl: '/' });

    await pressButton(await screen.findByTestId('record-card-rec-1'));
    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();

    await pressButton(screen.getByRole('button', { name: 'Voltar para Pets do dia' }));

    expect(await screen.findByTestId('record-card-rec-1')).toBeOnTheScreen();
    expect(screen).toHavePathname('/');
  });

  it('renders the not-found screen for an unknown route', async () => {
    await renderRouter('./app', { initialUrl: '/rota-que-nao-existe' });

    expect(await screen.findByText('Rota não encontrada')).toBeOnTheScreen();
  });

  it('resolves the /record/:id deep-link path directly', async () => {
    mockDriverApi({
      items: [makeRecord({ id: 'deep-link-42' })],
      returningToStore: false,
    });

    await renderRouter('./app', { initialUrl: '/record/deep-link-42' });

    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();
    expect(screen.getByText('Maria')).toBeOnTheScreen();
    expect(screen).toHavePathname('/record/deep-link-42');
  });
});
