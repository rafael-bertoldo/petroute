import type { Socket } from 'socket.io-client';
import { io } from 'socket.io-client';

import type { RecordsChangedRealtimeEnvelope } from './events';
import {
  connectRealtime,
  getRealtimeStatus,
  resetRealtimeClient,
  subscribeRealtime,
} from './realtimeClient';

jest.mock('socket.io-client', () => ({ io: jest.fn() }));

type Listener = (...args: unknown[]) => void;

function createFakeSocket() {
  const listeners = new Map<string, Listener[]>();
  const ioListeners = new Map<string, Listener[]>();

  const add = (target: Map<string, Listener[]>, event: string, listener: Listener) => {
    const current = target.get(event) ?? [];
    current.push(listener);
    target.set(event, current);
  };
  const emit = (target: Map<string, Listener[]>, event: string, args: unknown[]) => {
    for (const listener of target.get(event) ?? []) listener(...args);
  };

  const socket = {
    connected: false,
    on: jest.fn((event: string, listener: Listener) => add(listeners, event, listener)),
    connect: jest.fn(() => {
      socket.connected = true;
      emit(listeners, 'connect', []);
    }),
    disconnect: jest.fn(() => {
      socket.connected = false;
    }),
    removeAllListeners: jest.fn(() => listeners.clear()),
    io: {
      on: jest.fn((event: string, listener: Listener) => add(ioListeners, event, listener)),
      removeAllListeners: jest.fn(() => ioListeners.clear()),
    },
    emitEvent(event: string, ...args: unknown[]) {
      emit(listeners, event, args);
    },
  };

  return socket;
}

const ioMock = io as jest.MockedFunction<typeof io>;
let socket: ReturnType<typeof createFakeSocket>;
let infoSpy: jest.SpyInstance;

beforeEach(() => {
  infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  socket = createFakeSocket();
  ioMock.mockReturnValue(socket as unknown as Socket);
});

afterEach(() => {
  resetRealtimeClient();
  ioMock.mockReset();
  infoSpy.mockRestore();
});

const recordsChanged: RecordsChangedRealtimeEnvelope = {
  event: 'records.changed',
  eventId: 'evt-records-changed',
  occurredAt: '2026-12-18T12:00:00.000Z',
  version: 1,
  payload: { recordId: 'rec-1' },
};

describe('realtimeClient', () => {
  it('attaches listeners for both pet events and records.changed', () => {
    connectRealtime();

    expect(socket.on).toHaveBeenCalledWith('pet.created', expect.any(Function));
    expect(socket.on).toHaveBeenCalledWith('pet.return.ready', expect.any(Function));
    expect(socket.on).toHaveBeenCalledWith('records.changed', expect.any(Function));
    expect(getRealtimeStatus()).toBe('connected');
  });

  it('dispatches records.changed to subscribers and removes them on cleanup', () => {
    const handler = jest.fn();
    const unsubscribe = subscribeRealtime('records.changed', handler);
    connectRealtime();

    socket.emitEvent('records.changed', recordsChanged);
    expect(handler).toHaveBeenCalledWith(recordsChanged);

    unsubscribe();
    socket.emitEvent('records.changed', recordsChanged);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('ignores unknown events and tolerates a missing payload', () => {
    const handler = jest.fn();
    subscribeRealtime('records.changed', handler);
    connectRealtime();

    expect(() => socket.emitEvent('unknown.event', recordsChanged)).not.toThrow();
    expect(() => socket.emitEvent('records.changed', undefined)).not.toThrow();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(undefined);
  });

  it('calls onReconnect after the first successful connection is re-established', () => {
    const onReconnect = jest.fn();
    connectRealtime({ onReconnect });
    expect(onReconnect).not.toHaveBeenCalled();

    socket.connected = false;
    connectRealtime();

    expect(onReconnect).toHaveBeenCalledTimes(1);
  });
});
