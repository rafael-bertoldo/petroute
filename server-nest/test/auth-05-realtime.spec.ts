import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/errors';
import { hashOpaqueToken } from '../src/auth/driver-token';
import { signAccessToken } from '../src/auth/jwt';
import { PickupEstimatorService } from '../src/records/pickup-estimator.service';
import { PrismaService } from '../src/prisma/prisma.service';

const SECRET = 'auth-05-test-secret';
const DRIVER_A = 'token-driver-a';
const DRIVER_B = 'token-driver-b';
const DRIVER_REVOKED = 'token-driver-revoked';
const SHARED_TOKEN = 'shared-realtime-token';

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

async function expectRejected(port: number, auth: Record<string, string>, message: string) {
  const socket = connectSocket(port, auth);
  try {
    const error = await waitForEvent<Envelope>(socket, 'realtime.error');
    expect(error.payload).toEqual({ code: 'UNAUTHORIZED', message });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(socket.connected).toBe(false);
  } finally {
    socket.close();
  }
}

function collectEvents(socket: Socket, events: string[]) {
  const received: Envelope[] = [];
  for (const event of events) {
    socket.on(event, (payload: Envelope) => received.push(payload));
  }
  return received;
}

describe('AUTH-05 Socket.IO shop auth', () => {
  const originalEnv = {
    AUTH_ENFORCE: process.env.AUTH_ENFORCE,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    REALTIME_CLIENT_TOKEN: process.env.REALTIME_CLIENT_TOKEN,
    BUSINESS_TIME_ZONE: process.env.BUSINESS_TIME_ZONE,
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
    const records: Array<Record<string, any>> = [];
    const pushRows: Array<Record<string, any>> = [];
    const users = [
      { id: 'user-a', email: 'a@shop.test', role: 'reception' as const, shopId: 'shop-a' },
      { id: 'user-b', email: 'b@shop.test', role: 'admin' as const, shopId: 'shop-b' },
    ];
    const devices = [
      { id: 'dev-a', shopId: 'shop-a', platform: 'android' as const, deviceId: 'device-a', revokedAt: null, tokenHash: hashOpaqueToken(DRIVER_A) },
      { id: 'dev-b', shopId: 'shop-b', platform: 'ios' as const, deviceId: 'device-b', revokedAt: null, tokenHash: hashOpaqueToken(DRIVER_B) },
      { id: 'dev-revoked', shopId: 'shop-a', platform: 'android' as const, deviceId: 'device-revoked', revokedAt: new Date(), tokenHash: hashOpaqueToken(DRIVER_REVOKED) },
    ];

    beforeAll(async () => {
      process.env.AUTH_ENFORCE = 'true';
      process.env.JWT_ACCESS_SECRET = SECRET;
      process.env.REALTIME_CLIENT_TOKEN = SHARED_TOKEN;
      process.env.BUSINESS_TIME_ZONE = 'America/Sao_Paulo';
      records.push(
        { id: 'rec-a', shopId: 'shop-a', tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-22T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: new Date('2026-12-22T12:00:00.000Z'), pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico' },
        { id: 'rec-b', shopId: 'shop-b', tutor: 'Bia', address: 'Rua B', pets: ['Luna'], pickupDate: new Date('2026-12-22T00:00:00.000Z'), pickupTime: '10:00', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: new Date('2026-12-22T12:00:00.000Z'), pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico' },
      );
      pushRows.push(
        { shopId: 'shop-a', token: 'ExpoPushToken[shop-a]', deviceId: 'device-a', client: 'driver' },
        { shopId: 'shop-a', token: 'ExpoPushToken[shop-a-revoked]', deviceId: 'device-revoked', client: 'driver' },
        { shopId: 'shop-b', token: 'ExpoPushToken[shop-b]', deviceId: 'device-b', client: 'driver' },
      );

      const prisma = {
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => users.find((user) => user.id === where.id) ?? null),
        },
        driverDevice: {
          findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string } }) => devices.find((device) => device.tokenHash === where.tokenHash) ?? null),
          findMany: jest.fn(async ({ where }: { where: { shopId?: string; deviceId?: { in: string[] }; revokedAt?: null } }) => {
            return devices.filter((device) => {
              if (where.shopId && device.shopId !== where.shopId) return false;
              if (where.deviceId?.in && (!device.deviceId || !where.deviceId.in.includes(device.deviceId))) return false;
              if (where.revokedAt === null && device.revokedAt) return false;
              return true;
            }).map((device) => ({ deviceId: device.deviceId }));
          }),
        },
        shop: {
          findFirst: jest.fn(async () => ({ id: 'shop-default' })),
          findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
            id: where.id,
            address: 'Av. Dona Adda Mascarenhas de Moraes, 787, Porto Alegre - RS, 91220-140',
          })),
        },
        petRecord: {
          findMany: jest.fn(async ({ where }: { where: { shopId: string } }) => records.filter((record) => record.shopId === where.shopId)),
          findFirst: jest.fn(async ({ where }: { where: { id: string; shopId: string } }) => records.find((record) => record.id === where.id && record.shopId === where.shopId) ?? null),
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
            const row = { createdAt: new Date(), ...data };
            records.push(row);
            return row;
          }),
          updateMany: jest.fn(async () => ({ count: 1 })),
          deleteMany: jest.fn(async () => ({ count: 1 })),
        },
        appState: {
          findUnique: jest.fn(async () => null),
          upsert: jest.fn(async ({ create }: { create: { returningToStore: boolean } }) => create),
        },
        pushDevice: {
          findMany: jest.fn(async ({ where }: { where: { client?: string; shopId?: string } }) => {
            return pushRows.filter((row) => (!where.client || row.client === where.client) && (!where.shopId || row.shopId === where.shopId));
          }),
          upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => create),
          deleteMany: jest.fn(async () => ({ count: 0 })),
        },
        invite: {
          findMany: jest.fn(async () => []),
        },
      };

      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .overrideProvider(PickupEstimatorService)
        .useValue({
          estimate: jest.fn(async () => ({
            estimatedDistanceKm: null,
            estimatedDurationMin: null,
            estimatedRoundTripDistanceKm: null,
            estimatedRoundTripDurationMin: null,
            estimatedOriginAddress: 'Loja',
            estimatedProvider: 'unavailable',
          })),
        })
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

    function jwt(userId: string, shopId: string, role: 'admin' | 'reception', email: string) {
      return signAccessToken({ sub: userId, shopId, role, email }, SECRET, 900);
    }

    async function api(path: string, token: string, init: RequestInit = {}) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        ...init,
        headers: {
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          authorization: `Bearer ${token}`,
        },
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) as any : null };
    }

    it('rejects a missing credential', async () => {
      await expectRejected(port, { client: 'reception' }, 'Não autorizado para conectar no realtime.');
      await expectRejected(port, { client: 'driver' }, 'Não autorizado para conectar no realtime.');
    });

    it('rejects an invalid client', async () => {
      await expectRejected(port, { client: 'web', token: jwt('user-a', 'shop-a', 'reception', 'a@shop.test') }, 'Cliente realtime inválido.');
    });

    it('does not accept a device token as reception or a JWT as driver', async () => {
      await expectRejected(port, { client: 'reception', token: DRIVER_A }, 'Não autorizado para conectar no realtime.');
      await expectRejected(port, { client: 'driver', token: jwt('user-a', 'shop-a', 'reception', 'a@shop.test') }, 'Não autorizado para conectar no realtime.');
    });

    it('rejects a revoked device and the shared REALTIME_CLIENT_TOKEN alone', async () => {
      await expectRejected(port, { client: 'driver', deviceToken: DRIVER_REVOKED }, 'Não autorizado para conectar no realtime.');
      await expectRejected(port, { client: 'reception', token: SHARED_TOKEN }, 'Não autorizado para conectar no realtime.');
      await expectRejected(port, { client: 'driver', token: SHARED_TOKEN }, 'Não autorizado para conectar no realtime.');
    });

    it('joins the shop room for a reception JWT and a driver device token', async () => {
      const reception = await connectAndReady(port, { client: 'reception', token: jwt('user-a', 'shop-a', 'reception', 'a@shop.test') });
      const driver = await connectAndReady(port, { client: 'driver', deviceToken: DRIVER_A });
      try {
        expect(reception.connected.payload.rooms).toEqual(['shop:shop-a:reception']);
        expect(driver.connected.payload.rooms).toEqual(['shop:shop-a:driver']);
      } finally {
        reception.socket.close();
        driver.socket.close();
      }
    });

    it('does not deliver shop B pet.created or records.changed to shop A sockets', async () => {
      const receptionA = await connectAndReady(port, { client: 'reception', token: jwt('user-a', 'shop-a', 'reception', 'a@shop.test') });
      const driverA = await connectAndReady(port, { client: 'driver', token: DRIVER_A });
      const receptionB = await connectAndReady(port, { client: 'reception', token: jwt('user-b', 'shop-b', 'admin', 'b@shop.test') });
      const eventsA = collectEvents(receptionA.socket, ['pet.created', 'records.changed']);
      const driverEventsA = collectEvents(driverA.socket, ['pet.created', 'records.changed']);
      const eventsB = collectEvents(receptionB.socket, ['pet.created', 'records.changed']);

      try {
        const pendingCreated = waitForEvent(receptionB.socket, 'pet.created');
        const pendingChanged = waitForEvent(receptionB.socket, 'records.changed');
        const created = await api('/api/records', jwt('user-b', 'shop-b', 'admin', 'b@shop.test'), {
          method: 'POST',
          body: JSON.stringify({
            tutor: 'Bia',
            address: 'Rua B, 10',
            pets: ['Luna'],
            pickupDate: '2026-12-23',
            pickupTime: '09:00',
            paymentStatus: 'pendente',
            outstandingAmount: 10,
          }),
        });
        expect(created.status).toBe(201);

        await pendingCreated;
        await pendingChanged;
        await new Promise((resolve) => setTimeout(resolve, 80));

        expect(eventsB.some((event) => event.event === 'pet.created')).toBe(true);
        expect(eventsB.some((event) => event.event === 'records.changed')).toBe(true);
        expect(eventsA).toEqual([]);
        expect(driverEventsA).toEqual([]);
      } finally {
        receptionA.socket.close();
        driverA.socket.close();
        receptionB.socket.close();
      }
    });

    it('sends shop A push only to active shop A driver tokens', async () => {
      const originalFetch = global.fetch.bind(global);
      const expoBodies: string[] = [];
      const spy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes('exp.host')) {
          expoBodies.push(String(init?.body ?? ''));
          return { ok: true, text: async () => '' } as Response;
        }
        return originalFetch(input as RequestInfo, init);
      });

      try {
        const notified = await api('/api/records/rec-a/notify-return-ready', jwt('user-a', 'shop-a', 'reception', 'a@shop.test'), {
          method: 'POST',
        });
        expect(notified.status).toBe(200);
        await new Promise((resolve) => setTimeout(resolve, 80));
        const joined = expoBodies.join('\n');
        expect(joined).toContain('ExpoPushToken[shop-a]');
        expect(joined).not.toContain('ExpoPushToken[shop-b]');
        expect(joined).not.toContain('ExpoPushToken[shop-a-revoked]');
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('AUTH_ENFORCE=false', () => {
    let app: INestApplication;
    let port = 0;
    const users = [
      { id: 'user-a', email: 'a@shop.test', role: 'reception' as const, shopId: 'shop-a' },
      { id: 'user-admin', email: 'admin@shop.test', role: 'admin' as const, shopId: 'shop-a' },
    ];

    beforeAll(async () => {
      process.env.AUTH_ENFORCE = 'false';
      process.env.JWT_ACCESS_SECRET = SECRET;
      delete process.env.REALTIME_CLIENT_TOKEN;
      const prisma = {
        shop: {
          findFirst: jest.fn(async () => ({ id: 'shop-default' })),
          findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
            id: where.id,
            address: 'Av. Dona Adda Mascarenhas de Moraes, 787, Porto Alegre - RS, 91220-140',
          })),
        },
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => users.find((user) => user.id === where.id) ?? null),
        },
        driverDevice: { findUnique: jest.fn(async () => null), findMany: jest.fn(async () => []) },
        petRecord: { findMany: jest.fn(async () => []), findFirst: jest.fn(async () => null) },
        appState: { findUnique: jest.fn(async () => null) },
        pushDevice: { findMany: jest.fn(async () => []) },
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

    it('keeps the legacy handshake and global role rooms', async () => {
      const driver = await connectAndReady(port, { client: 'driver', deviceToken: 'ignored-device-token' });
      const reception = await connectAndReady(port, { client: 'reception' });
      try {
        expect(driver.connected.payload.rooms).toEqual(['role:driver']);
        expect(reception.connected.payload.rooms).toEqual(['role:reception']);
      } finally {
        driver.socket.close();
        reception.socket.close();
      }
    });

    it('still rejects an invalid client and a mismatched shared token when configured', async () => {
      await expectRejected(port, { client: 'other' }, 'Cliente realtime inválido.');
      process.env.REALTIME_CLIENT_TOKEN = SHARED_TOKEN;
      await expectRejected(port, { client: 'driver', token: 'wrong' }, 'Não autorizado para conectar no realtime.');
      const accepted = await connectAndReady(port, { client: 'driver', token: SHARED_TOKEN });
      try {
        expect(accepted.connected.payload.rooms).toEqual(['role:driver']);
      } finally {
        accepted.socket.close();
        delete process.env.REALTIME_CLIENT_TOKEN;
      }
    });

    it('accepts the shared token or a valid reception JWT when the shared token is set and keeps role rooms', async () => {
      process.env.REALTIME_CLIENT_TOKEN = SHARED_TOKEN;
      const receptionJwt = signAccessToken({ sub: 'user-a', shopId: 'shop-a', role: 'reception', email: 'a@shop.test' }, SECRET, 900);
      const adminJwt = signAccessToken({ sub: 'user-admin', shopId: 'shop-a', role: 'admin', email: 'admin@shop.test' }, SECRET, 900);
      const shared = await connectAndReady(port, { client: 'reception', token: SHARED_TOKEN });
      const reception = await connectAndReady(port, { client: 'reception', token: receptionJwt });
      const admin = await connectAndReady(port, { client: 'reception', token: adminJwt });
      try {
        expect(shared.connected.payload.rooms).toEqual(['role:reception']);
        expect(reception.connected.payload.rooms).toEqual(['role:reception']);
        expect(admin.connected.payload.rooms).toEqual(['role:reception']);
      } finally {
        shared.socket.close();
        reception.socket.close();
        admin.socket.close();
        delete process.env.REALTIME_CLIENT_TOKEN;
      }
    });

    it('still rejects a wrong token when the shared token is set', async () => {
      process.env.REALTIME_CLIENT_TOKEN = SHARED_TOKEN;
      try {
        await expectRejected(port, { client: 'reception', token: 'wrong' }, 'Não autorizado para conectar no realtime.');
        await expectRejected(port, { client: 'reception', token: 'aaa.bbb.ccc' }, 'Não autorizado para conectar no realtime.');
        await expectRejected(port, { client: 'driver', token: signAccessToken({ sub: 'user-a', shopId: 'shop-a', role: 'reception', email: 'a@shop.test' }, SECRET, 900) }, 'Não autorizado para conectar no realtime.');
        await expectRejected(port, { client: 'driver', deviceToken: 'device-only' }, 'Não autorizado para conectar no realtime.');
      } finally {
        delete process.env.REALTIME_CLIENT_TOKEN;
      }
    });
  });
});
