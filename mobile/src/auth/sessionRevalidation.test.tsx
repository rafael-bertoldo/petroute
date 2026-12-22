import { act, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';
import { Linking } from 'react-native';

import { saveDeviceToken, getDeviceToken } from './deviceToken';
import { AuthProvider, useAuth } from './AuthProvider';
import { REVOKED_MESSAGE } from './unauthorized';
import { queryClient } from '../query/queryClient';

function Probe() {
  const { status, notice } = useAuth();
  return (
    <>
      <Text testID="auth-status">{status}</Text>
      {notice ? <Text>{notice}</Text> : null}
    </>
  );
}

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function sessionDevice() {
  return {
    id: 'dev-1',
    shopId: 'shop-1',
    label: 'Aparelho Teste',
    platform: 'android',
    deviceId: 'device-1',
    lastSeenAt: '2026-12-21T12:00:00.000Z',
    revokedAt: null,
  };
}

function revoked() {
  return jsonResponse(
    { error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' } },
    401,
  );
}

const originalFetch = global.fetch;
const fetchMock = jest.fn();
let appStateListeners: Array<(status: string) => void> = [];
let addEventListenerSpy: jest.SpyInstance;
let initialUrlSpy: jest.SpyInstance;

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  initialUrlSpy = jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  appStateListeners = [];
  addEventListenerSpy = jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      appStateListeners.push(listener as (status: string) => void);
      return { remove: jest.fn() };
    });
});

afterEach(() => {
  addEventListenerSpy.mockRestore();
  initialUrlSpy.mockRestore();
  queryClient.clear();
  global.fetch = originalFetch;
  jest.useRealTimers();
});

async function renderReadySession() {
  await saveDeviceToken('stored-token');
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  expect(await screen.findByText('ready')).toBeOnTheScreen();
}

describe('ready session revalidation', () => {
  it('returns to bind when the 15s check reports a revoked device', async () => {
    jest.useFakeTimers();
    let meCalls = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/driver/me')) {
        meCalls += 1;
        return meCalls > 1 ? revoked() : jsonResponse({ device: sessionDevice() });
      }
      return jsonResponse({ items: [], returningToStore: false });
    });

    await renderReadySession();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
    });

    expect(await screen.findByText('unbound')).toBeOnTheScreen();
    expect(screen.getByText(REVOKED_MESSAGE)).toBeOnTheScreen();
    expect(await getDeviceToken()).toBeNull();
  });

  it('returns to bind when the foreground check reports a revoked device', async () => {
    let revokedNow = false;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/driver/me')) {
        return revokedNow ? revoked() : jsonResponse({ device: sessionDevice() });
      }
      return jsonResponse({ items: [], returningToStore: false });
    });

    await renderReadySession();
    revokedNow = true;

    const snapshot = [...appStateListeners];
    await act(async () => {
      for (const listener of snapshot) listener('background');
      for (const listener of snapshot) listener('active');
    });

    expect(await screen.findByText('unbound')).toBeOnTheScreen();
    expect(screen.getByText(REVOKED_MESSAGE)).toBeOnTheScreen();
    expect(await getDeviceToken()).toBeNull();
  });

  it('keeps the session when revalidation fails because of the network', async () => {
    jest.useFakeTimers();
    let meCalls = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/driver/me')) {
        meCalls += 1;
        if (meCalls > 1) throw new Error('network down');
        return jsonResponse({ device: sessionDevice() });
      }
      return jsonResponse({ items: [], returningToStore: false });
    });

    await renderReadySession();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').props.children).toBe('ready');
    });
    expect(screen.queryByText(REVOKED_MESSAGE)).toBeNull();
    expect(await getDeviceToken()).toBe('stored-token');
  });
});
