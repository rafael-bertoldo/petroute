import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import {
  emitBarcodeScanned,
  requestPermission as cameraRequestPermission,
  setCameraPermission,
} from '../jest.expoCamera';

import { getPlatform } from '../src/api/driverAuth';
import {
  discardDeviceTokenCache,
  getDeviceToken,
  saveDeviceToken,
} from '../src/auth/deviceToken';
import { getCachedDeviceId } from '../src/auth/deviceIdentity';
import { REVOKED_MESSAGE } from '../src/auth/unauthorized';
import { queryClient } from '../src/query/queryClient';

jest.mock('expo-device', () => ({
  deviceName: 'Aparelho Teste',
  modelName: 'Modelo',
}));

const originalFetch = global.fetch;
const fetchMock = jest.fn();
let initialUrlSpy: jest.SpyInstance;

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

function claimPayload(token = 'issued-token') {
  return {
    token,
    device: {
      id: 'dev-1',
      shopId: 'shop-1',
      label: 'Aparelho Teste',
      platform: getPlatform(),
      deviceId: 'device-1',
      createdAt: '2026-12-21T12:00:00.000Z',
    },
  };
}

function emptyRecords() {
  return jsonResponse({ items: [], returningToStore: false });
}

function invalidInvite() {
  return jsonResponse(
    { error: { code: 'DRIVER_INVITE_INVALID', message: 'Convite inválido ou expirado.' } },
    401,
  );
}

