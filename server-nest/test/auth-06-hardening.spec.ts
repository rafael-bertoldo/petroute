import { createHash } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/errors';
import { LoginRateLimitService } from '../src/auth/login-rate-limit.service';
import { REFRESH_COOKIE_NAME } from '../src/auth/auth.types';
import { setRefreshCookie } from '../src/auth/cookies';
import { hashOpaqueToken } from '../src/auth/driver-token';
import { PickupEstimatorService } from '../src/records/pickup-estimator.service';
import { PrismaService } from '../src/prisma/prisma.service';

const SECRET = 'auth-06-test-secret';
const PASSWORD_A = 'password-shop-a';
const PASSWORD_B = 'password-shop-b';
const EMAIL_A = 'reception@shop-a.test';
const EMAIL_B = 'admin@shop-b.test';
const TUTOR_A = 'Tutor Shop A';
const TUTOR_B = 'Tutor Shop B';
const ADDRESS_A = 'Rua Shop A, 10';
const ADDRESS_B = 'Rua Shop B, 20';
const PHONE_FIXTURE = '51999990000';

type Envelope = { event: string; payload: Record<string, unknown> };

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function seedRecord(overrides: Record<string, unknown>) {
  return {
    tutor: TUTOR_A,
    address: ADDRESS_A,
    pets: ['Rex'],
    pickupDate: new Date('2026-12-03T00:00:00.000Z'),
    pickupTime: '14:30',
    observations: PHONE_FIXTURE,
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

function readSetCookie(response: Response): string[] {
  if (typeof response.headers.getSetCookie === 'function') return response.headers.getSetCookie();
  const single = response.headers.get('set-cookie');
  return single ? [single] : [];
}

function cookieValue(setCookie: string[], name: string): string | null {
  const header = setCookie.find((entry) => entry.startsWith(`${name}=`));
  if (!header) return null;
  const pair = header.split(';', 1)[0] ?? '';
  const idx = pair.indexOf('=');
  if (idx < 0) return null;
  return decodeURIComponent(pair.slice(idx + 1));
}

describe('AUTH-06 auth and multitenant hardening', () => {
  const originalEnv = {
    AUTH_ENFORCE: process.env.AUTH_ENFORCE,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_TTL_DAYS: process.env.JWT_REFRESH_TTL_DAYS,
    NODE_ENV: process.env.NODE_ENV,
    DRIVER_INVITE_TTL_HOURS: process.env.DRIVER_INVITE_TTL_HOURS,
    BUSINESS_TIME_ZONE: process.env.BUSINESS_TIME_ZONE,
  };

  let app: INestApplication;
  let port = 0;
  let rateLimit: LoginRateLimitService;
  let passwordHashA = '';
  let passwordHashB = '';

  const users: Array<Record<string, any>> = [];
  const sessions: Array<Record<string, any>> = [];
  const invites: Array<Record<string, any>> = [];
  const devices: Array<Record<string, any>> = [];
  const records: Array<Record<string, any>> = [];
  const pushes: Array<Record<string, any>> = [];
  let sessionSeq = 0;
  let inviteSeq = 0;
  let deviceSeq = 0;

  beforeAll(async () => {
    process.env.AUTH_ENFORCE = 'true';
    process.env.JWT_ACCESS_SECRET = SECRET;
    process.env.JWT_REFRESH_TTL_DAYS = '7';
    process.env.NODE_ENV = 'test';
    process.env.DRIVER_INVITE_TTL_HOURS = '24';
    process.env.BUSINESS_TIME_ZONE = 'America/Sao_Paulo';

    passwordHashA = await bcrypt.hash(PASSWORD_A, 4);
    passwordHashB = await bcrypt.hash(PASSWORD_B, 4);
    users.push(
      { id: 'user-a', email: EMAIL_A, role: 'reception', shopId: 'shop-a', passwordHash: passwordHashA },
      { id: 'user-b', email: EMAIL_B, role: 'admin', shopId: 'shop-b', passwordHash: passwordHashB },
    );
    records.push(
      seedRecord({ id: 'rec-a', shopId: 'shop-a', tutor: TUTOR_A, address: ADDRESS_A }),
      seedRecord({ id: 'rec-b', shopId: 'shop-b', tutor: TUTOR_B, address: ADDRESS_B }),
      seedRecord({ id: 'rec-default', shopId: 'shop-default', tutor: 'Tutor Default', address: 'Rua Default' }),
    );

    const prisma: Record<string, any> = {
      user: {
        findUnique: jest.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
          if (where.id) return users.find((user) => user.id === where.id) ?? null;
          if (where.email) return users.find((user) => user.email === where.email) ?? null;
          return null;
        }),
      },
      refreshSession: {
        create: jest.fn(async ({ data }: { data: Record<string, any> }) => {
          const row = {
            id: `sess-${++sessionSeq}`,
            revokedAt: null,
            rotatedAt: null,
            replacedByTokenId: null,
            ...data,
          };
          sessions.push(row);
          return { id: row.id };
        }),
        findUnique: jest.fn(async ({ where }: { where: { tokenHash: string } }) => {
          const session = sessions.find((row) => row.tokenHash === where.tokenHash);
          if (!session) return null;
          const user = users.find((row) => row.id === session.userId);
          return { ...session, user: user ? { id: user.id, email: user.email, role: user.role, shopId: user.shopId } : null };
        }),
        updateMany: jest.fn(async ({ where, data }: { where: Record<string, any>; data: Record<string, any> }) => {
          let count = 0;
          for (const session of sessions) {
            if (where.id && session.id !== where.id) continue;
            if (where.tokenHash && session.tokenHash !== where.tokenHash) continue;
            if (where.revokedAt === null && session.revokedAt) continue;
            if (where.rotatedAt === null && session.rotatedAt) continue;
            Object.assign(session, data);
            count += 1;
          }
          return { count };
        }),
      },
      invite: {
        create: jest.fn(async ({ data }: { data: Record<string, any> }) => {
          const now = new Date();
          const row = {
            id: `inv-${++inviteSeq}`,
            usedAt: null,
            canceledAt: null,
            createdAt: now,
            updatedAt: now,
            ...data,
          };
          invites.push(row);
          return row;
        }),
        findMany: jest.fn(async ({ where }: { where: { shopId: string } }) => invites.filter((invite) => invite.shopId === where.shopId)),
        findFirst: jest.fn(async ({ where }: { where: { id: string; shopId: string } }) => invites.find((invite) => invite.id === where.id && invite.shopId === where.shopId) ?? null),
        findUnique: jest.fn(async ({ where }: { where: { codeHash: string } }) => invites.find((invite) => invite.codeHash === where.codeHash) ?? null),
        update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => {
          const invite = invites.find((row) => row.id === where.id);
          if (!invite) throw new Error('invite missing');
          Object.assign(invite, data, { updatedAt: new Date() });
          return invite;
        }),
        updateMany: jest.fn(async ({ where, data }: { where: Record<string, any>; data: Record<string, any> }) => {
          let count = 0;
          for (const invite of invites) {
            if (where.id && invite.id !== where.id) continue;
            if (where.usedAt === null && invite.usedAt) continue;
            if (where.canceledAt === null && invite.canceledAt) continue;
            if (where.expiresAt?.gt && !(invite.expiresAt > where.expiresAt.gt)) continue;
            Object.assign(invite, data);
            count += 1;
          }
          return { count };
        }),
      },
      driverDevice: {
        create: jest.fn(async ({ data, select }: { data: Record<string, any>; select?: Record<string, boolean> }) => {
          const row = {
            id: `dev-${++deviceSeq}`,
            revokedAt: null,
            createdAt: new Date(),
            lastSeenAt: data.lastSeenAt ?? null,
            ...data,
          };
          devices.push(row);
          if (!select) return row;
          const picked: Record<string, unknown> = {};
          for (const key of Object.keys(select)) picked[key] = (row as Record<string, unknown>)[key];
          return picked;
        }),
        findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string; id?: string } }) => {
          if (where.tokenHash) return devices.find((device) => device.tokenHash === where.tokenHash) ?? null;
          if (where.id) return devices.find((device) => device.id === where.id) ?? null;
          return null;
        }),
        findFirst: jest.fn(async ({ where }: { where: { id: string; shopId: string } }) => devices.find((device) => device.id === where.id && device.shopId === where.shopId) ?? null),
        findMany: jest.fn(async ({ where }: { where: { shopId?: string; deviceId?: { in: string[] }; revokedAt?: null } }) => {
          return devices.filter((device) => {
            if (where.shopId && device.shopId !== where.shopId) return false;
            if (where.deviceId?.in && (!device.deviceId || !where.deviceId.in.includes(device.deviceId))) return false;
            if (where.revokedAt === null && device.revokedAt) return false;
            return true;
          });
        }),
        update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => {
          const device = devices.find((row) => row.id === where.id);
          if (!device) throw new Error('device missing');
          Object.assign(device, data);
          return device;
        }),
        updateMany: jest.fn(async ({ where, data }: { where: Record<string, any>; data: Record<string, any> }) => {
          let count = 0;
          for (const device of devices) {
            if (where.id && device.id !== where.id) continue;
            if (where.revokedAt === null && device.revokedAt) continue;
            Object.assign(device, data);
            count += 1;
          }
          return { count };
        }),
      },
      shop: {
        findFirst: jest.fn(async () => ({ id: 'shop-default' })),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          address: 'Rua Exemplo, 100 - Centro, Porto Alegre',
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
        findUnique: jest.fn(async () => null),
        upsert: jest.fn(async ({ create }: { create: { returningToStore: boolean } }) => create),
      },
      pushDevice: {
        findMany: jest.fn(async () => []),
        upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => {
          pushes.push(create);
          return create;
        }),
        deleteMany: jest.fn(async ({ where }: { where: { shopId?: string; deviceId?: string } }) => {
          const before = pushes.length;
          for (let i = pushes.length - 1; i >= 0; i -= 1) {
            const row = pushes[i];
            if (where.shopId && row.shopId !== where.shopId) continue;
            if (where.deviceId && row.deviceId !== where.deviceId) continue;
            pushes.splice(i, 1);
          }
          return { count: before - pushes.length };
        }),
      },
    };
    prisma.$transaction = jest.fn(async (fn: (tx: typeof prisma) => unknown) => fn(prisma));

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
    rateLimit = app.get(LoginRateLimitService);
  }, 20000);

  afterAll(async () => {
    await app?.close();
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  beforeEach(() => {
    process.env.AUTH_ENFORCE = 'true';
    process.env.JWT_ACCESS_SECRET = SECRET;
    process.env.NODE_ENV = 'test';
    rateLimit.resetAll();
    rateLimit.now = () => Date.now();
  });

  async function api(path: string, init: RequestInit = {}) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
    const text = await response.text();
    return {
      status: response.status,
      body: text ? JSON.parse(text) as any : null,
      setCookie: readSetCookie(response),
      headers: response.headers,
    };
  }

  function json(init: RequestInit = {}): RequestInit {
    return {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(init.headers ?? {}),
      },
    };
  }

  function auth(token: string, init: RequestInit = {}): RequestInit {
    return json({
      ...init,
      headers: {
        ...(init.headers ?? {}),
        authorization: `Bearer ${token}`,
      },
    });
  }

  async function login(email: string, password: string) {
    return api('/api/auth/login', json({
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }));
  }

  async function loginShopA() {
    const result = await login(EMAIL_A, PASSWORD_A);
    expect(result.status).toBe(200);
    const refresh = cookieValue(result.setCookie, REFRESH_COOKIE_NAME);
    expect(refresh).toBeTruthy();
    return { accessToken: result.body.accessToken as string, refresh: refresh as string, setCookie: result.setCookie };
  }

  async function loginShopB() {
    const result = await login(EMAIL_B, PASSWORD_B);
    expect(result.status).toBe(200);
    return { accessToken: result.body.accessToken as string };
  }

  it('returns the same generic 401 for unknown email and wrong password', async () => {
    const unknown = await login('missing@shop-a.test', PASSWORD_A);
    const wrong = await login(EMAIL_A, 'wrong-password');

    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual({ error: { code: 'INVALID_CREDENTIALS', message: 'Credenciais inválidas.' } });
    expect(wrong.body).toEqual(unknown.body);
    expect(JSON.stringify(unknown.body)).not.toContain('missing@shop-a.test');
    expect(cookieValue(unknown.setCookie, REFRESH_COOKIE_NAME)).toBeNull();
    expect(cookieValue(wrong.setCookie, REFRESH_COOKIE_NAME)).toBeNull();
  });

  it('rate limits login after 5 failed attempts per IP+email and recovers after 15 minutes', async () => {
    let now = Date.parse('2026-12-22T12:00:00.000Z');
    rateLimit.now = () => now;
    const email = 'rate-limit@shop-a.test';

    for (let i = 0; i < 5; i += 1) {
      const failed = await login(email, 'bad-password');
      expect(failed.status).toBe(401);
      expect(failed.body.error.code).toBe('INVALID_CREDENTIALS');
    }

    const blocked = await login(email, 'bad-password');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Muitas tentativas. Tente novamente em alguns minutos.' },
    });

    const otherEmail = await login('other-rate@shop-a.test', 'bad-password');
    expect(otherEmail.status).toBe(401);

    now += 15 * 60 * 1000 + 1;
    const recovered = await login(email, 'bad-password');
    expect(recovered.status).toBe(401);
    expect(recovered.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('sets refresh cookie flags and stores only a SHA-256 hash of the refresh token', async () => {
    const logged = await loginShopA();
    const header = logged.setCookie.find((entry) => entry.startsWith(`${REFRESH_COOKIE_NAME}=`)) ?? '';
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Lax/i);
    expect(header).toMatch(/Path=\/api\/auth/i);
    expect(header).not.toMatch(/;\s*Secure/i);

    const session = sessions.find((row) => row.userId === 'user-a' && row.tokenHash === sha256(logged.refresh));
    expect(session).toBeTruthy();
    expect(session?.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(sessions.some((row) => row.tokenHash === logged.refresh)).toBe(false);
    expect(users.find((user) => user.email === EMAIL_A)?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(await bcrypt.compare(PASSWORD_A, passwordHashA)).toBe(true);
  });

  it('sets Secure on the refresh cookie only when NODE_ENV=production', () => {
    const cookies: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
    const res = {
      cookie: (name: string, value: string, options: Record<string, unknown>) => {
        cookies.push({ name, value, options });
      },
    } as any;

    process.env.NODE_ENV = 'production';
    setRefreshCookie(res, 'refresh-token-value', 1000);
    expect(cookies[0]?.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/api/auth', secure: true });

    process.env.NODE_ENV = 'test';
    setRefreshCookie(res, 'refresh-token-value', 1000);
    expect(cookies[1]?.options).toMatchObject({ secure: false });
  });

  it('rejects reuse of a rotated, revoked, or expired refresh token with 401', async () => {
    const logged = await loginShopA();
    const rotated = await api('/api/auth/refresh', {
      method: 'POST',
      headers: { cookie: `${REFRESH_COOKIE_NAME}=${logged.refresh}` },
    });
    expect(rotated.status).toBe(200);
    const nextRefresh = cookieValue(rotated.setCookie, REFRESH_COOKIE_NAME);
    expect(nextRefresh).toBeTruthy();
    expect(nextRefresh).not.toBe(logged.refresh);

    const reused = await api('/api/auth/refresh', {
      method: 'POST',
      headers: { cookie: `${REFRESH_COOKIE_NAME}=${logged.refresh}` },
    });
    expect(reused.status).toBe(401);
    expect(reused.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' } });

    const loggedOut = await loginShopA();
    const logout = await api('/api/auth/logout', {
      method: 'POST',
      headers: { cookie: `${REFRESH_COOKIE_NAME}=${loggedOut.refresh}` },
    });
    expect(logout.status).toBe(204);
    const revoked = await api('/api/auth/refresh', {
      method: 'POST',
      headers: { cookie: `${REFRESH_COOKIE_NAME}=${loggedOut.refresh}` },
    });
    expect(revoked.status).toBe(401);
    expect(revoked.body.error.code).toBe('UNAUTHORIZED');

    const expiredLogin = await loginShopA();
    const expiredSession = sessions.find((row) => row.tokenHash === sha256(expiredLogin.refresh));
    expect(expiredSession).toBeTruthy();
    expiredSession!.expiresAt = new Date('2020-01-01T00:00:00.000Z');
    const expired = await api('/api/auth/refresh', {
      method: 'POST',
      headers: { cookie: `${REFRESH_COOKIE_NAME}=${expiredLogin.refresh}` },
    });
    expect(expired.status).toBe(401);
    expect(expired.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' } });
  });

  it('revokes the refresh session on logout and still returns 204 when the cookie is missing', async () => {
    const logged = await loginShopA();
    const logout = await api('/api/auth/logout', {
      method: 'POST',
      headers: { cookie: `${REFRESH_COOKIE_NAME}=${logged.refresh}` },
    });
    expect(logout.status).toBe(204);
    expect(logout.body).toBeNull();
    const session = sessions.find((row) => row.tokenHash === sha256(logged.refresh));
    expect(session?.revokedAt).toBeInstanceOf(Date);

    const missing = await api('/api/auth/logout', { method: 'POST' });
    expect(missing.status).toBe(204);
    expect(missing.body).toBeNull();
  });

  it('rejects login body that fails DTO validation with 400', async () => {
    const missingPassword = await api('/api/auth/login', json({
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A }),
    }));
    expect(missingPassword.status).toBe(400);
    expect(missingPassword.body).toEqual({ error: { code: 'BAD_REQUEST', message: 'Corpo da requisição inválido.' } });
  });

  it('requires JWT_ACCESS_SECRET for login', async () => {
    delete process.env.JWT_ACCESS_SECRET;
    const result = await login(EMAIL_A, PASSWORD_A);
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' } });
    process.env.JWT_ACCESS_SECRET = SECRET;
  });

  it('claims a valid invite and rejects expired, used, canceled, and unknown codes with the same 401', async () => {
    const shopA = await loginShopA();
    const created = await api('/api/driver-invites', auth(shopA.accessToken, {
      method: 'POST',
      body: JSON.stringify({ label: 'Van A' }),
    }));
    expect(created.status).toBe(201);
    const code = created.body.code as string;
    expect(invites.find((invite) => invite.id === created.body.invite.id)?.codeHash).toBe(hashOpaqueToken(code));
    expect(invites.some((invite) => invite.codeHash === code)).toBe(false);

    const claimed = await api('/api/auth/driver/claim', json({
      method: 'POST',
      body: JSON.stringify({ code, platform: 'android', deviceId: 'device-claim-ok', deviceLabel: 'Celular A' }),
    }));
    expect(claimed.status).toBe(200);
    expect(claimed.body.token).toEqual(expect.any(String));
    expect(claimed.body.device.shopId).toBe('shop-a');
    expect(devices.find((device) => device.deviceId === 'device-claim-ok')?.tokenHash).toBe(hashOpaqueToken(claimed.body.token));
    const devicesAfterSuccess = devices.length;

    const used = await api('/api/auth/driver/claim', json({
      method: 'POST',
      body: JSON.stringify({ code, platform: 'android', deviceId: 'device-claim-used' }),
    }));
    expect(used.status).toBe(401);
    expect(used.body).toEqual({ error: { code: 'DRIVER_INVITE_INVALID', message: 'Convite inválido ou expirado.' } });
    expect(devices).toHaveLength(devicesAfterSuccess);
    expect(devices.some((device) => device.deviceId === 'device-claim-used')).toBe(false);

    const unknown = await api('/api/auth/driver/claim', json({
      method: 'POST',
      body: JSON.stringify({ code: 'unknown-invite-code', platform: 'ios', deviceId: 'device-claim-unknown' }),
    }));
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(used.body);

    const expiredInvite = await api('/api/driver-invites', auth(shopA.accessToken, {
      method: 'POST',
      body: JSON.stringify({ label: 'Expired' }),
    }));
    const expiredRow = invites.find((invite) => invite.id === expiredInvite.body.invite.id);
    expiredRow!.expiresAt = new Date('2020-01-01T00:00:00.000Z');
    const expired = await api('/api/auth/driver/claim', json({
      method: 'POST',
      body: JSON.stringify({ code: expiredInvite.body.code, platform: 'android', deviceId: 'device-claim-expired' }),
    }));
    expect(expired.status).toBe(401);
    expect(expired.body).toEqual(used.body);
    expect(devices.some((device) => device.deviceId === 'device-claim-expired')).toBe(false);

    const canceledInvite = await api('/api/driver-invites', auth(shopA.accessToken, {
      method: 'POST',
      body: JSON.stringify({ label: 'Canceled' }),
    }));
    const canceled = await api(`/api/driver-invites/${canceledInvite.body.invite.id}/cancel`, auth(shopA.accessToken, { method: 'POST' }));
    expect(canceled.status).toBe(200);
    const canceledClaim = await api('/api/auth/driver/claim', json({
      method: 'POST',
      body: JSON.stringify({ code: canceledInvite.body.code, platform: 'ios', deviceId: 'device-claim-canceled' }),
    }));
    expect(canceledClaim.status).toBe(401);
    expect(canceledClaim.body).toEqual(used.body);
    expect(devices.some((device) => device.deviceId === 'device-claim-canceled')).toBe(false);
  });

  it('rejects a revoked driver device on REST records, push register, and driver/me', async () => {
    const shopA = await loginShopA();
    const created = await api('/api/driver-invites', auth(shopA.accessToken, {
      method: 'POST',
      body: JSON.stringify({ label: 'Revoke me' }),
    }));
    const claimed = await api('/api/auth/driver/claim', json({
      method: 'POST',
      body: JSON.stringify({ code: created.body.code, platform: 'android', deviceId: 'device-revoke-http' }),
    }));
    const deviceToken = claimed.body.token as string;
    const deviceId = claimed.body.device.id as string;

    const before = await api('/api/records', auth(deviceToken));
    expect(before.status).toBe(200);

    const revoked = await api(`/api/driver-devices/${deviceId}/revoke`, auth(shopA.accessToken, { method: 'POST' }));
    expect(revoked.status).toBe(200);

    const recordsResponse = await api('/api/records', auth(deviceToken));
    expect(recordsResponse.status).toBe(401);
    expect(recordsResponse.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } });

    const push = await api('/api/push/register', auth(deviceToken, {
      method: 'POST',
      body: JSON.stringify({
        token: 'ExponentPushToken[revoked-device]',
        platform: 'android',
        deviceId: 'device-revoke-http',
        client: 'driver',
      }),
    }));
    expect(push.status).toBe(401);
    expect(push.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } });
    expect(pushes.some((row) => row.token === 'ExponentPushToken[revoked-device]')).toBe(false);

    const me = await api('/api/auth/driver/me', auth(deviceToken));
    expect(me.status).toBe(401);
    expect(me.body).toEqual({ error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' } });
  });

  it('hides shop B records, invites, and devices from shop A as 404 and keeps lists shop-scoped', async () => {
    const shopA = await loginShopA();
    const shopB = await loginShopB();

    const listed = await api('/api/records', auth(shopA.accessToken));
    expect(listed.status).toBe(200);
    expect(listed.body.items.map((item: { id: string }) => item.id)).toEqual(['rec-a']);
    expect(JSON.stringify(listed.body)).not.toContain('rec-b');
    expect(JSON.stringify(listed.body)).not.toContain(TUTOR_B);

    const status = await api('/api/records/rec-b', auth(shopA.accessToken, {
      method: 'PATCH',
      body: JSON.stringify({ pickupStatus: 'a_caminho' }),
    }));
    expect(status.status).toBe(404);
    expect(status.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } });

    // Cross-shop without deliveryFeeAmount must still be 404 (not 422 from validateDetails).
    const details = await api('/api/records/rec-b/details', auth(shopA.accessToken, {
      method: 'PATCH',
      body: JSON.stringify({
        address: 'Rua Tentativa',
        pets: ['Rex'],
        observations: null,
        paymentStatus: 'pago',
        pickupDate: '2026-12-10',
        pickupTime: '09:00',
      }),
    }));
    expect(details.status).toBe(404);
    expect(details.body.error.code).toBe('NOT_FOUND');

    // Same-shop missing deliveryFeeAmount still surfaces field validation as 422.
    const ownDetails = await api('/api/records/rec-a/details', auth(shopA.accessToken, {
      method: 'PATCH',
      body: JSON.stringify({
        address: 'Rua Tentativa',
        pets: ['Rex'],
        observations: null,
        paymentStatus: 'pago',
        pickupDate: '2026-12-10',
        pickupTime: '09:00',
      }),
    }));
    expect(ownDetails.status).toBe(422);
    expect(ownDetails.body.error.code).toBe('VALIDATION_ERROR');
    expect(ownDetails.body.error.fields.deliveryFeeAmount).toBeTruthy();

    const removed = await api('/api/records/rec-b', auth(shopA.accessToken, { method: 'DELETE' }));
    expect(removed.status).toBe(404);
    expect(records.some((record) => record.id === 'rec-b')).toBe(true);

    const inviteB = await api('/api/driver-invites', auth(shopB.accessToken, {
      method: 'POST',
      body: JSON.stringify({ label: 'Shop B invite' }),
    }));
    expect(inviteB.status).toBe(201);
    const invitesA = await api('/api/driver-invites', auth(shopA.accessToken));
    expect(invitesA.body.invites.some((invite: { id: string }) => invite.id === inviteB.body.invite.id)).toBe(false);

    const cancelB = await api(`/api/driver-invites/${inviteB.body.invite.id}/cancel`, auth(shopA.accessToken, { method: 'POST' }));
    expect(cancelB.status).toBe(404);
    expect(cancelB.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Convite não encontrado.' } });

    const claimedB = await api('/api/auth/driver/claim', json({
      method: 'POST',
      body: JSON.stringify({ code: inviteB.body.code, platform: 'ios', deviceId: 'device-shop-b' }),
    }));
    expect(claimedB.status).toBe(200);
    const devicesA = await api('/api/driver-devices', auth(shopA.accessToken));
    expect(devicesA.body.devices.some((device: { id: string }) => device.id === claimedB.body.device.id)).toBe(false);

    const revokeB = await api(`/api/driver-devices/${claimedB.body.device.id}/revoke`, auth(shopA.accessToken, { method: 'POST' }));
    expect(revokeB.status).toBe(404);
    expect(revokeB.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Aparelho não encontrado.' } });
    expect(devices.find((device) => device.id === claimedB.body.device.id)?.revokedAt).toBeNull();
  });

  it('rejects a missing or invalid Socket.IO credential when AUTH_ENFORCE=true', async () => {
    await expectRejected(port, { client: 'reception' }, 'Não autorizado para conectar no realtime.');
    await expectRejected(port, { client: 'reception', token: 'aaa.bbb.ccc' }, 'Não autorizado para conectar no realtime.');
    await expectRejected(port, { client: 'driver', deviceToken: 'unknown-device-token' }, 'Não autorizado para conectar no realtime.');
  });

  it('keeps AUTH_ENFORCE=false compatible with unauthenticated business routes', async () => {
    process.env.AUTH_ENFORCE = 'false';
    const recordsResponse = await api('/api/records');
    expect(recordsResponse.status).toBe(200);
    expect(recordsResponse.body.items.map((item: { id: string }) => item.id)).toEqual(['rec-default']);

    const push = await api('/api/push/register', json({
      method: 'POST',
      body: JSON.stringify({
        token: 'ExponentPushToken[legacy]',
        platform: 'android',
        deviceId: 'legacy-device',
        client: 'driver',
      }),
    }));
    expect(push.status).toBe(200);

    const logged = await login(EMAIL_A, PASSWORD_A);
    expect(logged.status).toBe(200);
    process.env.AUTH_ENFORCE = 'true';
  });

  it('does not write password, invite code, tokens, tutor name, address, or phone to logs', async () => {
    const logCalls: unknown[][] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logCalls.push(args);
    }));
    try {
      const shopA = await loginShopA();
      await login(EMAIL_A, 'wrong-password');
      const created = await api('/api/driver-invites', auth(shopA.accessToken, {
        method: 'POST',
        body: JSON.stringify({ label: 'Log check' }),
      }));
      const claimed = await api('/api/auth/driver/claim', json({
        method: 'POST',
        body: JSON.stringify({ code: created.body.code, platform: 'android', deviceId: 'device-log-check' }),
      }));
      await api('/api/records', auth(shopA.accessToken));
      await api('/api/records', auth(claimed.body.token));
      await api('/api/auth/refresh', {
        method: 'POST',
        headers: { cookie: `${REFRESH_COOKIE_NAME}=${shopA.refresh}` },
      });

      const dumped = JSON.stringify(logCalls);
      for (const secret of [
        PASSWORD_A,
        'wrong-password',
        created.body.code,
        claimed.body.token,
        shopA.accessToken,
        shopA.refresh,
        TUTOR_A,
        TUTOR_B,
        ADDRESS_A,
        ADDRESS_B,
        PHONE_FIXTURE,
      ]) {
        expect(dumped).not.toContain(secret);
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
