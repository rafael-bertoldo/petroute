import * as bcrypt from 'bcryptjs';
import { HttpException } from '@nestjs/common';
import { AuthController } from '../src/auth/auth.controller';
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

describe('Auth signup (self-service store)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.restoreAllMocks();
    process.env = {
      ...originalEnv,
      JWT_ACCESS_SECRET: 'test-secret',
      JWT_REFRESH_TTL_DAYS: '7',
      AUTH_ENFORCE: 'true',
      NODE_ENV: 'test',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  function makeService(overrides: any = {}) {
    const prisma = overrides.prisma ?? {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      shop: { create: jest.fn(), update: jest.fn() },
      appState: { create: jest.fn() },
      refreshSession: { create: jest.fn() },
      $transaction: jest.fn(),
    };
    const rateLimit = overrides.rateLimit ?? new LoginRateLimitService();
    const estimator = overrides.estimator ?? {
      geocodeAddress: jest.fn().mockResolvedValue(null),
    };
    const service = new AuthService(prisma as any, rateLimit as any, estimator as any);
    return { service, prisma, rateLimit, estimator };
  }

  it('reports signup availability from AUTH_ENFORCE', () => {
    const { service } = makeService();
    expect(service.isSignupAvailable()).toBe(true);
    process.env.AUTH_ENFORCE = 'false';
    expect(service.isSignupAvailable()).toBe(false);
  });

  it('refuses signup when AUTH_ENFORCE is false', async () => {
    process.env.AUTH_ENFORCE = 'false';
    const { service, prisma } = makeService();
    const result = await service.signup(
      {
        shopName: 'Pet Shop Novo',
        shopAddress: 'Rua A, 1',
        email: 'dono@loja.test',
        password: 'Senha1234',
      },
      mockReq(),
      mockRes(),
    );
    expect(result).toEqual({ error: 'SIGNUP_UNAVAILABLE' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('creates shop + app_state + admin user atomically and issues session', async () => {
    const createdShop = { id: 'shop-new', name: 'Pet Shop Novo', address: 'Rua A, 1' };
    const createdUser = {
      id: 'user-new',
      email: 'dono@loja.test',
      role: 'admin' as const,
      shopId: 'shop-new',
    };
    const tx = {
      shop: { create: jest.fn().mockResolvedValue(createdShop) },
      appState: { create: jest.fn().mockResolvedValue({ id: 'state-1' }) },
      user: { create: jest.fn().mockResolvedValue(createdUser) },
      refreshSession: { create: jest.fn().mockResolvedValue({ id: 'rs-1' }) },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      shop: { update: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    const estimator = {
      geocodeAddress: jest.fn().mockResolvedValue({ latitude: -30.1, longitude: -51.2 }),
    };
    const { service } = makeService({ prisma, estimator });
    const res = mockRes();

    const result = await service.signup(
      {
        shopName: 'Pet Shop Novo',
        shopAddress: 'Rua A, 1',
        email: 'dono@loja.test',
        password: 'Senha1234',
      },
      mockReq(),
      res,
    );

    expect('error' in result).toBe(false);
    if ('error' in result) return;

    expect(result.user).toEqual(createdUser);
    expect(result.shop).toEqual(createdShop);
    expect(typeof result.accessToken).toBe('string');
    const verified = verifyAccessToken(result.accessToken, 'test-secret');
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.payload.shopId).toBe('shop-new');
      expect(verified.payload.role).toBe('admin');
      expect(verified.payload.email).toBe('dono@loja.test');
    }

    expect(tx.shop.create).toHaveBeenCalledWith({
      data: { name: 'Pet Shop Novo', address: 'Rua A, 1' },
      select: { id: true, name: true, address: true },
    });
    expect(tx.appState.create).toHaveBeenCalledWith({
      data: { shopId: 'shop-new', returningToStore: false },
    });
    expect(tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          shopId: 'shop-new',
          email: 'dono@loja.test',
          role: 'admin',
        }),
      }),
    );
    const storedHash = tx.user.create.mock.calls[0][0].data.passwordHash as string;
    expect(await bcrypt.compare('Senha1234', storedHash)).toBe(true);

    expect(tx.refreshSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          shopId: 'shop-new',
          userId: 'user-new',
          tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    );
    expect(res.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.any(String),
      expect.objectContaining({ httpOnly: true, path: '/api/auth' }),
    );
    expect(estimator.geocodeAddress).toHaveBeenCalledWith('Rua A, 1');
    expect(prisma.shop.update).toHaveBeenCalledWith({
      where: { id: 'shop-new' },
      data: expect.objectContaining({
        latitude: -30.1,
        longitude: -51.2,
        geocodedAt: expect.any(Date),
      }),
    });
  });

  it('returns EMAIL_TAKEN for duplicate email without creating a shop', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'existing' }) },
      $transaction: jest.fn(),
    };
    const { service } = makeService({ prisma });
    const result = await service.signup(
      {
        shopName: 'Outra',
        shopAddress: null,
        email: 'dono@loja.test',
        password: 'Senha1234',
      },
      mockReq(),
      mockRes(),
    );
    expect(result).toEqual({ error: 'EMAIL_TAKEN' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('keeps signup IP attempt counts across more than 15 minutes within the hourly window', () => {
    const rateLimit = new LoginRateLimitService();
    let now = 1_700_000_000_000;
    rateLimit.now = () => now;
    const ip = '203.0.113.50';

    for (let i = 0; i < 4; i++) {
      rateLimit.recordSignupAttempt(ip);
    }

    // Past the login failure window (15 min) but still inside the signup IP hour.
    now += 16 * 60 * 1000;
    expect(rateLimit.isSignupIpBlocked(ip)).toBe(false);

    rateLimit.recordSignupAttempt(ip);
    expect(rateLimit.isSignupIpBlocked(ip)).toBe(true);
  });

  it('rate-limits after 5 signup attempts per IP in one hour (including successes)', async () => {
    let n = 0;
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      shop: { update: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (fn: any) => {
        const id = `shop-${++n}`;
        const tx = {
          shop: {
            create: jest.fn().mockResolvedValue({ id, name: `Loja ${n}`, address: null }),
          },
          appState: { create: jest.fn().mockResolvedValue({ id: `state-${id}` }) },
          user: {
            create: jest.fn().mockResolvedValue({
              id: `user-${id}`,
              email: `user${n}@loja.test`,
              role: 'admin',
              shopId: id,
            }),
          },
          refreshSession: { create: jest.fn().mockResolvedValue({ id: `rs-${id}` }) },
        };
        return fn(tx);
      }),
    };
    const { service } = makeService({ prisma });
    const req = mockReq({ ip: '8.8.8.8' });

    for (let i = 1; i <= 5; i++) {
      const result = await service.signup(
        {
          shopName: `Loja ${i}`,
          shopAddress: null,
          email: `user${i}@loja.test`,
          password: 'Senha1234',
        },
        req,
        mockRes(),
      );
      expect('error' in result).toBe(false);
    }

    const blocked = await service.signup(
      {
        shopName: 'Loja 6',
        shopAddress: null,
        email: 'user6@loja.test',
        password: 'Senha1234',
      },
      req,
      mockRes(),
    );
    expect(blocked).toEqual({ error: 'RATE_LIMITED' });
    expect(prisma.$transaction).toHaveBeenCalledTimes(5);
  });

  it('rate-limits repeated signup failures for the same IP+email', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'existing' }) },
      $transaction: jest.fn(),
    };
    const rateLimit = new LoginRateLimitService();
    const { service } = makeService({ prisma, rateLimit });
    const req = mockReq({ ip: '9.9.9.9' });
    const input = {
      shopName: 'Loja',
      shopAddress: null,
      email: 'dup@loja.test',
      password: 'Senha1234',
    };

    for (let i = 0; i < 5; i++) {
      expect(await service.signup(input, req, mockRes())).toEqual({ error: 'EMAIL_TAKEN' });
    }
    expect(await service.signup(input, req, mockRes())).toEqual({ error: 'RATE_LIMITED' });
  });

  it('rejects weak passwords and invalid signup bodies', () => {
    const { service } = makeService();
    expect(() =>
      service.validateSignupBody({
        shopName: 'Loja',
        email: 'a@b.co',
        password: 'short1',
      }),
    ).toThrow();
    expect(() =>
      service.validateSignupBody({
        shopName: 'Loja',
        email: 'a@b.co',
        password: 'nospecialdigits',
      }),
    ).toThrow();
    expect(() =>
      service.validateSignupBody({
        shopName: '  ',
        email: 'a@b.co',
        password: 'Senha1234',
      }),
    ).toThrow();
    expect(
      service.validateSignupBody({
        shopName: '  Pet Shop  ',
        shopAddress: '  Rua B  ',
        email: ' Admin@PetRoute.Local ',
        password: 'Senha1234',
      }),
    ).toEqual({
      shopName: 'Pet Shop',
      shopAddress: 'Rua B',
      email: 'admin@petroute.local',
      password: 'Senha1234',
    });
  });

  it('controller maps signup errors and availability', async () => {
    const service = {
      isSignupAvailable: jest.fn().mockReturnValue(false),
      validateSignupBody: jest.fn().mockReturnValue({
        shopName: 'Loja',
        shopAddress: null,
        email: 'a@b.co',
        password: 'Senha1234',
      }),
      signup: jest.fn().mockResolvedValue({ error: 'SIGNUP_UNAVAILABLE' }),
    };
    const controller = new AuthController(service as any);
    expect(controller.signupAvailability()).toEqual({ available: false });

    try {
      await controller.signup({}, mockReq(), mockRes());
      throw new Error('expected SIGNUP_UNAVAILABLE');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      const httpErr = err as HttpException;
      expect(httpErr.getStatus()).toBe(403);
      expect(httpErr.getResponse()).toEqual({
        error: {
          code: 'SIGNUP_UNAVAILABLE',
          message: 'O cadastro de novas lojas ainda não está disponível.',
        },
      });
    }

    service.signup.mockResolvedValue({ error: 'EMAIL_TAKEN' });
    try {
      await controller.signup({}, mockReq(), mockRes());
      throw new Error('expected EMAIL_TAKEN');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      const httpErr = err as HttpException;
      expect(httpErr.getStatus()).toBe(409);
      expect(httpErr.getResponse()).toEqual({
        error: { code: 'EMAIL_TAKEN', message: 'Este e-mail já está em uso.' },
      });
    }
  });

  it('keeps two signed-up shops isolated by shopId in issued tokens', async () => {
    const shops = [
      { id: 'shop-a', name: 'Loja A', address: null, userId: 'user-a', email: 'a@loja.test' },
      { id: 'shop-b', name: 'Loja B', address: null, userId: 'user-b', email: 'b@loja.test' },
    ];
    let call = 0;
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (fn: any) => {
        const current = shops[call++];
        const tx = {
          shop: {
            create: jest.fn().mockResolvedValue({
              id: current.id,
              name: current.name,
              address: current.address,
            }),
          },
          appState: { create: jest.fn().mockResolvedValue({ id: `state-${current.id}` }) },
          user: {
            create: jest.fn().mockResolvedValue({
              id: current.userId,
              email: current.email,
              role: 'admin',
              shopId: current.id,
            }),
          },
          refreshSession: { create: jest.fn().mockResolvedValue({ id: `rs-${current.id}` }) },
        };
        return fn(tx);
      }),
    };
    const { service } = makeService({ prisma });

    const a = await service.signup(
      { shopName: 'Loja A', shopAddress: null, email: 'a@loja.test', password: 'Senha1234' },
      mockReq({ ip: '1.1.1.1' }),
      mockRes(),
    );
    const b = await service.signup(
      { shopName: 'Loja B', shopAddress: null, email: 'b@loja.test', password: 'Senha1234' },
      mockReq({ ip: '2.2.2.2' }),
      mockRes(),
    );
    expect('error' in a).toBe(false);
    expect('error' in b).toBe(false);
    if ('error' in a || 'error' in b) return;

    expect(a.user.shopId).toBe('shop-a');
    expect(b.user.shopId).toBe('shop-b');
    expect(a.user.shopId).not.toBe(b.user.shopId);

    const tokenA = verifyAccessToken(a.accessToken, 'test-secret');
    const tokenB = verifyAccessToken(b.accessToken, 'test-secret');
    expect(tokenA.ok && tokenA.payload.shopId).toBe('shop-a');
    expect(tokenB.ok && tokenB.payload.shopId).toBe('shop-b');
  });
});