function revoked() {
  return jsonResponse(
    { error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' } },
    401,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(emptyRecords());
  global.fetch = fetchMock as unknown as typeof fetch;
  initialUrlSpy = jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
});

afterEach(async () => {
  initialUrlSpy.mockRestore();
  queryClient.clear();
  global.fetch = originalFetch;
  jest.useRealTimers();
});

async function submitInvite(value: string) {
  expect(await screen.findByTestId('invite-input')).toBeOnTheScreen();
  await act(async () => {
    fireEvent.changeText(screen.getByTestId('invite-input'), value);
  });
  await act(async () => {
    fireEvent.press(screen.getByTestId('bind-submit'));
  });
}

describe('driver device bootstrap and binding', () => {
  it('shows the bind screen when the device has no token', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('Vincular aparelho')).toBeOnTheScreen();
    expect(screen.queryByText('Não há pets agendados hoje')).toBeNull();
    expect(screen.queryByText('Senha')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stores a valid claim and the next launch opens the daily list', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/claim')) return jsonResponse(claimPayload());
      if (url.includes('/auth/driver/me')) return jsonResponse({ device: sessionDevice() });
      return emptyRecords();
    });

    const first = await renderRouter('./app', { initialUrl: '/' });
    expect(await screen.findByText('Vincular aparelho')).toBeOnTheScreen();

    await submitInvite('ab cd');

    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
    expect(await getDeviceToken()).toBe('issued-token');

    const claimCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/auth/driver/claim'),
    );
    expect(claimCall).toBeDefined();
    const body = JSON.parse(String((claimCall?.[1] as RequestInit).body));
    expect(body).toEqual({
      code: 'abcd',
      platform: getPlatform(),
      deviceId: getCachedDeviceId(),
      deviceLabel: 'Aparelho Teste',
    });
    const headers = (claimCall?.[1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();

    first.unmount();
    discardDeviceTokenCache();
    expect(await getDeviceToken()).toBe('issued-token');
  });

  it('keeps an invalid invite on the bind screen and stores nothing', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/claim')) return invalidInvite();
      return emptyRecords();
    });

    await renderRouter('./app', { initialUrl: '/' });
    await submitInvite('https://app.petroute.test/motorista?invite=usado');

    expect(await screen.findByText('Convite inválido ou expirado.')).toBeOnTheScreen();
    expect(screen.getByText('Vincular aparelho')).toBeOnTheScreen();
    expect(screen.queryByText(REVOKED_MESSAGE)).toBeNull();
    expect(await getDeviceToken()).toBeNull();
    expect(screen.getByTestId('invite-input').props.value).toBe(
      'https://app.petroute.test/motorista?invite=usado',
    );
  });

  it('opens the daily list directly when the saved token is still valid', async () => {
    await saveDeviceToken('stored-token');
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/me')) return jsonResponse({ device: sessionDevice() });
      return emptyRecords();
    });

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
    expect(screen.queryByTestId('bind-submit')).toBeNull();
    expect(await getDeviceToken()).toBe('stored-token');
  });

  it('returns to the bind screen when the saved token is revoked on bootstrap', async () => {
    await saveDeviceToken('revoked-token');
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/me')) return revoked();
      return emptyRecords();
    });

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText(REVOKED_MESSAGE)).toBeOnTheScreen();
    expect(screen.getByText('Vincular aparelho')).toBeOnTheScreen();
    expect(await getDeviceToken()).toBeNull();
  });

  it('keeps the bound token when a later request is forbidden', async () => {
    await saveDeviceToken('stored-token');
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/me')) return jsonResponse({ device: sessionDevice() });
      return jsonResponse(
        { error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } },
        403,
      );
    });

    await renderRouter('./app', { initialUrl: '/' });

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => String(call[0]).includes('/records')),
      ).toBe(true);
    });
    expect(screen.queryByText(REVOKED_MESSAGE)).toBeNull();
    expect(screen.queryByText('Vincular aparelho')).toBeNull();
    expect(screen.queryByTestId('bind-submit')).toBeNull();
    expect(await getDeviceToken()).toBe('stored-token');
  });

  it('returns to the bind screen when a later request is unauthorized', async () => {
    await saveDeviceToken('stored-token');
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/me')) return jsonResponse({ device: sessionDevice() });
      return revoked();
    });

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText(REVOKED_MESSAGE)).toBeOnTheScreen();
    expect(screen.getByText('Vincular aparelho')).toBeOnTheScreen();
    expect(await getDeviceToken()).toBeNull();
  });

  it('prefills and submits a petroute invite link opened while unbound', async () => {
    let releaseClaim: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/claim')) {
        return new Promise<Response>((resolve) => {
          releaseClaim = resolve;
        });
      }
      if (url.includes('/auth/driver/me')) return Promise.resolve(jsonResponse({ device: sessionDevice() }));
      return Promise.resolve(emptyRecords());
    });

    await renderRouter('./app', { initialUrl: '/invite?code=DEEPLINK9' });

    expect(await screen.findByDisplayValue('DEEPLINK9')).toBeOnTheScreen();
    await act(async () => {
      releaseClaim(jsonResponse(claimPayload('deep-token')));
    });

    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
    expect(await getDeviceToken()).toBe('deep-token');
    const claimCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/auth/driver/claim'),
    );
    expect(JSON.parse(String((claimCall?.[1] as RequestInit).body)).code).toBe('DEEPLINK9');
  });

  it('submits a web invite link received as the initial URL', async () => {
    initialUrlSpy.mockResolvedValue('https://app.petroute.test/motorista?invite=WEB99');
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/claim')) return jsonResponse(claimPayload('web-token'));
      if (url.includes('/auth/driver/me')) return jsonResponse({ device: sessionDevice() });
      return emptyRecords();
    });

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
    const claimCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/auth/driver/claim'),
    );
    expect(JSON.parse(String((claimCall?.[1] as RequestInit).body)).code).toBe('WEB99');
  });

  it('asks for a code when the field is empty', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    expect(await screen.findByText('Vincular aparelho')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByTestId('bind-submit'));
    });

    expect(await screen.findByText('Informe o código ou o link do convite.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not request camera permission on mount and still shows paste', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('Vincular aparelho')).toBeOnTheScreen();
    expect(screen.getByTestId('invite-qr-block')).toBeOnTheScreen();
    expect(screen.getByText('Para ler o QR, permita o uso da câmera.')).toBeOnTheScreen();
    expect(screen.getByText('Permitir câmera')).toBeOnTheScreen();
    expect(screen.getByTestId('invite-input')).toBeOnTheScreen();
    expect(cameraRequestPermission).not.toHaveBeenCalled();
  });

  it('claims once from a valid QR scan', async () => {
    setCameraPermission({ granted: true, status: 'granted', canAskAgain: true });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/claim')) return jsonResponse(claimPayload('qr-token'));
      if (url.includes('/auth/driver/me')) return jsonResponse({ device: sessionDevice() });
      return emptyRecords();
    });

    await renderRouter('./app', { initialUrl: '/' });
    expect(await screen.findByText('Aponte para o QR do convite.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Leitor de QR do convite')).toBeOnTheScreen();

    await act(async () => {
      emitBarcodeScanned('petroute://invite?code=QRCODE1');
    });

    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
    expect(await getDeviceToken()).toBe('qr-token');
    const claimCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes('/auth/driver/claim'),
    );
    expect(claimCalls).toHaveLength(1);
    expect(JSON.parse(String((claimCalls[0]?.[1] as RequestInit).body)).code).toBe('QRCODE1');
  });

  it('does not claim twice when the scanner repeats the same callback', async () => {
    setCameraPermission({ granted: true, status: 'granted', canAskAgain: true });
    let releaseClaim: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/claim')) {
        return new Promise<Response>((resolve) => {
          releaseClaim = resolve;
        });
      }
      if (url.includes('/auth/driver/me')) return Promise.resolve(jsonResponse({ device: sessionDevice() }));
      return Promise.resolve(emptyRecords());
    });

    await renderRouter('./app', { initialUrl: '/' });
    expect(await screen.findByTestId('invite-qr-camera')).toBeOnTheScreen();

    await act(async () => {
      emitBarcodeScanned('QRREPEAT');
      emitBarcodeScanned('QRREPEAT');
      emitBarcodeScanned('QRREPEAT');
    });

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.filter((call) => String(call[0]).includes('/auth/driver/claim')),
      ).toHaveLength(1);
    });

    await act(async () => {
      releaseClaim(jsonResponse(claimPayload('repeat-token')));
    });
    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
  });

  it('rejects an invalid QR without calling the API', async () => {
    setCameraPermission({ granted: true, status: 'granted', canAskAgain: true });

    await renderRouter('./app', { initialUrl: '/' });
    expect(await screen.findByTestId('invite-qr-camera')).toBeOnTheScreen();

    await act(async () => {
      emitBarcodeScanned('https://example.test/not-an-invite');
    });

    expect(
      await screen.findByText('Este QR não é um convite do PetRoute. Tente de novo ou cole o código.'),
    ).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('invite-input')).toBeOnTheScreen();
  });

  it('still allows paste when camera permission is denied', async () => {
    setCameraPermission({ granted: false, status: 'denied', canAskAgain: true });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/claim')) return jsonResponse(claimPayload('paste-token'));
      if (url.includes('/auth/driver/me')) return jsonResponse({ device: sessionDevice() });
      return emptyRecords();
    });

    await renderRouter('./app', { initialUrl: '/' });
    expect(
      await screen.findByText('Sem acesso à câmera. Cole o código ou o link abaixo.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Permitir câmera')).toBeOnTheScreen();

    await submitInvite('PASTEOK');

    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
    expect(await getDeviceToken()).toBe('paste-token');
  });

  it('keeps the QR reader on the revoked bind screen', async () => {
    await saveDeviceToken('revoked-token');
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/driver/me')) return revoked();
      return emptyRecords();
    });

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText(REVOKED_MESSAGE)).toBeOnTheScreen();
    expect(screen.getByTestId('invite-qr-block')).toBeOnTheScreen();
    expect(screen.getByTestId('invite-input')).toBeOnTheScreen();
    expect(screen.getByText('ou cole o código')).toBeOnTheScreen();
  });
});
