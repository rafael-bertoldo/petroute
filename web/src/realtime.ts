import { io, type Socket } from 'socket.io-client';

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

let socket: Socket | null = null;
const seen: string[] = [];
const handlers = new Map<string, Set<Handler>>();
const statusHandlers = new Set<StatusHandler>();
const connectHandlers = new Set<VoidHandler>();
let currentStatus: RealtimeStatus = 'disconnected';
let tokenGetter: (() => string | null) | null = null;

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

function buildAuth(): Record<string, string> {
  const envToken = (import.meta.env.VITE_REALTIME_CLIENT_TOKEN as string | undefined)?.trim();
  const accessToken = tokenGetter?.()?.trim();
  const token = accessToken || envToken;
  return { client: 'reception', ...(token ? { token } : {}) };
}

export function connectRealtime() {
  if (!socket) {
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

    socket.on('connect', () => {
      setStatus('connected');
      if (import.meta.env.DEV) console.info('[realtime] connected');
      notifyConnect();
    });
    socket.on('disconnect', (reason) => {
      // "io client disconnect" means we disconnected intentionally.
      setStatus(reason === 'io client disconnect' ? 'disconnected' : 'reconnecting');
      if (import.meta.env.DEV) console.info('[realtime] disconnected', reason);
    });
    socket.io.on('reconnect_attempt', () => {
      // Refresh auth before reconnect attempts so a rotated token is used.
      if (socket) socket.auth = (cb: (auth: Record<string, string>) => void) => cb(buildAuth());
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
    });
  }

  if (!socket.connected) {
    // Refresh auth for manual connects too (e.g. after login).
    socket.auth = (cb: (auth: Record<string, string>) => void) => cb(buildAuth());
    // Only signal "connecting" on the first attempt; reconnect attempts use "reconnecting".
    if (currentStatus === 'disconnected' || currentStatus === 'error') setStatus('connecting');
    socket.connect();
  }
  return socket;
}

export function disconnectRealtime() {
  if (socket) {
    // Keep the socket instance so we can reconnect cleanly; just close the connection.
    socket.disconnect();
  }
  setStatus('disconnected');
}

export function subscribeRealtime(
  event: 'pet.created' | 'pet.return.ready' | 'records.changed',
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
