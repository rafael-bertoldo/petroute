import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (...args: unknown[]) => void;

const ioMock = vi.hoisted(() => vi.fn());
const refreshAccessTokenOnce = vi.hoisted(() => vi.fn(async () => null as string | null));

vi.mock('socket.io-client', () => ({
  io: ioMock,
}));

vi.mock('./authSession', () => ({
  refreshAccessTokenOnce,
}));

type FakeSocket = {
  connected: boolean;
  auth: unknown;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  removeAllListeners: ReturnType<typeof vi.fn>;
  io: {
    reconnection: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
    removeAllListeners: ReturnType<typeof vi.fn>;
  };
  emitEvent: (event: string, payload?: unknown) => void;
  emitIo: (event: string, payload?: unknown) => void;
  resolveAuth: () => Promise<Record<string, string>>;
};

function createFakeSocket(): FakeSocket {
  const handlers = new Map<string, Set<Handler>>();
  const ioHandlers = new Map<string, Set<Handler>>();

  const socket: FakeSocket = {
    connected: false,
    auth: {},
    connect: vi.fn(() => {
      socket.connected = true;
      handlers.get('connect')?.forEach((handler) => handler());
    }),
    disconnect: vi.fn(() => {
      const wasConnected = socket.connected;
      socket.connected = false;
      if (wasConnected) {
        handlers.get('disconnect')?.forEach((handler) => handler('io client disconnect'));
      }
    }),
    on: vi.fn((event: string, handler: Handler) => {
      const set = handlers.get(event) ?? new Set<Handler>();
      set.add(handler);
      handlers.set(event, set);
    }),
    removeAllListeners: vi.fn(() => {
      handlers.clear();
    }),
    io: {
      reconnection: vi.fn(),
      on: vi.fn((event: string, handler: Handler) => {
        const set = ioHandlers.get(event) ?? new Set<Handler>();
        set.add(handler);
        ioHandlers.set(event, set);
      }),
      removeAllListeners: vi.fn(() => {
        ioHandlers.clear();
      }),
    },
    emitEvent(event: string, payload?: unknown) {
      handlers.get(event)?.forEach((handler) => handler(payload));
    },
    emitIo(event: string, payload?: unknown) {
      ioHandlers.get(event)?.forEach((handler) => handler(payload));
    },
    resolveAuth() {
      return new Promise((resolve) => {
        const auth = socket.auth;
        if (typeof auth === 'function') {
          (auth as (cb: (value: Record<string, string>) => void) => void)(resolve);
          return;
        }
        resolve(auth as Record<string, string>);
      });
    },
  };

  return socket;
}

async function loadRealtime() {
  return import('./realtime');
}

