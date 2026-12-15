import { io, type Socket } from 'socket.io-client';
import { API_BASE_URL } from '../config/env';
import { getRealtimeClientToken, getRealtimeUrl } from '../config/runtime';

function toSocketOrigin(url: string): string {
  return url.replace(/\/api\/?$/, '').replace(/\/$/, '');
}

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (socket) return socket;
  const base = (getRealtimeUrl() || toSocketOrigin(API_BASE_URL)).trim();
  const token = getRealtimeClientToken();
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
    auth: {
      client: 'driver',
      ...(token ? { token } : {}),
    },
  });
  return socket;
}

export function disconnectSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}

