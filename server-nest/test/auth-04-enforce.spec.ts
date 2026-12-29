import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/errors';
import { hashOpaqueToken } from '../src/auth/driver-token';
import { signAccessToken } from '../src/auth/jwt';
import { PickupEstimatorService } from '../src/records/pickup-estimator.service';
import { PrismaService } from '../src/prisma/prisma.service';

const SECRET = 'auth-04-test-secret';
const DRIVER_A = 'token-driver-a';
const DRIVER_B = 'token-driver-b';

function seedRecord(overrides: Record<string, unknown>) {
  return {
    tutor: 'Ana',
    address: 'Rua A',
    pets: ['Rex'],
    pickupDate: new Date('2026-12-03T00:00:00.000Z'),
    pickupTime: '14:30',
    observations: null,
    paymentStatus: 'pago',
    outstandingAmount: null,
    estimatedDistanceKm: null,
    estimatedDurationMin: null,
    estimatedOriginAddress: null,
    estimatedProvider: null,
    createdAt: new Date('2026-12-03T21:00:00.000Z'),
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    serviceStatus: null,
    ...overrides,
  };
}

describe('AUTH-04 role matrix and shop scope (AUTH_ENFORCE=true)', () => {
  const originalEnforce = process.env.AUTH_ENFORCE;
  const originalSecret = process.env.JWT_ACCESS_SECRET;
  let app: INestApplication;
  let port = 0;
  const records: Array<Record<string, any>> = [];
  const pushes: Array<Record<string, any>> = [];
  const appStates = new Map<string, Record<string, unknown>>();

  const users = [
    { id: 'user-a', email: 'a@shop.test', role: 'reception' as const, shopId: 'shop-a' },
    { id: 'user-b', email: 'b@shop.test', role: 'admin' as const, shopId: 'shop-b' },
  ];
  const devices = [
    { id: 'dev-a', shopId: 'shop-a', platform: 'android' as const, deviceId: 'device-a', revokedAt: null, tokenHash: hashOpaqueToken(DRIVER_A) },
    { id: 'dev-b', shopId: 'shop-b', platform: 'ios' as const, deviceId: 'device-b', revokedAt: null, tokenHash: hashOpaqueToken(DRIVER_B) },
  ];

  beforeAll(async () => {
    process.env.AUTH_ENFORCE = 'true';
    process.env.JWT_ACCESS_SECRET = SECRET;
    records.push(
      seedRecord({ id: 'rec-a', shopId: 'shop-a', tutor: 'Ana' }),
      seedRecord({ id: 'rec-b', shopId: 'shop-b', tutor: 'Bia' }),
      seedRecord({ id: 'rec-default', shopId: 'shop-default', tutor: 'Loja' }),
    );

    const prisma = {
      user: {
        findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => users.find((user) => user.id === where.id) ?? null),
      },
      driverDevice: {
        findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string } }) => devices.find((device) => device.tokenHash === where.tokenHash) ?? null),
        findMany: jest.fn(async () => []),
      },
      shop: {
        findFirst: jest.fn(async () => ({ id: 'shop-default' })),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          const addresses: Record<string, string> = {
            'shop-a': 'Rua Loja A, 10 - Porto Alegre',
            'shop-b': 'Rua Loja B, 20 - Porto Alegre',
            'shop-default': 'Rua Default, 1 - Porto Alegre',
          };
          return {
            id: where.id,
            address: addresses[where.id] ?? null,
          };
        }),
      },
      petRecord: {
        findMany: jest.fn(async ({ where }: { where: { shopId: string } }) => records.filter((record) => record.shopId === where.shopId)),
        findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
          if (typeof where.id === 'string' && typeof where.shopId === 'string') {
            return records.find((record) => record.id === where.id && record.shopId === where.shopId) ?? null;
          }
          if (typeof where.shopId === 'string' && Array.isArray(where.OR)) {
            return records.find((record) => record.shopId === where.shopId && (record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho')) ?? null;
          }
          return null;
        }),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { createdAt: new Date(), ...data };
          records.push(row);
          return row;
        }),
        updateMany: jest.fn(async ({ where, data }: { where: { id: string; shopId: string }; data: Record<string, unknown> }) => {
          const row = records.find((record) => record.id === where.id && record.shopId === where.shopId);
          if (!row) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        }),
        deleteMany: jest.fn(async ({ where }: { where: { id: string; shopId: string } }) => {
          const index = records.findIndex((record) => record.id === where.id && record.shopId === where.shopId);
          if (index < 0) return { count: 0 };
          records.splice(index, 1);
          return { count: 1 };
        }),
      },
      routePlan: {
        findUnique: jest.fn(async () => null),
      },
      appState: {
        findUnique: jest.fn(async ({ where }: { where: { shopId: string } }) => appStates.get(where.shopId) ?? null),
        upsert: jest.fn(async ({ where, update, create }: { where: { shopId: string }; update: Record<string, unknown>; create: Record<string, unknown> }) => {
          const existing = appStates.get(where.shopId);
          const next = existing ? { ...existing, ...update } : { ...create };
          appStates.set(where.shopId, next);
          return next;
        }),
      },
      pushDevice: {
        findMany: jest.fn(async () => []),
        upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => {
          pushes.push(create);
          return create;
        }),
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
    if (originalEnforce === undefined) delete process.env.AUTH_ENFORCE;
    else process.env.AUTH_ENFORCE = originalEnforce;
    if (originalSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = originalSecret;
  });

  function tokenFor(userId: string, shopId: string, role: 'admin' | 'reception', email: string) {
    return signAccessToken({ sub: userId, shopId, role, email }, SECRET, 900);
  }

  async function api(path: string, init: RequestInit = {}) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) as any : null };
  }

  function auth(token: string, init: RequestInit = {}): RequestInit {
    return {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
        authorization: `Bearer ${token}`,
      },
    };
  }

  it('keeps /api/health public and rejects a business route without a credential', async () => {
    const health = await api('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ ok: true });

    const recordsResponse = await api('/api/records');
    expect(recordsResponse.status).toBe(401);
    expect(recordsResponse.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } });
  });

  it('returns 403 when a driver calls create, details, delete, or invites', async () => {
    const create = await api('/api/records', auth(DRIVER_A, { method: 'POST', body: '{}' }));
    const details = await api('/api/records/rec-a/details', auth(DRIVER_A, { method: 'PATCH', body: '{}' }));
    const remove = await api('/api/records/rec-a', auth(DRIVER_A, { method: 'DELETE' }));
    const invite = await api('/api/driver-invites', auth(DRIVER_A, { method: 'POST', body: '{}' }));

    for (const response of [create, details, remove, invite]) {
      expect(response.status).toBe(403);
      expect(response.body).toEqual({ error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } });
    }

    const reception = tokenFor('user-a', 'shop-a', 'reception', 'a@shop.test');
    const invites = await api('/api/driver-invites', auth(reception));
    const devices = await api('/api/driver-devices', auth(reception));
    expect(invites.status).toBe(200);
    expect(invites.body).toEqual({ invites: [] });
    expect(devices.status).toBe(200);
    expect(devices.body).toEqual({ devices: [] });
  });

  it('lists only the authenticated shop for reception and driver', async () => {
    const reception = await api('/api/records', auth(tokenFor('user-a', 'shop-a', 'reception', 'a@shop.test')));
    const driver = await api('/api/records', auth(DRIVER_A));
    const otherDriver = await api('/api/records', auth(DRIVER_B));

    expect(reception.status).toBe(200);
    expect(reception.body.items.map((item: { id: string }) => item.id)).toEqual(['rec-a']);
    expect(reception.body.items[0]).not.toHaveProperty('shopId');
    expect(JSON.stringify(reception.body)).not.toContain('rec-b');
    expect(JSON.stringify(reception.body)).not.toContain('Bia');

    expect(driver.status).toBe(200);
    expect(driver.body.items.map((item: { id: string }) => item.id)).toEqual(['rec-a']);
    expect(JSON.stringify(driver.body)).not.toContain('shop-b');
    expect(driver.body.shopAddress).toBe('Rua Loja A, 10 - Porto Alegre');
    expect(JSON.stringify(driver.body)).not.toContain('Rua Loja B');

    expect(otherDriver.status).toBe(200);
    expect(otherDriver.body.items.map((item: { id: string }) => item.id)).toEqual(['rec-b']);
    expect(otherDriver.body.shopAddress).toBe('Rua Loja B, 20 - Porto Alegre');
    expect(JSON.stringify(otherDriver.body)).not.toContain('Rua Loja A');
  });

  it('ignores a client shopId and hides another shop record as not found', async () => {
    const created = await api('/api/records', auth(tokenFor('user-a', 'shop-a', 'reception', 'a@shop.test'), {
      method: 'POST',
      body: JSON.stringify({
        tutor: 'Maria',
        address: 'Rua A, 123',
        pets: ['Rex'],
        pickupDate: '2026-12-03',
        pickupTime: '14:30',
        paymentStatus: 'pendente',
        outstandingAmount: 25,
        shopId: 'shop-b',
      }),
    }));

    expect(created.status).toBe(201);
    expect(created.body.record.tutor).toBe('Maria');
    expect(created.body.record).not.toHaveProperty('shopId');
    expect(records.find((record) => record.tutor === 'Maria')?.shopId).toBe('shop-a');

    const hidden = await api('/api/records/rec-b', auth(tokenFor('user-a', 'shop-a', 'reception', 'a@shop.test'), {
      method: 'PATCH',
      body: JSON.stringify({ pickupStatus: 'a_caminho' }),
    }));
    expect(hidden.status).toBe(404);
    expect(hidden.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } });
  });

  it('rejects push register for a deviceId that is not the authenticated device', async () => {
    const mismatch = await api('/api/push/register', auth(DRIVER_A, {
      method: 'POST',
      body: JSON.stringify({
        token: 'ExponentPushToken[abc]',
        platform: 'android',
        deviceId: 'someone-else',
        client: 'driver',
        shopId: 'shop-b',
      }),
    }));
    expect(mismatch.status).toBe(403);
    expect(mismatch.body).toEqual({ error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } });
    expect(pushes).toHaveLength(0);

    const reception = await api('/api/push/register', auth(tokenFor('user-a', 'shop-a', 'reception', 'a@shop.test'), {
      method: 'POST',
      body: JSON.stringify({
        token: 'ExponentPushToken[abc]',
        platform: 'android',
        deviceId: 'device-a',
        client: 'driver',
      }),
    }));
    expect(reception.status).toBe(403);

    const registered = await api('/api/push/register', auth(DRIVER_A, {
      method: 'POST',
      body: JSON.stringify({
        token: 'ExponentPushToken[abc]',
        platform: 'android',
        deviceId: 'device-a',
        client: 'driver',
        shopId: 'shop-b',
      }),
    }));
    expect(registered.status).toBe(200);
    expect(pushes).toEqual([expect.objectContaining({ shopId: 'shop-a', deviceId: 'device-a' })]);
  });

  it('accepts POST /api/driver/location with a device bearer when AUTH_ENFORCE=true', async () => {
    const active = records.find((record) => record.id === 'rec-a');
    if (active) active.pickupStatus = 'a_caminho';

    const response = await api('/api/driver/location', auth(DRIVER_A, {
      method: 'POST',
      body: JSON.stringify({
        lat: -30.03,
        lng: -51.23,
        timestamp: '2026-12-29T12:00:00.000Z',
      }),
    }));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accepted: true, tracking: true });
  });

  it('persists cep on create and includes it in list responses', async () => {
    const reception = tokenFor('user-a', 'shop-a', 'reception', 'a@shop.test');
    const created = await api('/api/records', auth(reception, {
      method: 'POST',
      body: JSON.stringify({
        tutor: 'Cep Test',
        address: 'Rua A, 1',
        cep: '90000000',
        pets: ['Rex'],
        pickupDate: '2026-12-03',
        pickupTime: '14:30',
        paymentStatus: 'pago',
      }),
    }));
    expect(created.status).toBe(201);
    expect(created.body.record.cep).toBe('90000000');

    const list = await api('/api/records', auth(reception));
    expect(list.body.items.find((item: { tutor: string }) => item.tutor === 'Cep Test')?.cep).toBe('90000000');
  });

  it('keeps business routes open and on the default shop when AUTH_ENFORCE=false', async () => {
    process.env.AUTH_ENFORCE = 'false';
    const response = await api('/api/records');
    expect(response.status).toBe(200);
    expect(response.body.items.map((item: { id: string }) => item.id)).toEqual(['rec-default']);
    process.env.AUTH_ENFORCE = 'true';
  });
});