describe('realtime handshake auth', () => {
  let fakeSocket: FakeSocket;
  let accessToken: string | null;

  beforeEach(() => {
    accessToken = null;
    fakeSocket = createFakeSocket();
    ioMock.mockReset();
    ioMock.mockImplementation((_url: string, options: { auth?: unknown }) => {
      fakeSocket.auth = options.auth ?? {};
      return fakeSocket;
    });
    refreshAccessTokenOnce.mockReset();
    refreshAccessTokenOnce.mockResolvedValue(null);
    vi.unstubAllEnvs();
  });

  afterEach(async () => {
    const realtime = await loadRealtime();
    realtime.resetRealtimeForTests();
    vi.unstubAllEnvs();
  });

  it('uses the access JWT in the handshake when a session token exists', async () => {
    vi.stubEnv('VITE_REALTIME_CLIENT_TOKEN', 'env-token');
    const realtime = await loadRealtime();
    accessToken = 'access-jwt-1';
    realtime.setRealtimeAuthTokenGetter(() => accessToken);

    realtime.connectRealtime();

    await expect(fakeSocket.resolveAuth()).resolves.toEqual({
      client: 'reception',
      token: 'access-jwt-1',
    });
  });

  it('falls back to VITE_REALTIME_CLIENT_TOKEN when there is no session JWT', async () => {
    vi.stubEnv('VITE_REALTIME_CLIENT_TOKEN', 'env-token');
    const realtime = await loadRealtime();
    realtime.setRealtimeAuthTokenGetter(() => accessToken);

    realtime.connectRealtime();

    await expect(fakeSocket.resolveAuth()).resolves.toEqual({
      client: 'reception',
      token: 'env-token',
    });
  });

  it('reads the latest access JWT on reconnect instead of a stale token', async () => {
    const realtime = await loadRealtime();
    accessToken = 'access-jwt-old';
    realtime.setRealtimeAuthTokenGetter(() => accessToken);
    realtime.connectRealtime();

    await expect(fakeSocket.resolveAuth()).resolves.toMatchObject({ token: 'access-jwt-old' });

    accessToken = 'access-jwt-new';
    fakeSocket.emitIo('reconnect_attempt');

    await expect(fakeSocket.resolveAuth()).resolves.toEqual({
      client: 'reception',
      token: 'access-jwt-new',
    });
  });

  it('reconnects once with a refreshed JWT after realtime.error UNAUTHORIZED', async () => {
    const realtime = await loadRealtime();
    accessToken = 'expired-jwt';
    realtime.setRealtimeAuthTokenGetter(() => accessToken);
    refreshAccessTokenOnce.mockImplementation(async () => {
      accessToken = 'fresh-jwt';
      return 'fresh-jwt';
    });

    realtime.connectRealtime();
    fakeSocket.emitEvent('realtime.error', {
      event: 'realtime.error',
      payload: { code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' },
    });

    await vi.waitFor(() => {
      expect(refreshAccessTokenOnce).toHaveBeenCalledTimes(1);
      expect(fakeSocket.connect).toHaveBeenCalledTimes(2);
    });
    await expect(fakeSocket.resolveAuth()).resolves.toMatchObject({ token: 'fresh-jwt' });
  });

  it('does not loop reconnects when refresh fails after UNAUTHORIZED', async () => {
    const realtime = await loadRealtime();
    accessToken = 'expired-jwt';
    realtime.setRealtimeAuthTokenGetter(() => accessToken);
    refreshAccessTokenOnce.mockResolvedValue(null);

    realtime.connectRealtime();
    expect(fakeSocket.connect).toHaveBeenCalledTimes(1);

    fakeSocket.emitEvent('realtime.error', {
      event: 'realtime.error',
      payload: { code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' },
    });

    await vi.waitFor(() => {
      expect(refreshAccessTokenOnce).toHaveBeenCalledTimes(1);
      expect(fakeSocket.disconnect).toHaveBeenCalled();
    });

    fakeSocket.emitEvent('realtime.error', {
      event: 'realtime.error',
      payload: { code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' },
    });
    fakeSocket.emitEvent('connect_error', new Error('Não autorizado para conectar no realtime.'));
    fakeSocket.emitIo('reconnect_attempt');

    await Promise.resolve();
    await Promise.resolve();

    expect(refreshAccessTokenOnce).toHaveBeenCalledTimes(1);
    expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    expect(fakeSocket.io.reconnection).toHaveBeenCalledWith(false);
  });
});

describe('realtime domain events', () => {
  let fakeSocket: FakeSocket;

  beforeEach(() => {
    fakeSocket = createFakeSocket();
    ioMock.mockReset();
    ioMock.mockImplementation((_url: string, options: { auth?: unknown }) => {
      fakeSocket.auth = options.auth ?? {};
      return fakeSocket;
    });
    refreshAccessTokenOnce.mockReset();
    refreshAccessTokenOnce.mockResolvedValue(null);
  });

  afterEach(async () => {
    const realtime = await loadRealtime();
    realtime.resetRealtimeForTests();
  });

  it('notifies on the first connect and again on reconnect so missed events are resynced', async () => {
    const realtime = await loadRealtime();
    const onConnect = vi.fn();
    realtime.subscribeRealtimeConnect(onConnect);
    realtime.connectRealtime();
    expect(onConnect).toHaveBeenCalledTimes(1);

    fakeSocket.emitEvent('connect');
    expect(onConnect).toHaveBeenCalledTimes(2);
  });

  it('listens for driver.device.changed and delivers it to subscribers', async () => {
    const realtime = await loadRealtime();
    const handler = vi.fn();
    realtime.connectRealtime();
    realtime.subscribeRealtime('driver.device.changed', handler);

    const envelope = {
      event: 'driver.device.changed',
      eventId: 'evt-device-1',
      occurredAt: '2026-12-22T12:00:00.000Z',
      version: 1,
      payload: { reason: 'claimed', deviceId: 'device-1' },
    };
    fakeSocket.emitEvent('driver.device.changed', envelope);

    expect(handler).toHaveBeenCalledWith(envelope);
  });

  it('does not deliver unknown events to driver.device.changed subscribers', async () => {
    const realtime = await loadRealtime();
    const handler = vi.fn();
    realtime.connectRealtime();
    realtime.subscribeRealtime('driver.device.changed', handler);

    fakeSocket.emitEvent('records.changed', {
      event: 'records.changed',
      eventId: 'evt-records-1',
      occurredAt: '2026-12-22T12:00:00.000Z',
      version: 1,
      payload: { reason: 'created', recordId: 'record-1' },
    });

    expect(handler).not.toHaveBeenCalled();
  });
});
