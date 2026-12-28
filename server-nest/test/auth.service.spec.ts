import * as bcrypt from 'bcryptjs';
import { AuthService } from '../src/auth/auth.service';
import { LoginRateLimitService } from '../src/auth/login-rate-limit.service';
import { REFRESH_COOKIE_NAME } from '../src/auth/auth.types';
import { verifyAccessToken } from '../src/auth/jwt';

function mockRes() {
  return {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
  } as any;
}

function mockReq(overrides: any = {}) {
  return {
    headers: {},
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  } as any;
}

describe('AuthService (AUTH-02)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv, JWT_ACCESS_SECRET: 'test-secret', JWT_REFRESH_TTL_DAYS: '7', AUTH_ENFORCE: 'false', NODE_ENV: 'test' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  function makeService(overrides: any = {}) {
    const prisma = overrides.prisma ?? {
      user: { findUnique: jest.fn() },
      refreshSession: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
      $transaction: jest.fn(),
    };
    const rateLimit = overrides.rateLimit ?? new LoginRateLimitService();
    const estimator = overrides.estimator ?? { geocodeAddress: jest.fn().mockResolvedValue(null) };
    const service = new AuthService(prisma as any, rateLimit as any, estimator as any);
    return { service, prisma, rateLimit, estimator };
  }

  it('login success returns access token + user and sets refresh cookie (hashed session persisted)', async () => {
    const passwordHash = await bcrypt.hash('secret123', 4);
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', email: 'admin@petroute.local', role: 'admin', shopId: 's1', passwordHash }) },
      refreshSession: { create: jest.fn().mockResolvedValue({ id: 'rs1' }) },
      $transaction: jest.fn(),
    };
    const { service } = makeService({ prisma });
    const res = mockRes();
    const req = mockReq();

    const result = await service.login({ email: 'admin@petroute.local', password: 'secret123' }, req, res);

    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(result.user).toEqual({ id: 'u1', email: 'admin@petroute.local', role: 'admin', shopId: 's1' });
    expect(typeof result.accessToken).toBe('string');
    const verified = verifyAccessToken(result.accessToken, 'test-secret');
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.payload.sub).toBe('u1');
      expect(verified.payload.shopId).toBe('s1');
      expect(verified.payload.role).toBe('admin');
      expect(verified.payload.email).toBe('admin@petroute.local');
    }

    expect(prisma.refreshSession.create).toHaveBeenCalledTimes(1);
    const createArg = prisma.refreshSession.create.mock.calls[0][0];
    expect(createArg.data.shopId).toBe('s1');
    expect(createArg.data.userId).toBe('u1');
    expect(createArg.data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(createArg.data.expiresAt).toBeInstanceOf(Date);

    expect(res.cookie).toHaveBeenCalledTimes(1);
    const [name, value, options] = res.cookie.mock.calls[0];
    expect(name).toBe(REFRESH_COOKIE_NAME);
    expect(typeof value).toBe('string');
    expect(value.length).toBeGreaterThan(20);
    expect(options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/api/auth', secure: false });
    expect(options.maxAge).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('login returns INVALID_CREDENTIALS for unknown email (generic) and does not set cookie', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      refreshSession: { create: jest.fn() },
      $transaction: jest.fn(),
    };
    const { service } = makeService({ prisma });
    const res = mockRes();
    const req = mockReq();
    const result = await service.login({ email: 'missing@petroute.local', password: 'secret123' }, req, res);
    expect(result).toEqual({ error: 'INVALID_CREDENTIALS' });
    expect(res.cookie).not.toHaveBeenCalled();
    expect(prisma.refreshSession.create).not.toHaveBeenCalled();
  });

  it('login returns INVALID_CREDENTIALS for wrong password (generic)', async () => {
    const passwordHash = await bcrypt.hash('secret123', 4);
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', email: 'admin@petroute.local', role: 'admin', shopId: 's1', passwordHash }) },
      refreshSession: { create: jest.fn() },
      $transaction: jest.fn(),
    };
    const { service } = makeService({ prisma });
    const res = mockRes();
    const result = await service.login({ email: 'admin@petroute.local', password: 'wrong' }, mockReq(), res);
    expect(result).toEqual({ error: 'INVALID_CREDENTIALS' });
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('rate limits after 5 failed attempts per IP+email', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      refreshSession: { create: jest.fn() },
      $transaction: jest.fn(),
    };
    const rateLimit = new LoginRateLimitService();
    const { service } = makeService({ prisma, rateLimit });
    const req = mockReq({ ip: '1.2.3.4' });
    const res = mockRes();

    for (let i = 0; i < 5; i++) {
      const r = await service.login({ email: 'admin@petroute.local', password: 'bad' }, req, res);
      expect(r).toEqual({ error: 'INVALID_CREDENTIALS' });
    }
    const blocked = await service.login({ email: 'admin@petroute.local', password: 'bad' }, req, res);
    expect(blocked).toEqual({ error: 'RATE_LIMITED' });
  });

  it('refresh rotates token and invalidates previous token (old hash not accepted)', async () => {
    const now = new Date('2026-12-20T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    const oldToken = 'old-refresh-token';
    // compute hash the same way service does (sha256 hex)
    const crypto = await import('node:crypto');
    const oldHash = crypto.createHash('sha256').update(oldToken).digest('hex');

    const session = {
      id: 'sess-1',
      shopId: 's1',
      userId: 'u1',
      expiresAt: new Date('2026-12-27T12:00:00.000Z'),
      revokedAt: null,
      rotatedAt: null,
      user: { id: 'u1', email: 'admin@petroute.local', role: 'admin', shopId: 's1' },
    };
    const prisma = {
      user: { findUnique: jest.fn() },
      refreshSession: {
        create: jest.fn(),
        findUnique: jest.fn().mockResolvedValue(session),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (fn: any) => fn({
        refreshSession: {
          create: jest.fn().mockResolvedValue({ id: 'sess-2' }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      })),
    };
    const { service } = makeService({ prisma });
    const res = mockRes();
    const req = mockReq({ headers: { cookie: `${REFRESH_COOKIE_NAME}=${oldToken}` } });

    const result = await service.refresh(req, res);
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(result.user.email).toBe('admin@petroute.local');
    expect(res.cookie).toHaveBeenCalledTimes(1);
    expect(prisma.refreshSession.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash: oldHash } }));

    // simulate reuse of old token: findUnique returns rotated session
    const prismaReuse = {
      user: { findUnique: jest.fn() },
      refreshSession: {
        findUnique: jest.fn().mockResolvedValue({ ...session, rotatedAt: new Date(), revokedAt: new Date() }),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    const { service: serviceReuse } = makeService({ prisma: prismaReuse });
    const res2 = mockRes();
    const req2 = mockReq({ headers: { cookie: `${REFRESH_COOKIE_NAME}=${oldToken}` } });
    const reuse = await serviceReuse.refresh(req2, res2);
    expect(reuse).toEqual({ error: 'UNAUTHORIZED' });
    expect(res2.clearCookie).toHaveBeenCalled();

    jest.useRealTimers();
  });

  it('logout revokes session and clears cookie; idempotent when cookie missing', async () => {
    const crypto = await import('node:crypto');
    const token = 'logout-token';
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const prisma = {
      user: { findUnique: jest.fn() },
      refreshSession: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $transaction: jest.fn(),
    };
    const { service } = makeService({ prisma });
    const res = mockRes();
    await service.logout(mockReq({ headers: { cookie: `${REFRESH_COOKIE_NAME}=${token}` } }), res);
    expect(prisma.refreshSession.updateMany).toHaveBeenCalledWith({
      where: { tokenHash, revokedAt: null },
      data: expect.objectContaining({ revokedAt: expect.any(Date) }),
    });
    expect(res.clearCookie).toHaveBeenCalled();

    const prisma2 = { ...prisma, refreshSession: { ...prisma.refreshSession, updateMany: jest.fn() } };
    const { service: service2 } = makeService({ prisma: prisma2 });
    const res2 = mockRes();
    await service2.logout(mockReq({ headers: {} }), res2);
    expect(prisma2.refreshSession.updateMany).not.toHaveBeenCalled();
    expect(res2.clearCookie).toHaveBeenCalled();
  });

  it('getMe returns user for valid bearer and null for invalid/missing', async () => {
    const passwordHash = await bcrypt.hash('secret123', 4);
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u1', email: 'admin@petroute.local', role: 'admin', shopId: 's1' }),
      },
      refreshSession: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
      $transaction: jest.fn(),
    };
    const { service } = makeService({ prisma });

    // mint a token via login to be realistic
    const loginPrisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', email: 'admin@petroute.local', role: 'admin', shopId: 's1', passwordHash }) },
      refreshSession: { create: jest.fn().mockResolvedValue({ id: 'rs1' }) },
      $transaction: jest.fn(),
    };
    const { service: loginService } = makeService({ prisma: loginPrisma });
    const loginRes = mockRes();
    const login = await loginService.login({ email: 'admin@petroute.local', password: 'secret123' }, mockReq(), loginRes);
    if ('error' in login) throw new Error('login failed');

    const me = await service.getMe(mockReq({ headers: { authorization: `Bearer ${login.accessToken}` } }));
    expect(me).toEqual({ id: 'u1', email: 'admin@petroute.local', role: 'admin', shopId: 's1' });

    const missing = await service.getMe(mockReq({ headers: {} }));
    expect(missing).toBeNull();

    const bad = await service.getMe(mockReq({ headers: { authorization: 'Bearer invalid.token.here' } }));
    expect(bad).toBeNull();
  });
});
