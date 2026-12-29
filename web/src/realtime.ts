import { io, type Socket } from 'socket.io-client';
import { refreshAccessTokenOnce } from './authSession';

function normalizeApiBase(value: string): string {
  const trimmed = value.replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

function resolveRealtimeUrl(): string {
  const override = (import.meta.env.VITE_REALTIME_URL as string | undefined)?.trim();
  if (override) return override.replace(/\/$/, '');
  const apiUrl = normalizeApiBase((import.meta.env.VITE_API_URL as string | undefined) ?? '/api');
  // For absolute URLs, strip the /api suffix to get the socket origin.
  // For relative URLs (e.g. "/api"), use same-origin.
  if (/^https?:\/\//i.test(apiUrl)) return apiUrl.replace(/\/api\/?$/, '');
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export type RealtimeStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export type RealtimeEnvelope<TPayload = Record<string, unknown>> = {
  event: string;
  eventId: string;
  occurredAt: string;
  version: number;
  payload: TPayload;
};

type Handler = (envelope: RealtimeEnvelope) => void;
type StatusHandler = (status: RealtimeStatus) => void;
type VoidHandler = () => void;
type AuthAck = (auth: Record<string, string>) => void;

let socket: Socket | null = null;
const seen: string[] = [];
const handlers = new Map<string, Set<Handler>>();
const statusHandlers = new Set<StatusHandler>();
const connectHandlers = new Set<VoidHandler>();
let currentStatus: RealtimeStatus = 'disconnected';
let tokenGetter: (() => string | null) | null = null;
let connectionDesired = false;
let lastHandshakeUsedAccessJwt = false;
let unauthorizedRecoveryUsed = false;
let authRecovery: Promise<void> | null = null;
let hasConnectedOnce = false;

function setStatus(next: RealtimeStatus) {
  currentStatus = next;
  statusHandlers.forEach((h) => h(next));
}

export function getRealtimeStatus(): RealtimeStatus {
  return currentStatus;
}

export function isDuplicateEvent(eventId: string | undefined): boolean {
  if (!eventId) return false;
  if (seen.includes(eventId)) return true;
  seen.push(eventId);
  if (seen.length > 200) seen.shift();
  return false;
}

function dispatch(event: string, envelope: RealtimeEnvelope) {
  handlers.get(event)?.forEach((h) => h(envelope));
}

function notifyConnect() {
  connectHandlers.forEach((h) => h());
}

export function setRealtimeAuthTokenGetter(getter: (() => string | null) | null) {
  tokenGetter = getter;
}

function readAccessToken(): string | undefined {
  const token = tokenGetter?.()?.trim();
  return token ? token : undefined;
}

function buildAuth(): Record<string, string> {
  const envToken = (import.meta.env.VITE_REALTIME_CLIENT_TOKEN as string | undefined)?.trim();
  const accessToken = readAccessToken();
  const token = accessToken || envToken;
  lastHandshakeUsedAccessJwt = Boolean(accessToken);
  return { client: 'reception', ...(token ? { token } : {}) };
}

function applySocketAuth() {
  if (!socket) return;
  socket.auth = ((cb: AuthAck) => cb(buildAuth())) as Socket['auth'];
}

function isUnauthorizedCode(value: unknown): boolean {
  return value === 'UNAUTHORIZED';
}

function readUnauthorizedCode(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (isUnauthorizedCode(record.code)) return true;
  const payload = record.payload;
  if (typeof payload === 'object' && payload !== null && isUnauthorizedCode((payload as Record<string, unknown>).code)) {
    return true;
  }
  return false;
}

function isUnauthorizedRealtimeError(envelope: unknown): boolean {
  return readUnauthorizedCode(envelope);
}

function isUnauthorizedConnectError(err: unknown): boolean {
  if (readUnauthorizedCode(err)) return true;
  if (typeof err !== 'object' || err === null) return false;
  const error = err as { message?: unknown; data?: unknown; description?: unknown };
  if (readUnauthorizedCode(error.data) || readUnauthorizedCode(error.description)) return true;
  const message = typeof error.message === 'string' ? error.message : '';
  if (/unauthorized|não autorizado/i.test(message)) return true;
  // Handshake rejection after an access JWT was sent, without a transport-level clue.
  return lastHandshakeUsedAccessJwt && /jwt|expired|auth/i.test(message);
}

function haltAfterFailedAuth() {
  unauthorizedRecoveryUsed = true;
  if (socket) {
    socket.io.reconnection(false);
    if (socket.connected) socket.disconnect();
  }
  setStatus('disconnected');
}

async function recoverUnauthorized(): Promise<void> {
  if (authRecovery) return authRecovery;
  if (unauthorizedRecoveryUsed) {
    haltAfterFailedAuth();
    return;
  }

  unauthorizedRecoveryUsed = true;
  authRecovery = (async () => {
    if (socket) socket.io.reconnection(false);

    const newToken = await refreshAccessTokenOnce();
    if (!connectionDesired) return;

    if (newToken) {
      applySocketAuth();
      if (socket) {
        socket.io.reconnection(true);
        setStatus('reconnecting');
        // Server emits realtime.error before disconnect; reconnect once with the new JWT.
        if (socket.connected) socket.disconnect();
        socket.connect();
      }
      return;
    }

    haltAfterFailedAuth();
  })().finally(() => {
    authRecovery = null;
  });

  return authRecovery;
}

function ensureSocket(): Socket {
  if (socket) return socket;

  socket = io(resolveRealtimeUrl(), {
    transports: ['websocket', 'polling'],
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    auth: (cb) => cb(buildAuth()),
  });

  socket.on('pet.created', (p: RealtimeEnvelope) => dispatch('pet.created', p));
  socket.on('pet.return.ready', (p: RealtimeEnvelope) => dispatch('pet.return.ready', p));
  // Additive event emitted by newer backends on record mutations; safe when absent.
  socket.on('records.changed', (p: RealtimeEnvelope) => dispatch('records.changed', p));
  // AUTH-09: reception Motoristas refetches invites/devices after claim or revoke.
  socket.on('driver.device.changed', (p: RealtimeEnvelope) => dispatch('driver.device.changed', p));
  socket.on('driver.location.updated', (p: RealtimeEnvelope) => dispatch('driver.location.updated', p));

  socket.on('realtime.connected', () => {
    unauthorizedRecoveryUsed = false;
  });

  socket.on('realtime.error', (envelope: RealtimeEnvelope) => {
    if (!isUnauthorizedRealtimeError(envelope)) return;
    void recoverUnauthorized();
  });

  socket.on('connect', () => {
    const wasReconnect = hasConnectedOnce;
    hasConnectedOnce = true;
    setStatus('connected');
    if (import.meta.env.DEV) console.info('[realtime] connected');
    // First connect races the mount GET /api/records; resync only after a drop.
    if (wasReconnect) notifyConnect();
  });
  socket.on('disconnect', (reason) => {
    // "io client disconnect" means we disconnected intentionally.
    setStatus(reason === 'io client disconnect' ? 'disconnected' : 'reconnecting');
    if (import.meta.env.DEV) console.info('[realtime] disconnected', reason);
  });
  socket.io.on('reconnect_attempt', () => {
    // Refresh auth before reconnect attempts so a rotated token is used.
    applySocketAuth();
    setStatus('reconnecting');
    if (import.meta.env.DEV) console.info('[realtime] reconnecting');
  });
  socket.io.on('reconnect_error', (err) => {
    setStatus('reconnecting');
    if (import.meta.env.DEV) console.warn('[realtime] reconnect_error', (err as Error)?.message ?? err);
  });
  socket.on('connect_error', (err) => {
    setStatus('error');
    console.warn('[realtime] connect_error', (err as Error)?.message ?? err);
    if (isUnauthorizedConnectError(err)) {
      void recoverUnauthorized();
    }
  });

  return socket;
}

export function connectRealtime() {
  connectionDesired = true;
  const current = ensureSocket();
  applySocketAuth();
  current.io.reconnection(true);

  if (!current.connected) {
    // Only signal "connecting" on the first attempt; reconnect attempts use "reconnecting".
    if (currentStatus === 'disconnected' || currentStatus === 'error') setStatus('connecting');
    current.connect();
  }
  return current;
}

export function disconnectRealtime() {
  connectionDesired = false;
  unauthorizedRecoveryUsed = false;
  hasConnectedOnce = false;
  if (socket) {
    applySocketAuth();
    socket.io.reconnection(false);
    socket.disconnect();
    socket.io.reconnection(true);
  }
  setStatus('disconnected');
}

/**
 * After login or token rotation, send the latest JWT on the next handshake.
 * Reconnects only when a reception socket is currently supposed to stay up.
 */
export function syncRealtimeAuth() {
  unauthorizedRecoveryUsed = false;
  if (!socket) return;
  applySocketAuth();
  if (!connectionDesired) return;

  socket.io.reconnection(true);
  if (socket.connected) {
    socket.disconnect();
  }
  connectRealtime();
}

export function subscribeRealtime(
  event: 'pet.created' | 'pet.return.ready' | 'records.changed' | 'driver.device.changed' | 'driver.location.updated',
  handler: Handler,
) {
  const set = handlers.get(event) ?? new Set<Handler>();
  set.add(handler);
  handlers.set(event, set);
  return () => {
    handlers.get(event)?.delete(handler);
  };
}

export function subscribeRealtimeStatus(handler: StatusHandler) {
  statusHandlers.add(handler);
  // Emit current status immediately so UI can sync.
  handler(currentStatus);
  return () => {
    statusHandlers.delete(handler);
  };
}

export function subscribeRealtimeConnect(handler: VoidHandler) {
  connectHandlers.add(handler);
  return () => {
    connectHandlers.delete(handler);
  };
}

/** Test-only: drop the singleton socket so Vitest cases start disconnected. */
export function resetRealtimeForTests() {
  disconnectRealtime();
  if (socket) {
    socket.removeAllListeners();
    socket.io.removeAllListeners();
    socket = null;
  }
  seen.length = 0;
  handlers.clear();
  statusHandlers.clear();
  connectHandlers.clear();
  tokenGetter = null;
  lastHandshakeUsedAccessJwt = false;
  unauthorizedRecoveryUsed = false;
  authRecovery = null;
  hasConnectedOnce = false;
  currentStatus = 'disconnected';
}
