import { io, type Socket } from 'socket.io-client';
import { getCachedDeviceToken } from '../auth/deviceToken';
import { API_BASE_URL } from '../config/env';
import { getRealtimeClientToken, getRealtimeUrl } from '../config/runtime';

function toSocketOrigin(url: string): string {
  return url.replace(/\/api\/?$/, '').replace(/\/$/, '');
}

let socket: Socket | null = null;

/**
 * Handshake auth for the driver socket.
 * `token` stays the existing realtime client token.
 * `deviceToken` is added only when a device is bound. Neither value is logged.
 * AUTH-05 owns server-side socket auth; this only prepares the client handshake.
 */
function handshakeAuth(): { client: 'driver'; token?: string; deviceToken?: string } {
  const clientToken = getRealtimeClientToken();
  const deviceToken = getCachedDeviceToken();
  return {
    client: 'driver',
    ...(clientToken ? { token: clientToken } : {}),
    ...(deviceToken ? { deviceToken } : {}),
  };
}

export function getSocket(): Socket {
  const auth = handshakeAuth();
  if (socket) {
    socket.auth = auth;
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
    auth,
  });
  return socket;
}

export function disconnectSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}

