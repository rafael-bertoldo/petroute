import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/errors';
import { hashOpaqueToken } from '../src/auth/driver-token';
import { signAccessToken } from '../src/auth/jwt';
import { PickupEstimatorService } from '../src/records/pickup-estimator.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RealtimeService } from '../src/realtime/realtime.service';

const SECRET = 'routes-test-secret';
const DRIVER = 'token-driver-a';

describe('POST /api/routes/optimize (AUTH_ENFORCE=true)', () => {
  const originalEnforce = process.env.AUTH_ENFORCE;
  const originalSecret = process.env.JWT_ACCESS_SECRET;
  let app: INestApplication;
  let port = 0;
  let emit: jest.SpyInstance;
  const geocodeAddress = jest.fn();

  const users = [
    { id: 'user-a', email: 'a@shop.test', role: 'reception' as const, shopId: 'shop-a' },
    { id: 'admin-a', email: 'admin@shop.test', role: 'admin' as const, shopId: 'shop-a' },
  ];
  const device = {
    id: 'dev-a', shopId: 'shop-a', platform: 'android', deviceId: 'device-a', revokedAt: null,
    tokenHash: hashOpaqueToken(DRIVER),
  };
  const records = [
    { id: 'rec-a', shopId: 'shop-a', pickupStatus: 'pendente', returnStatus: 'pendente', latitude: -29.9, longitude: -51.2 },
    { id: 'rec-b', shopId: 'shop-b', pickupStatus: 'pendente', returnStatus: 'pendente', latitude: -29.9, longitude: -51.2 },
  ];

  beforeAll(async () => {
    process.env.AUTH_ENFORCE = 'true';
    process.env.JWT_ACCESS_SECRET = SECRET;
    const prisma = {
      user: {
        findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => users.find((user) => user.id === where.id) ?? null),
      },
      driverDevice: {
        findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string } }) => (where.tokenHash === device.tokenHash ? device : null)),
      },
      shop: {
        findUnique: jest.fn(async () => ({ address: 'Rua da Loja, 1', latitude: -30, longitude: -51.2 })),
      },
      petRecord: {
        findMany: jest.fn(async ({ where }: { where: { shopId: string; id: { in: string[] } } }) =>
          records.filter((record) => record.shopId === where.shopId && where.id.in.includes(record.id))),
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
    emit = jest.spyOn(app.get(RealtimeService), 'emitToRoles');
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

  const jwt = (userId: 'user-a' | 'admin-a') => {
    const user = users.find((item) => item.id === userId)!;
    return signAccessToken({ sub: user.id, shopId: user.shopId, role: user.role, email: user.email }, SECRET, 900);
  };

  async function optimize(body: unknown, token?: string) {
    const response = await fetch(`http://127.0.0.1:${port}/api/routes/optimize`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as any };
  }

  const valid = { stops: [{ recordId: 'rec-a', kind: 'pickup' }] };

  it.each(['user-a', 'admin-a'] as const)('answers 200 to %s without geocoding or emitting events', async (userId) => {
    const response = await optimize(valid, jwt(userId));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      distanceMetric: 'haversine_straight_line',
      orderedStops: [{ recordId: 'rec-a', sequence: 1 }],
    });
    expect(geocodeAddress).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('answers 401 without a credential and 403 to a driver device', async () => {
    expect((await optimize(valid)).status).toBe(401);

    const driver = await optimize(valid, DRIVER);
    expect(driver.status).toBe(403);
    expect(driver.body).toEqual({ error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } });
  });

  it('answers 422 for another shop record even when the body claims that shop', async () => {
    const response = await optimize({ shopId: 'shop-b', stops: [{ recordId: 'rec-b', kind: 'pickup' }] }, jwt('user-a'));

    expect(response.status).toBe(422);
    expect(response.body.error.fields.stops).toBe('Cadastro não encontrado na loja. (rec-b)');
  });

  it.each(['{not json', '[]', '"text"'])('answers 400 BAD_REQUEST for body %s', async (body) => {
    const response = await optimize(body, jwt('user-a'));

    expect(response.status).toBe(400);
    expect(response.body.error?.code).toBe('BAD_REQUEST');
  });
});
