import { io, type Socket } from 'socket.io-client';
import { getCachedDeviceToken } from '../auth/deviceToken';
import { API_BASE_URL } from '../config/env';
import { getRealtimeClientToken, getRealtimeUrl } from '../config/runtime';

function toSocketOrigin(url: string): string {
  return url.replace(/\/api\/?$/, '').replace(/\/$/, '');
}

export type DriverHandshakeAuth = {
  client: 'driver';
  token?: string;
  deviceToken?: string;
};

let socket: Socket | null = null;
/** After a revoked/unauthorized device, skip reconnect until a new token exists. */
let reconnectHalted = false;

/**
 * Handshake auth for the driver socket.
 * `token` stays the existing realtime client token.
 * `deviceToken` is added only when a device is bound. Neither value is logged.
 */
export function handshakeAuth(): DriverHandshakeAuth {
  const clientToken = getRealtimeClientToken();
  const deviceToken = getCachedDeviceToken();
  return {
    client: 'driver',
    ...(clientToken ? { token: clientToken } : {}),
    ...(deviceToken ? { deviceToken } : {}),
  };
}

function provideHandshakeAuth(cb: (data: DriverHandshakeAuth) => void): void {
  cb(handshakeAuth());
}

export function isReconnectHalted(): boolean {
  return reconnectHalted;
}

/** Resume connect attempts after a new device token is bound. */
export function resumeReconnectIfBound(): boolean {
  if (!reconnectHalted) return true;
  if (!getCachedDeviceToken()) return false;
  reconnectHalted = false;
  return true;
}

export function haltReconnect(): void {
  reconnectHalted = true;
  if (socket) {
    socket.io.reconnection(false);
  }
  disconnectSocket();
}

/** Test helper: clear the unauthorized halt without touching SecureStore. */
export function resetReconnectHalt(): void {
  reconnectHalted = false;
}

export function getSocket(): Socket {
  if (socket) {
    socket.auth = provideHandshakeAuth;
    return socket;
  }
  const base = (getRealtimeUrl() || toSocketOrigin(API_BASE_URL)).trim();
  socket = io(base, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    randomizationFactor: 0.5,
    timeout: 10000,
    // Function form is invoked by Socket.IO on every connect and reconnect.
    auth: provideHandshakeAuth,
  });
  return socket;
}

export function disconnectSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.io.removeAllListeners();
  socket.disconnect();
  socket = null;
}
