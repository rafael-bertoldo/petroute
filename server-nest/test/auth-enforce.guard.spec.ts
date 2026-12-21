import { AuthEnforceGuard } from '../src/auth/auth-enforce.guard';

describe('AuthEnforceGuard (AUTH_ENFORCE flag)', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...originalEnv }; });
  afterAll(() => { process.env = originalEnv; });

  function ctx(req: any) {
    return { switchToHttp: () => ({ getRequest: () => req }) } as any;
  }

  it('allows when AUTH_ENFORCE is false (default) without calling auth', async () => {
    delete process.env.AUTH_ENFORCE;
    const auth = { getMe: jest.fn() };
    const guard = new AuthEnforceGuard(auth as any);
    await expect(guard.canActivate(ctx({ headers: {} }))).resolves.toBe(true);
    expect(auth.getMe).not.toHaveBeenCalled();
  });

  it('allows when AUTH_ENFORCE=true and bearer token is valid', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const auth = { getMe: jest.fn().mockResolvedValue({ id: 'u1', email: 'a@b.com', role: 'admin', shopId: 's1' }) };
    const guard = new AuthEnforceGuard(auth as any);
    const req: any = { headers: { authorization: 'Bearer token' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(req.authUser).toEqual({ id: 'u1', email: 'a@b.com', role: 'admin', shopId: 's1' });
  });

  it('throws 401 when AUTH_ENFORCE=true and token missing/invalid', async () => {
    process.env.AUTH_ENFORCE = 'true';
    const auth = { getMe: jest.fn().mockResolvedValue(null) };
    const guard = new AuthEnforceGuard(auth as any);
    await expect(guard.canActivate(ctx({ headers: {} }))).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } },
    });
  });
});
