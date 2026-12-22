import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { AuthEnforceGuard } from '../src/auth/auth-enforce.guard';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { DriverDeviceGuard } from '../src/auth/driver-device.guard';
import { hashOpaqueToken } from '../src/auth/driver-token';
import { PrismaService } from '../src/prisma/prisma.service';
import { DriverAuthController } from '../src/driver-invites/driver-auth.controller';
import { DriverDevicesController } from '../src/driver-invites/driver-devices.controller';
import { DriverInvitesController } from '../src/driver-invites/driver-invites.controller';

describe('Driver invite module wiring (AUTH-03)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        invite: {},
        driverDevice: {},
        pushDevice: {},
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('constructs the app with invite routes and their guards', () => {
    expect(app.get(DriverInvitesController)).toBeInstanceOf(DriverInvitesController);
    expect(app.get(DriverDevicesController)).toBeInstanceOf(DriverDevicesController);
    expect(app.get(DriverAuthController)).toBeInstanceOf(DriverAuthController);
    expect(app.get(JwtAuthGuard)).toBeInstanceOf(JwtAuthGuard);
    expect(app.get(RolesGuard)).toBeInstanceOf(RolesGuard);
    expect(app.get(DriverDeviceGuard)).toBeInstanceOf(DriverDeviceGuard);

    expect(Reflect.getMetadata(GUARDS_METADATA, DriverInvitesController)).toEqual([AuthEnforceGuard, JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, DriverDevicesController)).toEqual([AuthEnforceGuard, JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, DriverAuthController.prototype.me)).toEqual([DriverDeviceGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, DriverAuthController.prototype.claim)).toBeUndefined();
  });
});

describe('DriverDeviceGuard (AUTH-03)', () => {
  function ctx(req: any) {
    return { switchToHttp: () => ({ getRequest: () => req }) } as any;
  }

  function guardFor(prisma: { findUnique?: jest.Mock; updateMany?: jest.Mock }) {
    return new DriverDeviceGuard({
      driverDevice: {
        findUnique: prisma.findUnique ?? jest.fn(),
        updateMany: prisma.updateMany ?? jest.fn(),
      },
    } as any);
  }

  it('rejects missing, unknown, and revoked tokens with the same 401', async () => {
    const missing = guardFor({});
    await expect(missing.canActivate(ctx({ headers: {} }))).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' } },
    });

    const unknownLookup = jest.fn().mockResolvedValue(null);
    const unknown = guardFor({ findUnique: unknownLookup });
    await expect(unknown.canActivate(ctx({ headers: { authorization: 'Bearer not-a-device' } }))).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'DEVICE_UNAUTHORIZED' } },
    });
    expect(unknownLookup).toHaveBeenCalledWith(expect.objectContaining({
      where: { tokenHash: hashOpaqueToken('not-a-device') },
    }));

    const revokedUpdate = jest.fn();
    const revoked = guardFor({
      findUnique: jest.fn().mockResolvedValue({ id: 'dev-1', revokedAt: new Date('2026-12-21T12:00:00.000Z') }),
      updateMany: revokedUpdate,
    });
    await expect(revoked.canActivate(ctx({ headers: { authorization: 'Bearer raw-token' } }))).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'DEVICE_UNAUTHORIZED' } },
    });
    expect(revokedUpdate).not.toHaveBeenCalled();

    const lost = guardFor({
      findUnique: jest.fn().mockResolvedValue({ id: 'dev-1', revokedAt: null }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    });
    await expect(lost.canActivate(ctx({ headers: { authorization: 'Bearer raw-token' } }))).rejects.toMatchObject({
      status: 401,
      response: { error: { code: 'DEVICE_UNAUTHORIZED' } },
    });
  });

  it('accepts a live device, touches lastSeenAt, and does not log the token', async () => {
    const calls: unknown[][] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      calls.push(args);
    }));
    const token = 'device-token-should-not-be-logged-9f3a';
    const now = new Date('2026-12-21T15:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    const device = {
      id: 'dev-1',
      shopId: 'shop-1',
      label: 'Celular',
      platform: 'ios',
      deviceId: 'device-abc',
      lastSeenAt: new Date('2026-12-21T10:00:00.000Z'),
      revokedAt: null,
      createdAt: new Date('2026-12-21T09:00:00.000Z'),
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const guard = guardFor({
      findUnique: jest.fn().mockResolvedValue(device),
      updateMany,
    });
    const req: any = { headers: { authorization: `Bearer ${token}` } };

    try {
      await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: 'dev-1', revokedAt: null },
        data: { lastSeenAt: now },
      });
      expect(req.driverDevice).toMatchObject({
        id: 'dev-1',
        shopId: 'shop-1',
        lastSeenAt: now,
        revokedAt: null,
      });
      expect(JSON.stringify(calls)).not.toContain(token);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
      jest.useRealTimers();
    }
  });
});

describe('GET /api/auth/driver/me', () => {
  it('returns the guard device and never a token', async () => {
    const controller = new DriverAuthController({} as any);
    const lastSeenAt = new Date('2026-12-21T12:00:00.000Z');
    const result = await controller.me({
      driverDevice: {
        id: 'dev-1',
        shopId: 'shop-1',
        label: null,
        platform: 'android',
        deviceId: 'device-abc',
        lastSeenAt,
        revokedAt: null,
        createdAt: new Date('2026-12-21T11:00:00.000Z'),
      },
    } as any);

    expect(result).toEqual({
      device: {
        id: 'dev-1',
        shopId: 'shop-1',
        label: null,
        platform: 'android',
        deviceId: 'device-abc',
        lastSeenAt: lastSeenAt.toISOString(),
        revokedAt: null,
      },
    });
    expect(result.device).not.toHaveProperty('token');
    expect(result.device).not.toHaveProperty('tokenHash');
  });
});
