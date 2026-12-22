import { io } from 'socket.io-client';

import { discardDeviceTokenCache, saveDeviceToken } from '../auth/deviceToken';
import {
  disconnectSocket,
  getSocket,
  handshakeAuth,
  resetReconnectHalt,
  type DriverHandshakeAuth,
} from './socket';

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    auth: {},
    removeAllListeners: jest.fn(),
    disconnect: jest.fn(),
    io: {
      on: jest.fn(),
      reconnection: jest.fn(),
      removeAllListeners: jest.fn(),
    },
  })),
}));

const ioMock = io as jest.MockedFunction<typeof io>;
const originalClientToken = process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN;

function readProvidedAuth(): DriverHandshakeAuth {
  const options = ioMock.mock.calls[0]?.[1] as {
    auth?: (cb: (data: DriverHandshakeAuth) => void) => void;
  };
  let auth: DriverHandshakeAuth | undefined;
  options.auth?.((data) => {
    auth = data;
  });
  if (!auth) {
    throw new Error('handshake auth was not provided');
  }
  return auth;
}

afterEach(() => {
  disconnectSocket();
  resetReconnectHalt();
  ioMock.mockClear();
  if (originalClientToken === undefined) {
    delete process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN;
  } else {
    process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN = originalClientToken;
  }
});

describe('socket handshake', () => {
  it('keeps the realtime client token and adds the device token when both exist', async () => {
    process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN = 'client-secret';
    await saveDeviceToken('device-secret');

    getSocket();

    expect(ioMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        auth: expect.any(Function),
      }),
    );
    expect(readProvidedAuth()).toEqual({
      client: 'driver',
      token: 'client-secret',
      deviceToken: 'device-secret',
    });
  });

  it('omits the device token when the device is not bound', () => {
    process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN = 'client-only';
    discardDeviceTokenCache();

    getSocket();

    expect(readProvidedAuth()).toEqual({
      client: 'driver',
      token: 'client-only',
    });
  });

  it('refreshes handshake auth on reconnect from the current cached device token', async () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN = 'client-secret';
    getSocket();

    expect(readProvidedAuth()).toEqual({
      client: 'driver',
      token: 'client-secret',
    });

    await saveDeviceToken('later-device');
    getSocket();

    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(readProvidedAuth()).toEqual({
      client: 'driver',
      token: 'client-secret',
      deviceToken: 'later-device',
    });
    expect(handshakeAuth()).toEqual({
      client: 'driver',
      token: 'client-secret',
      deviceToken: 'later-device',
    });
    const printed = [info, warn, log].flatMap((spy) => spy.mock.calls.flat().join(' '));
    expect(printed.some((line) => line.includes('later-device'))).toBe(false);
    expect(printed.some((line) => line.includes('client-secret'))).toBe(false);
    info.mockRestore();
    warn.mockRestore();
    log.mockRestore();
  });
});
