import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { recordsQueryKey } from './recordsQuery';
import { useAppLifecycle } from './useAppLifecycle';
import {
  registerPushDevice,
  showLocalEventNotification,
} from '../notifications/notifications';

jest.mock('../notifications/notifications', () => ({
  ensureNotificationSetup: jest.fn(async () => true),
  registerPushDevice: jest.fn(async () => true),
  showLocalEventNotification: jest.fn(async () => undefined),
}));

jest.mock('../realtime/realtimeClient', () => {
  const handlers = new Map<string, Set<(envelope: unknown) => void>>();
  let reconnect: (() => void) | undefined;

  return {
    connectRealtime: jest.fn((options?: { onReconnect?: () => void }) => {
      reconnect = options?.onReconnect;
    }),
    disconnectRealtime: jest.fn(),
    subscribeRealtime: jest.fn((event: string, handler: (envelope: unknown) => void) => {
      const current = handlers.get(event) ?? new Set();
      current.add(handler);
      handlers.set(event, current);
      return () => {
        handlers.get(event)?.delete(handler);
      };
    }),
    __emit(event: string, envelope: unknown) {
      for (const handler of handlers.get(event) ?? []) handler(envelope);
    },
    __reconnect() {
      reconnect?.();
    },
  };
});

const realtime = jest.requireMock('../realtime/realtimeClient') as {
  connectRealtime: jest.Mock;
  disconnectRealtime: jest.Mock;
  subscribeRealtime: jest.Mock;
  __emit: (event: string, envelope: unknown) => void;
  __reconnect: () => void;
};
const showLocalMock = showLocalEventNotification as jest.MockedFunction<
  typeof showLocalEventNotification
>;
const registerPushMock = registerPushDevice as jest.MockedFunction<typeof registerPushDevice>;

let appStateListeners: Array<Parameters<typeof AppState.addEventListener>[1]> = [];
let addEventListenerSpy: jest.SpyInstance;

function activateApp() {
  for (const listener of appStateListeners) listener('active');
}

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
    },
  });
}

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

let eventIdCounter = 0;
function envelope(event: string) {
  eventIdCounter += 1;
  return {
    event,
    eventId: `lifecycle-${event}-${eventIdCounter}`,
    occurredAt: '2026-12-18T12:00:00.000Z',
    version: 1,
    payload:
      event === 'records.changed'
        ? { recordId: 'rec-1' }
        : {
            recordId: 'rec-1',
            tutor: 'Maria',
            pets: ['Rex'],
            pickupDate: '2026-12-18',
            pickupTime: '14:30',
            address: 'Rua A, 123',
          },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  appStateListeners = [];
  addEventListenerSpy = jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      appStateListeners.push(listener);
      return { remove: jest.fn() };
    });
});

afterEach(() => {
  addEventListenerSpy.mockRestore();
});

describe('useAppLifecycle realtime refresh', () => {
  it('subscribes to both pet events and records.changed', async () => {
    const { unmount } = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(createClient()),
    });

    expect(realtime.subscribeRealtime).toHaveBeenCalledWith('pet.created', expect.any(Function));
    expect(realtime.subscribeRealtime).toHaveBeenCalledWith('pet.return.ready', expect.any(Function));
    expect(realtime.subscribeRealtime).toHaveBeenCalledWith('records.changed', expect.any(Function));

    unmount();
  });

  it('invalidates records on records.changed without showing a notification', async () => {
    const client = createClient();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { unmount } = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      realtime.__emit('records.changed', envelope('records.changed'));
    });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: recordsQueryKey,
      refetchType: 'active',
    });
    expect(showLocalMock).not.toHaveBeenCalled();
    unmount();
    client.clear();
  });

  it('deduplicates repeated records.changed events by eventId', async () => {
    const client = createClient();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { unmount } = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(client),
    });
    const value = envelope('records.changed');

    await act(async () => {
      realtime.__emit('records.changed', value);
      realtime.__emit('records.changed', value);
    });

    expect(invalidate).toHaveBeenCalledTimes(1);

    unmount();
    client.clear();
  });

  it('keeps pet event invalidation', async () => {
    const client = createClient();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { unmount } = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(client),
    });
    const value = envelope('pet.created');

    await act(async () => {
      realtime.__emit('pet.created', value);
    });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: recordsQueryKey,
      refetchType: 'active',
    });

    unmount();
    client.clear();
  });

  it('resyncs records on reconnect', async () => {
    const client = createClient();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { unmount } = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(client),
    });

    // The hook connects realtime only while the app is active.
    await act(async () => {
      activateApp();
    });
    invalidate.mockClear();

    await act(async () => {
      realtime.__reconnect();
    });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: recordsQueryKey,
      refetchType: 'active',
    });

    unmount();
    client.clear();
  });

  it('registers push again after the lifecycle remounts with a new session', async () => {
    const first = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(createClient()),
    });
    await act(async () => {
      activateApp();
    });
    expect(registerPushMock).toHaveBeenCalled();
    first.unmount();
    registerPushMock.mockClear();
    realtime.connectRealtime.mockClear();

    const second = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(createClient()),
    });
    await act(async () => {
      activateApp();
    });

    expect(realtime.connectRealtime).toHaveBeenCalled();
    expect(registerPushMock).toHaveBeenCalled();
    second.unmount();
  });

  it('ignores unknown and malformed events', async () => {
    const client = createClient();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { unmount } = await renderHook(() => useAppLifecycle(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      realtime.__emit('unknown.event', envelope('unknown.event'));
      realtime.__emit('records.changed', { event: 'records.changed', eventId: 'bad' });
    });

    expect(invalidate).not.toHaveBeenCalled();
    unmount();
    client.clear();
  });
});
