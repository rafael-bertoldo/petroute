import { AuthEnforceGuard } from '../src/auth/auth-enforce.guard';
import { hashOpaqueToken } from '../src/auth/driver-token';

describe('AuthEnforceGuard (AUTH_ENFORCE flag)', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...originalEnv }; });
  afterAll(() => { process.env = originalEnv; });

  function ctx(req: any, handler: object = {}, type: object = {}) {
    return {
      getHandler: () => handler,
      getClass: () => type,
      switchToHttp: () => ({ getRequest: () => req }),
    } as any;
  }

  function reflectorFor(allowed?: string[]) {
    return { getAllAndOverride: jest.fn().mockReturnValue(allowed) } as any;
  }

  it('allows when AUTH_ENFORCE is false (default) without calling auth', async () => {
    delete process.env.AUTH_ENFORCE;
    const auth = { getMe: jest.fn() };
    const guard = new AuthEnforceGuard(auth as any, {} as any, reflectorFor(['user']));
    await expect(guard.canActivate(ctx({ headers: {} }))).resolves.toBe(true);
    expect(auth.getMe).not.toHaveBeenCalled();
  });

  it('allows when AUTH_ENFORCE=true and bearer token is a valid web JWT', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const user = { id: 'u1', email: 'a@b.com', role: 'admin', shopId: 's1' };
    const auth = { getMe: jest.fn().mockResolvedValue(user) };
    const findUnique = jest.fn();
    const guard = new AuthEnforceGuard(auth as any, { driverDevice: { findUnique } } as any, reflectorFor(['user', 'driver']));
    const req: any = { headers: { authorization: 'Bearer header.payload.sig' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(req.authUser).toEqual(user);
    expect(req.actor).toEqual({ type: 'user', id: 'u1', shopId: 's1', role: 'admin' });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('throws 401 when AUTH_ENFORCE=true and token missing/invalid', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const auth = { getMe: jest.fn().mockResolvedValue(null) };
    const guard = new AuthEnforceGuard(auth as any, {} as any, reflectorFor(['user']));
    await expect(guard.canActivate(ctx({ headers: {} }))).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } },
    });
  });

  it('does not fall back to a device token when the bearer is an invalid JWT', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const auth = { getMe: jest.fn().mockResolvedValue(null) };
    const findUnique = jest.fn();
    const guard = new AuthEnforceGuard(auth as any, { driverDevice: { findUnique } } as any, reflectorFor(['user', 'driver']));
    await expect(guard.canActivate(ctx({ headers: { authorization: 'Bearer expired.jwt.sig' } }))).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } },
    });
    expect(auth.getMe).toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('resolves a driver device token and rejects unknown or revoked tokens with 401', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const token = 'device-token-should-not-be-logged-9f3a';
    const calls: unknown[][] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      calls.push(args);
    }));
    const findUnique = jest.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'dev-1', shopId: 'shop-1', platform: 'ios', deviceId: 'device-abc', revokedAt: new Date() })
      .mockResolvedValueOnce({ id: 'dev-1', shopId: 'shop-1', platform: 'android', deviceId: 'device-abc', revokedAt: null });
    const guard = new AuthEnforceGuard({ getMe: jest.fn() } as any, { driverDevice: { findUnique } } as any, reflectorFor(['driver']));
    const headers = { authorization: `Bearer ${token}` };

    try {
      await expect(guard.canActivate(ctx({ headers }))).rejects.toMatchObject({
        response: { error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } },
      });
      await expect(guard.canActivate(ctx({ headers }))).rejects.toMatchObject({
        response: { error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } },
      });
      const req: any = { headers };
      await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
      expect(req.actor).toEqual({
        type: 'driver',
        id: 'dev-1',
        shopId: 'shop-1',
        deviceId: 'device-abc',
        platform: 'android',
      });
      expect(req.authUser).toBeUndefined();
      expect(findUnique).toHaveBeenCalledWith({
        where: { tokenHash: hashOpaqueToken(token) },
        select: { id: true, shopId: true, platform: true, deviceId: true, revokedAt: true },
      });
      expect(JSON.stringify(calls)).not.toContain(token);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });

  it('returns 403 when the actor kind is not allowed on the route', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const findUnique = jest.fn().mockResolvedValue({
      id: 'dev-1',
      shopId: 'shop-1',
      platform: 'android',
      deviceId: 'device-abc',
      revokedAt: null,
    });
    const guard = new AuthEnforceGuard({ getMe: jest.fn() } as any, { driverDevice: { findUnique } } as any, reflectorFor(['user']));
    await expect(guard.canActivate(ctx({ headers: { authorization: 'Bearer raw-device' } }))).rejects.toMatchObject({
      status: 403,
      response: { error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } },
    });
  });
});
