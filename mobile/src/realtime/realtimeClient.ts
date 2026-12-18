import type { Socket } from 'socket.io-client';
import { getSocket, disconnectSocket } from './socket';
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

function attachListeners(socket: Socket) {
  if (listenersAttached) return;

  socket.on('pet.created', (payload: RealtimeEnvelopeByName['pet.created']) => dispatch('pet.created', payload));
  socket.on('pet.return.ready', (payload: RealtimeEnvelopeByName['pet.return.ready']) => dispatch('pet.return.ready', payload));
  socket.on('records.changed', (payload: RealtimeEnvelopeByName['records.changed']) => dispatch('records.changed', payload));

  socket.on('connect', () => {
    const wasReconnect = hasConnectedOnce;
    hasConnectedOnce = true;
    setStatus('connected');
    if (wasReconnect) {
      onReconnect?.();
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

export function connectRealtime(options?: { onReconnect?: () => void }) {
  if (options?.onReconnect) onReconnect = options.onReconnect;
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

/** Test/cleanup helper: fully resets singleton socket and listeners. */
export function resetRealtimeClient() {
  disconnectRealtime();
  for (const set of Object.values(handlers)) set.clear();
  statusHandlers.clear();
  if (boundSocket) {
    boundSocket.removeAllListeners();
    boundSocket.io.removeAllListeners();
  }
  disconnectSocket();
  boundSocket = null;
  listenersAttached = false;
  hasConnectedOnce = false;
  onReconnect = null;
  setStatus('disconnected');
}
