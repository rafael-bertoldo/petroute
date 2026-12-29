import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/errors';
import { hashOpaqueToken } from '../src/auth/driver-token';
import { signAccessToken } from '../src/auth/jwt';
import { PickupEstimatorService } from '../src/records/pickup-estimator.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { RoutePlanService } from '../src/routes/route-plan.service';
import { createRouteDb, fakeRecord, NOW } from './helpers/route-db';

const SECRET = 'routes-test-secret';
const DRIVER = 'token-driver-a';
const DRIVER_B = 'token-driver-b';

describe('route endpoints (AUTH_ENFORCE=true)', () => {
  const originalEnforce = process.env.AUTH_ENFORCE;
  const originalSecret = process.env.JWT_ACCESS_SECRET;
  const originalKey = process.env.TOMTOM_API_KEY;
  let app: INestApplication;
  let port = 0;
  let emit: jest.SpyInstance;
  let db: ReturnType<typeof createRouteDb>;
  const geocodeAddress = jest.fn();

  const users = [
    { id: 'user-a', email: 'a@shop.test', role: 'reception' as const, shopId: 'shop-a' },
    { id: 'admin-a', email: 'admin@shop.test', role: 'admin' as const, shopId: 'shop-a' },
  ];
  const devices = [
    {
      id: 'dev-a', shopId: 'shop-a', platform: 'android', deviceId: 'device-a', revokedAt: null,
      tokenHash: hashOpaqueToken(DRIVER),
    },
    {
      id: 'dev-b', shopId: 'shop-b', platform: 'android', deviceId: 'device-b', revokedAt: null,
      tokenHash: hashOpaqueToken(DRIVER_B),
    },
  ];

  beforeEach(async () => {
    process.env.AUTH_ENFORCE = 'true';
    process.env.JWT_ACCESS_SECRET = SECRET;
    delete process.env.TOMTOM_API_KEY;
    geocodeAddress.mockClear();
    db = createRouteDb({
      records: [
        fakeRecord('rec-a', { latitude: -29.9 }),
        fakeRecord('rec-a2', { latitude: -29.8 }),
        fakeRecord('rec-b', { shopId: 'shop-b' }),
      ],
    });
    const prisma = {
      ...db.prisma,
      user: {
        findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => users.find((user) => user.id === where.id) ?? null),
      },
      driverDevice: {
        findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string } }) =>
          devices.find((device) => device.tokenHash === where.tokenHash) ?? null),
      },
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(PickupEstimatorService)
      .useValue({ geocodeAddress, estimate: jest.fn() })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    (app.get(RoutePlanService) as any).now = NOW;
    emit = jest.spyOn(app.get(RealtimeService), 'emitToRoles');
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    port = typeof address === 'object' && address ? address.port : 0;
  }, 20000);

  afterEach(async () => {
    await app?.close();
  });

  afterAll(() => {
    if (originalEnforce === undefined) delete process.env.AUTH_ENFORCE;
    else process.env.AUTH_ENFORCE = originalEnforce;
    if (originalSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = originalSecret;
    if (originalKey !== undefined) process.env.TOMTOM_API_KEY = originalKey;
  });

  const jwt = (userId: 'user-a' | 'admin-a') => {
    const user = users.find((item) => item.id === userId)!;
    return signAccessToken({ sub: user.id, shopId: user.shopId, role: user.role, email: user.email }, SECRET, 900);
  };

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, body: await response.json() as any };
  }

  const optimize = (body?: unknown, token?: string) => call('POST', '/api/routes/optimize', body, token);
  const reorder = (body?: unknown, token?: string) => call('PUT', '/api/routes/order', body, token);
  const metrics = (token?: string) => call('GET', '/api/routes/metrics', undefined, token);

  const swapped = [{ recordId: 'rec-a2', kind: 'pickup' }, { recordId: 'rec-a', kind: 'pickup' }];

  it.each(['user-a', 'admin-a'] as const)('lets %s get a suggestion, confirm it and reorder', async (userId) => {
    const suggestion = await optimize(undefined, jwt(userId));

    expect(suggestion.status).toBe(200);
    expect(suggestion.body).toMatchObject({
      method: 'haversine_straight_line',
      orderChosenBy: 'distance',
      orderedStops: [{ recordId: 'rec-a', sequence: 1 }, { recordId: 'rec-a2', sequence: 2 }],
    });
    expect(suggestion.body).not.toHaveProperty('routePlan');
    expect(db.plans).toHaveLength(0);
    expect(emit).not.toHaveBeenCalled();

    const confirmed = await reorder({ source: 'optimized', stops: swapped }, jwt(userId));
    const reordered = await reorder({ expectedVersion: 1, stops: swapped }, jwt(userId));

    expect(confirmed.body.routePlan).toMatchObject({ version: 1, source: 'optimized' });
    expect(reordered.status).toBe(200);
    expect(Object.keys(reordered.body)).toEqual(['routePlan']);
    expect(reordered.body.routePlan).toMatchObject({ version: 2, source: 'manual', stops: swapped });
    expect(emit.mock.calls).toEqual([
      [['driver', 'reception'], 'records.changed', { reason: 'route' }, 'shop-a'],
      [['driver', 'reception'], 'records.changed', { reason: 'route' }, 'shop-a'],
    ]);
    expect(geocodeAddress).not.toHaveBeenCalled();
  });

  it('answers 401 without a credential and 403 to a driver device', async () => {
    for (const request of [optimize, reorder]) {
      expect((await request({ stops: swapped })).status).toBe(401);

      const driver = await request({ stops: swapped }, DRIVER);
      expect(driver.status).toBe(403);
      expect(driver.body).toEqual({ error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } });
    }
    expect(db.plans).toHaveLength(0);
    expect(emit).not.toHaveBeenCalled();
  });

  it('serves the saved order, without distances, to the driver on GET /api/records', async () => {
    const empty = await call('GET', '/api/records', undefined, DRIVER);
    expect(empty.body.routePlan).toBeNull();

    await reorder({ stops: swapped }, jwt('user-a'));
    const saved = await call('GET', '/api/records', undefined, DRIVER);

    expect(saved.status).toBe(200);
    expect(saved.body.routePlan).toMatchObject({ version: 1, source: 'manual', stops: swapped });
    expect(JSON.stringify(saved.body.routePlan)).not.toMatch(/distance|duration|totalDistanceKm/i);
  });

  it('answers 409 ROUTE_CONFLICT on a stale save', async () => {
    await reorder({ stops: swapped }, jwt('user-a'));

    const response = await reorder({ expectedVersion: 7, stops: swapped }, jwt('user-a'));

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: 'ROUTE_CONFLICT', message: 'A rota foi alterada em outra tela. Recarregue e tente de novo.' },
    });
  });

  it('answers 422 on an unknown source', async () => {
    const response = await reorder({ source: 'auto', stops: swapped }, jwt('user-a'));

    expect(response.status).toBe(422);
    expect(response.body.error.fields.source).toEqual(expect.any(String));
  });

  it.each([
    ['driver', () => DRIVER],
    ['reception', () => jwt('user-a')],
    ['admin', () => jwt('admin-a')],
  ])('serves uncached metrics of the saved order to %s', async (_label, token) => {
    const empty = await metrics(token());
    await reorder({ stops: swapped }, jwt('user-a'));
    const measured = await metrics(token());

    expect(empty.body).toEqual({ method: null, stops: [] });
    expect(empty.headers.get('cache-control')).toBe('no-store');
    expect(measured.status).toBe(200);
    expect(measured.headers.get('cache-control')).toBe('no-store');
    expect(measured.body).toMatchObject({
      method: 'haversine_straight_line',
      totalDurationMin: null,
      stops: [{ recordId: 'rec-a2', sequence: 1 }, { recordId: 'rec-a', sequence: 2 }],
    });
  });

  it('shows another shop driver nothing of this route', async () => {
    await reorder({ stops: swapped }, jwt('user-a'));

    const response = await metrics(DRIVER_B);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ method: null, stops: [] });
  });

  it('requires a credential for metrics even with AUTH_ENFORCE off', async () => {
    for (const enforced of ['true', 'false']) {
      process.env.AUTH_ENFORCE = enforced;

      expect((await metrics()).status).toBe(401);
      expect((await metrics('unknown-token')).status).toBe(401);
      expect((await metrics(DRIVER)).status).toBe(200);
    }
  });

  it('answers 422 for another shop record even when the body claims that shop', async () => {
    const response = await optimize({ shopId: 'shop-b', stops: [{ recordId: 'rec-b', kind: 'pickup' }] }, jwt('user-a'));

    expect(response.status).toBe(422);
    expect(response.body.error.fields.stops).toBe('Cadastro não encontrado na loja. (rec-b)');
    expect(db.plans).toHaveLength(0);
  });

  it.each(['{not json', '[]', '"text"'])('answers 400 BAD_REQUEST for body %s', async (body) => {
    for (const request of [optimize, reorder]) {
      const response = await request(body, jwt('user-a'));

      expect(response.status).toBe(400);
      expect(response.body.error?.code).toBe('BAD_REQUEST');
    }
  });
});
