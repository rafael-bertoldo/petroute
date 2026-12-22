import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/errors';
import { hashOpaqueToken } from '../src/auth/driver-token';
import { signAccessToken } from '../src/auth/jwt';
import { PrismaService } from '../src/prisma/prisma.service';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';
import { RealtimeService } from '../src/realtime/realtime.service';

const DRIVER_TOKEN = 'token-driver-a';
const INVALID_DEVICE_TOKEN = 'not-a-real-device-token';

function makeSocket(auth: Record<string, string>) {
  return {
    id: 'sock-1',
    handshake: { auth, query: {} },
    data: {} as Record<string, unknown>,
    join: jest.fn(),
    emit: jest.fn(),
    disconnect: jest.fn(),
  };
}

describe('AUTH-09 realtime handshake identification', () => {
  const originalEnv = {
    AUTH_ENFORCE: process.env.AUTH_ENFORCE,
    REALTIME_CLIENT_TOKEN: process.env.REALTIME_CLIENT_TOKEN,
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  function makeGateway(device: Record<string, unknown> | null) {
    const realtime = new RealtimeService();
    const prisma = {
      driverDevice: {
        findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string } }) => {
          if (!device) return null;
          return device.tokenHash === where.tokenHash ? device : null;
        }),
      },
    };
    const gateway = new RealtimeGateway(realtime, { getUserFromAccessToken: jest.fn() } as any, prisma as any);
    return { gateway, prisma, realtime };
  }

  it('stores driver_devices.id on a successful AUTH_ENFORCE handshake', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const { gateway } = makeGateway({
      id: 'dev-a',
      shopId: 'shop-a',
      platform: 'android',
      deviceId: 'device-a',
      revokedAt: null,
      tokenHash: hashOpaqueToken(DRIVER_TOKEN),
    });
    const socket = makeSocket({ client: 'driver', deviceToken: DRIVER_TOKEN });

    await gateway.handleConnection(socket as any);

    expect(socket.data.shopId).toBe('shop-a');
    expect(socket.data.client).toBe('driver');
    expect(socket.data.driverDeviceId).toBe('dev-a');
    expect(socket.emit).toHaveBeenCalledWith('realtime.connected', expect.objectContaining({
      event: 'realtime.connected',
      payload: expect.objectContaining({ rooms: ['shop:shop-a:driver'] }),
    }));
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('accepts a flag-off driver handshake without a deviceToken and leaves the socket unidentified', async () => {
    process.env.AUTH_ENFORCE = 'false';
    delete process.env.REALTIME_CLIENT_TOKEN;
    const { gateway, prisma } = makeGateway(null);
    const socket = makeSocket({ client: 'driver' });

    await gateway.handleConnection(socket as any);

    expect(socket.emit).toHaveBeenCalledWith('realtime.connected', expect.objectContaining({
      payload: expect.objectContaining({ rooms: ['role:driver'] }),
    }));
    expect(socket.data.driverDeviceId).toBeUndefined();
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(prisma.driverDevice.findUnique).not.toHaveBeenCalled();
  });

  it('accepts a flag-off driver handshake with an invalid deviceToken', async () => {
    process.env.AUTH_ENFORCE = 'false';
    delete process.env.REALTIME_CLIENT_TOKEN;
    const { gateway, prisma } = makeGateway(null);
    const socket = makeSocket({ client: 'driver', deviceToken: INVALID_DEVICE_TOKEN });

    await gateway.handleConnection(socket as any);

    expect(prisma.driverDevice.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { tokenHash: hashOpaqueToken(INVALID_DEVICE_TOKEN) },
    }));
    expect(socket.emit).toHaveBeenCalledWith('realtime.connected', expect.objectContaining({
      payload: expect.objectContaining({ rooms: ['role:driver'] }),
    }));
    expect(socket.data.driverDeviceId).toBeUndefined();
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('stores the device id when a flag-off deviceToken matches a non-revoked device', async () => {
    process.env.AUTH_ENFORCE = 'false';
    delete process.env.REALTIME_CLIENT_TOKEN;
    const { gateway } = makeGateway({
      id: 'dev-a',
      shopId: 'shop-a',
      platform: 'android',
      deviceId: 'device-a',
      revokedAt: null,
      tokenHash: hashOpaqueToken(DRIVER_TOKEN),
    });
    const socket = makeSocket({ client: 'driver', deviceToken: DRIVER_TOKEN });

    await gateway.handleConnection(socket as any);

    expect(socket.data.driverDeviceId).toBe('dev-a');
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('does not store a revoked device id on a flag-off handshake', async () => {
    process.env.AUTH_ENFORCE = 'false';
    delete process.env.REALTIME_CLIENT_TOKEN;
    const { gateway } = makeGateway({
      id: 'dev-revoked',
      shopId: 'shop-a',
      platform: 'android',
      deviceId: 'device-revoked',
      revokedAt: new Date(),
      tokenHash: hashOpaqueToken(DRIVER_TOKEN),
    });
    const socket = makeSocket({ client: 'driver', deviceToken: DRIVER_TOKEN });

    await gateway.handleConnection(socket as any);

    expect(socket.data.driverDeviceId).toBeUndefined();
    expect(socket.emit).toHaveBeenCalledWith('realtime.connected', expect.any(Object));
    expect(socket.disconnect).not.toHaveBeenCalled();
  });
});

const SECRET = 'auth-09-test-secret';

type Envelope = { event: string; payload: Record<string, unknown> };

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeoutMs);
    const onEvent = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, onEvent);
  });
}

