import { io } from 'socket.io-client';

import { discardDeviceTokenCache, saveDeviceToken } from '../auth/deviceToken';
import { disconnectSocket, getSocket } from './socket';

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    auth: {},
    removeAllListeners: jest.fn(),
    disconnect: jest.fn(),
  })),
}));

const ioMock = io as jest.MockedFunction<typeof io>;
const originalClientToken = process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN;

afterEach(() => {
  disconnectSocket();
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
        auth: {
          client: 'driver',
          token: 'client-secret',
          deviceToken: 'device-secret',
        },
      }),
    );
  });

  it('omits the device token when the device is not bound', () => {
    process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN = 'client-only';
    discardDeviceTokenCache();

    getSocket();

    expect(ioMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        auth: {
          client: 'driver',
          token: 'client-only',
        },
      }),
    );
  });

  it('refreshes handshake auth on an existing socket without logging the token', async () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN = '';
    getSocket();
    await saveDeviceToken('later-device');

    const socket = getSocket();

    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(socket.auth).toEqual({
      client: 'driver',
      deviceToken: 'later-device',
    });
    const printed = [info, warn, log].flatMap((spy) => spy.mock.calls.flat().join(' '));
    expect(printed.some((line) => line.includes('later-device'))).toBe(false);
    info.mockRestore();
    warn.mockRestore();
    log.mockRestore();
  });
});
