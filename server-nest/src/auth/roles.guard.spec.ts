import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  function ctx(req: any) {
    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => req }),
    } as any;
  }

  it('allows when no roles metadata is required', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(ctx({}))).toBe(true);
  });

  it('allows when user role is permitted', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(['admin', 'reception']) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    const req = { authUser: { id: 'u1', email: 'a@b.com', role: 'admin', shopId: 's1' } };
    expect(guard.canActivate(ctx(req))).toBe(true);
  });

  it('throws FORBIDDEN when role is not permitted', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(['admin']) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    const req = { authUser: { id: 'u1', email: 'a@b.com', role: 'reception', shopId: 's1' } };
    expect(() => guard.canActivate(ctx(req))).toThrow();
    try {
      guard.canActivate(ctx(req));
    } catch (err: any) {
      expect(err.status).toBe(403);
      expect(err.response).toEqual({ error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } });
    }
  });
});