function connectSocket(port: number, auth: Record<string, string>): Socket {
  return io(`http://127.0.0.1:${port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    auth,
  });
}

async function connectAndReady(port: number, auth: Record<string, string>): Promise<{ socket: Socket; connected: Envelope }> {
  const socket = connectSocket(port, auth);
  const connected = await waitForEvent<Envelope>(socket, 'realtime.connected');
  return { socket, connected };
}

describe('AUTH-09 claim/revoke realtime integration', () => {
  const originalEnv = {
    AUTH_ENFORCE: process.env.AUTH_ENFORCE,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    REALTIME_CLIENT_TOKEN: process.env.REALTIME_CLIENT_TOKEN,
  };

  afterAll(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  describe('AUTH_ENFORCE=true', () => {
    let app: INestApplication;
    let port = 0;
    const devices: Array<Record<string, any>> = [];
    const users = [{ id: 'user-a', email: 'a@shop.test', role: 'reception' as const, shopId: 'shop-a' }];

    beforeAll(async () => {
      process.env.AUTH_ENFORCE = 'true';
      process.env.JWT_ACCESS_SECRET = SECRET;
      delete process.env.REALTIME_CLIENT_TOKEN;
      devices.push({
        id: 'dev-a',
        shopId: 'shop-a',
        label: 'Celular',
        platform: 'android',
        deviceId: 'device-a',
        lastSeenAt: null,
        revokedAt: null,
        createdAt: new Date('2026-12-21T11:00:00.000Z'),
        tokenHash: hashOpaqueToken(DRIVER_TOKEN),
      });

      const prisma: any = {
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => users.find((user) => user.id === where.id) ?? null),
        },
        driverDevice: {
          findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string } }) => devices.find((device) => device.tokenHash === where.tokenHash) ?? null),
          findFirst: jest.fn(async ({ where }: { where: { id?: string; shopId?: string } }) => {
            return devices.find((device) => device.id === where.id && device.shopId === where.shopId) ?? null;
          }),
          update: jest.fn(async ({ where, data }: { where: { id: string }; data: { revokedAt: Date } }) => {
            const device = devices.find((row) => row.id === where.id);
            if (!device) throw new Error('missing device');
            device.revokedAt = data.revokedAt;
            return device;
          }),
        },
        pushDevice: { deleteMany: jest.fn(async () => ({ count: 0 })) },
        $transaction: jest.fn(async (fn: any) => fn(prisma)),
        shop: { findFirst: jest.fn(async () => ({ id: 'shop-a' })) },
        invite: { findMany: jest.fn(async () => []) },
      };

      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .compile();
      app = moduleRef.createNestApplication();
      app.useGlobalFilters(new ApiExceptionFilter());
      await app.listen(0, '127.0.0.1');
      const address = app.getHttpServer().address();
      port = typeof address === 'object' && address ? address.port : 0;
    }, 20000);

    afterAll(async () => {
      await app?.close();
    });

    it('emits driver.device.changed and disconnects the identified driver socket on first revoke', async () => {
      const jwt = signAccessToken({ sub: 'user-a', shopId: 'shop-a', role: 'reception', email: 'a@shop.test' }, SECRET, 900);
      const reception = await connectAndReady(port, { client: 'reception', token: jwt });
      const driver = await connectAndReady(port, { client: 'driver', deviceToken: DRIVER_TOKEN });
      const changed = waitForEvent<Envelope>(reception.socket, 'driver.device.changed');
      const driverError = waitForEvent<Envelope>(driver.socket, 'realtime.error');

      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/driver-devices/dev-a/revoke`, {
          method: 'POST',
          headers: { authorization: `Bearer ${jwt}` },
        });
        expect(response.status).toBe(200);

        const event = await changed;
        expect(event.payload).toEqual({ reason: 'revoked', deviceId: 'dev-a' });
        expect(JSON.stringify(event)).not.toContain(DRIVER_TOKEN);

        const error = await driverError;
        expect(error.payload).toEqual({ code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' });
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(driver.socket.connected).toBe(false);

        const secondEvents: Envelope[] = [];
        reception.socket.on('driver.device.changed', (payload: Envelope) => secondEvents.push(payload));
        const again = await fetch(`http://127.0.0.1:${port}/api/driver-devices/dev-a/revoke`, {
          method: 'POST',
          headers: { authorization: `Bearer ${jwt}` },
        });
        expect(again.status).toBe(200);
        await new Promise((resolve) => setTimeout(resolve, 80));
        expect(secondEvents).toEqual([]);
      } finally {
        reception.socket.close();
        driver.socket.close();
      }
    });
  });

  describe('AUTH_ENFORCE=false', () => {
    let app: INestApplication;
    let port = 0;
    const devices: Array<Record<string, any>> = [];
    const users = [{ id: 'user-a', email: 'a@shop.test', role: 'reception' as const, shopId: 'shop-a' }];

    beforeAll(async () => {
      process.env.AUTH_ENFORCE = 'false';
      process.env.JWT_ACCESS_SECRET = SECRET;
      delete process.env.REALTIME_CLIENT_TOKEN;
      devices.push({
        id: 'dev-a',
        shopId: 'shop-a',
        label: 'Celular',
        platform: 'android',
        deviceId: 'device-a',
        lastSeenAt: null,
        revokedAt: null,
        createdAt: new Date('2026-12-21T11:00:00.000Z'),
        tokenHash: hashOpaqueToken(DRIVER_TOKEN),
      });

      const prisma: any = {
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => users.find((user) => user.id === where.id) ?? null),
        },
        driverDevice: {
          findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string } }) => devices.find((device) => device.tokenHash === where.tokenHash) ?? null),
          findFirst: jest.fn(async ({ where }: { where: { id?: string; shopId?: string } }) => {
            return devices.find((device) => device.id === where.id && device.shopId === where.shopId) ?? null;
          }),
          update: jest.fn(async ({ where, data }: { where: { id: string }; data: { revokedAt: Date } }) => {
            const device = devices.find((row) => row.id === where.id);
            if (!device) throw new Error('missing device');
            device.revokedAt = data.revokedAt;
            return device;
          }),
        },
        pushDevice: { deleteMany: jest.fn(async () => ({ count: 0 })) },
        $transaction: jest.fn(async (fn: any) => fn(prisma)),
        shop: { findFirst: jest.fn(async () => ({ id: 'shop-a' })) },
        invite: { findMany: jest.fn(async () => []) },
      };

      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .compile();
      app = moduleRef.createNestApplication();
      app.useGlobalFilters(new ApiExceptionFilter());
      await app.listen(0, '127.0.0.1');
      const address = app.getHttpServer().address();
      port = typeof address === 'object' && address ? address.port : 0;
    }, 20000);

    afterAll(async () => {
      await app?.close();
    });

    it('keeps unidentified and invalid-token flag-off handshakes connected after revoke, and disconnects an identified socket', async () => {
      const jwt = signAccessToken({ sub: 'user-a', shopId: 'shop-a', role: 'reception', email: 'a@shop.test' }, SECRET, 900);
      const reception = await connectAndReady(port, { client: 'reception', token: jwt });
      const identified = await connectAndReady(port, { client: 'driver', deviceToken: DRIVER_TOKEN });
      const unidentified = await connectAndReady(port, { client: 'driver' });
      const invalid = await connectAndReady(port, { client: 'driver', deviceToken: INVALID_DEVICE_TOKEN });
      const changed = waitForEvent<Envelope>(reception.socket, 'driver.device.changed');
      const identifiedError = waitForEvent<Envelope>(identified.socket, 'realtime.error');

      try {
        expect(unidentified.connected.payload.rooms).toEqual(['role:driver']);
        expect(invalid.connected.payload.rooms).toEqual(['role:driver']);

        const response = await fetch(`http://127.0.0.1:${port}/api/driver-devices/dev-a/revoke`, {
          method: 'POST',
          headers: { authorization: `Bearer ${jwt}` },
        });
        expect(response.status).toBe(200);

        const event = await changed;
        expect(event.payload).toEqual({ reason: 'revoked', deviceId: 'dev-a' });

        const error = await identifiedError;
        expect(error.payload).toEqual({ code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' });
        await new Promise((resolve) => setTimeout(resolve, 80));
        expect(identified.socket.connected).toBe(false);
        expect(unidentified.socket.connected).toBe(true);
        expect(invalid.socket.connected).toBe(true);
      } finally {
        reception.socket.close();
        identified.socket.close();
        unidentified.socket.close();
        invalid.socket.close();
      }
    });
  });
});

