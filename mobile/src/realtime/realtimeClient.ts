import type { Socket } from 'socket.io-client';
import { reportUnauthorized } from '../auth/unauthorized';
import {
  disconnectSocket,
  getSocket,
  isReconnectHalted,
  resetReconnectHalt,
  resumeReconnectIfBound,
} from './socket';
import type {
  RealtimeEnvelopeByName,
  RealtimeEventName,
} from './events';

type StatusHandler = (status: RealtimeStatus) => void;
type HandlerSets = {
  [K in RealtimeEventName]: Set<(envelope: RealtimeEnvelopeByName[K]) => void>;
};

export type RealtimeStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

const handlers: HandlerSets = {
  'pet.created': new Set(),
  'pet.return.ready': new Set(),
  'records.changed': new Set(),
};
const statusHandlers = new Set<StatusHandler>();
const reconnectHandlers = new Set<() => void>();
let boundSocket: Socket | null = null;
let listenersAttached = false;
let status: RealtimeStatus = 'disconnected';
let onReconnect: (() => void) | null = null;
let hasConnectedOnce = false;

function dispatch<K extends RealtimeEventName>(event: K, envelope: RealtimeEnvelopeByName[K]) {
  for (const handler of handlers[event]) handler(envelope);
}

function setStatus(next: RealtimeStatus) {
  if (status === next) return;
  status = next;
  console.info(`[realtime] status=${next}`);
  for (const handler of statusHandlers) handler(next);
}

export function getRealtimeStatus() {
  return status;
}

function ensureSocket(): Socket {
  const socket = getSocket();
  if (boundSocket !== socket) {
    boundSocket = socket;
    listenersAttached = false;
  }
  return socket;
}

function isUnauthorizedRealtimeError(envelope: unknown): boolean {
  if (!envelope || typeof envelope !== 'object') return false;
  const value = envelope as { event?: unknown; payload?: unknown; code?: unknown };
  if (value.code === 'UNAUTHORIZED') return true;
  if (value.event !== 'realtime.error') return false;
  const payload = value.payload;
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      (payload as { code?: unknown }).code === 'UNAUTHORIZED',
  );
}

function attachListeners(socket: Socket) {
  if (listenersAttached) return;

  socket.on('pet.created', (payload: RealtimeEnvelopeByName['pet.created']) => dispatch('pet.created', payload));
  socket.on('pet.return.ready', (payload: RealtimeEnvelopeByName['pet.return.ready']) => dispatch('pet.return.ready', payload));
  socket.on('records.changed', (payload: RealtimeEnvelopeByName['records.changed']) => dispatch('records.changed', payload));
  socket.on('realtime.error', (envelope: unknown) => {
    if (!isUnauthorizedRealtimeError(envelope)) return;
    onReconnect = null;
    hasConnectedOnce = false;
    setStatus('disconnected');
    void reportUnauthorized();
  });

  socket.on('connect', () => {
    const wasReconnect = hasConnectedOnce;
    hasConnectedOnce = true;
    setStatus('connected');
    if (wasReconnect) {
      onReconnect?.();
      for (const handler of reconnectHandlers) handler();
    }
  });
  socket.on('disconnect', (reason) => {
    // Explicit disconnect() from the app sets status before emitting this event.
    if (status === 'disconnected') return;
    setStatus(reason === 'io client disconnect' ? 'disconnected' : 'reconnecting');
  });
  socket.io.on('reconnect_attempt', () => setStatus('reconnecting'));
  socket.io.on('reconnect', () => {
    // 'connect' will also fire, but keep status coherent.
    setStatus('connected');
  });
  socket.io.on('reconnect_error', (err) => {
    console.warn('[realtime] reconnect_error', (err as Error)?.message ?? err);
    setStatus('reconnecting');
  });
  socket.io.on('reconnect_failed', () => {
    setStatus('error');
  });
  socket.on('connect_error', (err) => {
    console.warn('[realtime] connect_error', (err as Error)?.message ?? err);
    setStatus('error');
  });

  listenersAttached = true;
}

export function connectRealtime(options?: { onReconnect?: () => void }): Socket | null {
  if (options?.onReconnect) onReconnect = options.onReconnect;
  if (isReconnectHalted() && !resumeReconnectIfBound()) {
    setStatus('disconnected');
    return boundSocket;
  }
  const socket = ensureSocket();
  attachListeners(socket);
  if (!socket.connected) {
    setStatus(hasConnectedOnce ? 'reconnecting' : 'connecting');
    socket.connect();
  } else {
    setStatus('connected');
  }
  return socket;
}

export function disconnectRealtime() {
  const socket = boundSocket;
  onReconnect = null;
  hasConnectedOnce = false;
  setStatus('disconnected');
  if (socket) {
    // Stop both active connections and in-flight socket.io reconnection attempts
    // when the app goes to background/inactive.
    socket.disconnect();
  }
}

export function subscribeRealtime<K extends RealtimeEventName>(
  event: K,
  handler: (envelope: RealtimeEnvelopeByName[K]) => void,
) {
  handlers[event].add(handler);
  return () => {
    handlers[event].delete(handler);
  };
}

export function subscribeRealtimeStatus(handler: StatusHandler) {
  statusHandlers.add(handler);
  handler(status);
  return () => {
    statusHandlers.delete(handler);
  };
}

/** Session revalidation and other listeners that must not replace `onReconnect`. */
export function subscribeRealtimeReconnect(handler: () => void) {
  reconnectHandlers.add(handler);
  return () => {
    reconnectHandlers.delete(handler);
  };
}

export type DriverLocationUpdatePayload = {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  timestamp: string;
};

/** Best-effort location emit. Returns false when the socket is not connected. */
export function emitDriverLocation(payload: DriverLocationUpdatePayload): boolean {
  const socket = boundSocket ?? getSocket();
  if (!socket.connected) return false;
  socket.emit('driver.location.update', payload);
  return true;
}

/** Test/cleanup helper: fully resets singleton socket and listeners. */
export function resetRealtimeClient() {
  disconnectRealtime();
  for (const set of Object.values(handlers)) set.clear();
  statusHandlers.clear();
  reconnectHandlers.clear();
  if (boundSocket) {
    boundSocket.removeAllListeners();
    boundSocket.io.removeAllListeners();
  }
  disconnectSocket();
  resetReconnectHalt();
  boundSocket = null;
  listenersAttached = false;
  hasConnectedOnce = false;
  onReconnect = null;
  setStatus('disconnected');
}
