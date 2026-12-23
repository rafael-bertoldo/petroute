import { createHash } from 'node:crypto';
import { DriverInvitesService } from '../src/driver-invites/driver-invites.service';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('DriverInvitesService (AUTH-03)', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv, DRIVER_INVITE_TTL_HOURS: '24', WEB_PUBLIC_URL: 'https://app.petroute.test' };
  });
  afterAll(() => { process.env = originalEnv; });

  function makeRealtime() {
    return {
      emitToRole: jest.fn().mockReturnValue({ eventId: 'evt-1' }),
      disconnectDriverDevice: jest.fn(),
    };
  }

  function makeService(prisma: any, realtime = makeRealtime()) {
    return { service: new DriverInvitesService(prisma as any, realtime as any), realtime };
  }

  it('createInvite stores only code hash and returns code/links once', async () => {
    const create = jest.fn().mockImplementation(async ({ data }: any) => ({
      id: 'inv-1',
      shopId: data.shopId,
      codeHash: data.codeHash,
      label: data.label,
      expiresAt: data.expiresAt,
      usedAt: null,
      canceledAt: null,
      createdByUserId: data.createdByUserId,
      createdAt: new Date('2026-12-21T12:00:00.000Z'),
      updatedAt: new Date('2026-12-21T12:00:00.000Z'),
    }));
    const prisma = { invite: { create } };
    const { service } = makeService(prisma);

    const result = await service.createInvite('shop-1', 'user-1', { label: 'Motorista 1' });

    expect(result.invite).toMatchObject({ id: 'inv-1', label: 'Motorista 1', status: 'pending' });
    expect(typeof result.code).toBe('string');
    expect(result.code.length).toBeGreaterThan(20);
    expect(result.deepLink).toBe(`petroute://invite?code=${encodeURIComponent(result.code)}`);
    expect(result.webLink).toBe(`https://app.petroute.test/motorista?invite=${encodeURIComponent(result.code)}`);

    const data = create.mock.calls[0][0].data;
    expect(data.shopId).toBe('shop-1');
    expect(data.createdByUserId).toBe('user-1');
    expect(data.codeHash).toMatch(/^[a-f0-9]{64}$/);
    expect(data.codeHash).toBe(sha256(result.code));
    expect(data).not.toHaveProperty('code');
  });

  it('createInvite rejects invalid label/body', async () => {
    const { service } = makeService({ invite: { create: jest.fn() } });
    await expect(service.createInvite('shop-1', 'user-1', { label: 'x'.repeat(81) })).rejects.toMatchObject({ status: 400 });
    await expect(service.createInvite('shop-1', 'user-1', { label: 123 as any })).rejects.toMatchObject({ status: 400 });
    await expect(service.createInvite('shop-1', 'user-1', { foo: 'bar' } as any)).rejects.toMatchObject({ status: 400 });
  });

  it('listInvites returns derived statuses and never returns code/hash', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    const prisma = {
      invite: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'i1', shopId: 's1', codeHash: 'h1', label: 'A', expiresAt: new Date('2026-12-22T12:00:00.000Z'), usedAt: null, canceledAt: null, createdByUserId: null, createdAt: new Date('2026-12-21T10:00:00.000Z'), updatedAt: now },
          { id: 'i2', shopId: 's1', codeHash: 'h2', label: null, expiresAt: new Date('2026-12-22T12:00:00.000Z'), usedAt: now, canceledAt: null, createdByUserId: null, createdAt: new Date('2026-12-21T09:00:00.000Z'), updatedAt: now },
          { id: 'i3', shopId: 's1', codeHash: 'h3', label: null, expiresAt: new Date('2026-12-22T12:00:00.000Z'), usedAt: null, canceledAt: now, createdByUserId: null, createdAt: new Date('2026-12-21T08:00:00.000Z'), updatedAt: now },
          { id: 'i4', shopId: 's1', codeHash: 'h4', label: null, expiresAt: new Date('2026-12-20T12:00:00.000Z'), usedAt: null, canceledAt: null, createdByUserId: null, createdAt: new Date('2026-12-20T08:00:00.000Z'), updatedAt: now },
        ]),
      },
    };
    const { service } = makeService(prisma);
    const result = await service.listInvites('s1');
    expect(prisma.invite.findMany).toHaveBeenCalledWith({ where: { shopId: 's1' }, orderBy: { createdAt: 'desc' } });
    expect(result.invites.map((i: any) => i.status)).toEqual(['pending', 'used', 'canceled', 'expired']);
    for (const invite of result.invites as any[]) {
      expect(invite).not.toHaveProperty('code');
      expect(invite).not.toHaveProperty('codeHash');
    }
    jest.useRealTimers();
  });

  it('cancelInvite is idempotent and shop-scoped', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    const invite = { id: 'i1', shopId: 's1', codeHash: 'h', label: null, expiresAt: new Date('2026-12-22T12:00:00.000Z'), usedAt: null, canceledAt: null, createdByUserId: null, createdAt: now, updatedAt: now };
    const prisma = {
      invite: {
        findFirst: jest.fn()
          .mockResolvedValueOnce(invite)
          .mockResolvedValueOnce({ ...invite, canceledAt: now })
          .mockResolvedValueOnce(null),
        update: jest.fn().mockResolvedValue({ ...invite, canceledAt: now }),
      },
    };
    const { service } = makeService(prisma);

    const canceled = await service.cancelInvite('s1', 'i1');
    expect(canceled).toEqual({ invite: { id: 'i1', status: 'canceled', canceledAt: now.toISOString() } });

    const already = await service.cancelInvite('s1', 'i1');
    expect(already).toEqual({ invite: { id: 'i1', status: 'canceled', canceledAt: now.toISOString() } });
    expect(prisma.invite.update).toHaveBeenCalledTimes(1);

    await expect(service.cancelInvite('s1', 'missing')).rejects.toMatchObject({ status: 404 });
    jest.useRealTimers();
  });

  it('claim creates device, marks invite used, and returns token once', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    const tx = {
      invite: {
        findUnique: jest.fn().mockResolvedValue({ id: 'inv-1', shopId: 's1', codeHash: sha256('code-1'), label: 'Moto', expiresAt: new Date('2026-12-22T12:00:00.000Z'), usedAt: null, canceledAt: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      driverDevice: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'dev-1', shopId: data.shopId, label: data.label, platform: data.platform, deviceId: data.deviceId, createdAt: now })),
      },
    };
    const prisma = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
    const { service } = makeService(prisma);

    const result = await service.claim({ code: 'code-1', platform: 'android', deviceId: 'device-abc', deviceLabel: 'Celular' });

    expect(result.token).toEqual(expect.any(String));
    expect(result.device).toEqual({ id: 'dev-1', shopId: 's1', label: 'Celular', platform: 'android', deviceId: 'device-abc', createdAt: now.toISOString() });
    expect(tx.invite.findUnique).toHaveBeenCalledWith({ where: { codeHash: sha256('code-1') } });
    expect(tx.invite.updateMany).toHaveBeenCalledWith({
      where: { id: 'inv-1', usedAt: null, canceledAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    const createData = tx.driverDevice.create.mock.calls[0][0].data;
    expect(createData.tokenHash).toBe(sha256(result.token));
    expect(createData.tokenHash).not.toBe(sha256('code-1'));
    expect(createData.deviceId).toBe('device-abc');
    jest.useRealTimers();
  });

  it('claim rejects invalid/expired/used/canceled code and concurrent loser with same 401', async () => {
    const { service: serviceInvalid, realtime: realtimeInvalid } = makeService({ $transaction: jest.fn(async (fn: any) => fn({ invite: { findUnique: jest.fn().mockResolvedValue(null) } })) });
    await expect(serviceInvalid.claim({ code: 'bad', platform: 'android', deviceId: 'd1' })).rejects.toMatchObject({ status: 401, response: { error: { code: 'DRIVER_INVITE_INVALID', message: 'Convite inválido ou expirado.' } } });
    expect(realtimeInvalid.emitToRole).not.toHaveBeenCalled();

    const now = new Date('2026-12-21T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    const expiredTx = { invite: { findUnique: jest.fn().mockResolvedValue({ id: 'inv-1', shopId: 's1', expiresAt: new Date('2026-12-20T00:00:00.000Z'), usedAt: null, canceledAt: null }) } };
    const { service: serviceExpired } = makeService({ $transaction: jest.fn(async (fn: any) => fn(expiredTx)) });
    await expect(serviceExpired.claim({ code: 'x', platform: 'ios', deviceId: 'd1' })).rejects.toMatchObject({ status: 401, response: { error: { code: 'DRIVER_INVITE_INVALID' } } });

    const loserTx = {
      invite: {
        findUnique: jest.fn().mockResolvedValue({ id: 'inv-1', shopId: 's1', expiresAt: new Date('2026-12-22T00:00:00.000Z'), usedAt: null, canceledAt: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      driverDevice: { create: jest.fn() },
    };
    const { service: serviceLoser } = makeService({ $transaction: jest.fn(async (fn: any) => fn(loserTx)) });
    await expect(serviceLoser.claim({ code: 'x', platform: 'ios', deviceId: 'd1' })).rejects.toMatchObject({ status: 401, response: { error: { code: 'DRIVER_INVITE_INVALID' } } });
    expect(loserTx.driverDevice.create).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('claim validates body', async () => {
    const { service } = makeService({});
    await expect(service.claim({})).rejects.toMatchObject({ status: 400 });
    await expect(service.claim({ code: 'c', platform: 'web', deviceId: 'd' })).rejects.toMatchObject({ status: 400 });
    await expect(service.claim({ code: 'c', platform: 'ios' })).rejects.toMatchObject({ status: 400 });
  });

  it('listDevices is shop-scoped and omits token hash', async () => {
    const prisma = {
      driverDevice: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'd1', label: 'Cel', platform: 'android', deviceId: 'dev-1', lastSeenAt: new Date('2026-12-21T12:00:00.000Z'), revokedAt: null, createdAt: new Date('2026-12-21T11:00:00.000Z') },
        ]),
      },
    };
    const { service } = makeService(prisma);
    const result = await service.listDevices('s1');
    expect(prisma.driverDevice.findMany).toHaveBeenCalledWith({ where: { shopId: 's1' }, orderBy: { createdAt: 'desc' }, select: { id: true, label: true, platform: true, deviceId: true, lastSeenAt: true, revokedAt: true, createdAt: true } });
    expect(result.devices[0]).not.toHaveProperty('tokenHash');
  });

  it('revokeDevice is idempotent, shop-scoped, and clears matching push_devices on first revoke', async () => {
    const existing = { id: 'd1', shopId: 's1', label: 'Cel', platform: 'android', deviceId: 'dev-1', lastSeenAt: null, revokedAt: null, createdAt: new Date('2026-12-21T11:00:00.000Z') };
    const tx = {
      driverDevice: { update: jest.fn().mockResolvedValue({ ...existing, revokedAt: new Date('2026-12-21T12:00:00.000Z') }) },
      pushDevice: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    const prisma = {
      driverDevice: { findFirst: jest.fn().mockResolvedValue(existing) },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    const { service } = makeService(prisma);
    const result = await service.revokeDevice('s1', 'd1');
    expect(result.device.revokedAt).toBe('2026-12-21T12:00:00.000Z');
    expect(tx.pushDevice.deleteMany).toHaveBeenCalledWith({ where: { shopId: 's1', deviceId: 'dev-1' } });

    const prisma2 = { driverDevice: { findFirst: jest.fn().mockResolvedValue({ ...existing, revokedAt: new Date('2026-12-21T12:00:00.000Z') }) }, $transaction: jest.fn() };
    const { service: service2 } = makeService(prisma2);
    const again = await service2.revokeDevice('s1', 'd1');
    expect(again.device.revokedAt).toBe('2026-12-21T12:00:00.000Z');
    expect(prisma2.$transaction).not.toHaveBeenCalled();

    const prisma3 = { driverDevice: { findFirst: jest.fn().mockResolvedValue(null) }, $transaction: jest.fn() };
    const { service: service3 } = makeService(prisma3);
    await expect(service3.revokeDevice('s1', 'missing')).rejects.toMatchObject({ status: 404 });
  });

  it('does not log invite codes or device tokens', async () => {
    const calls: unknown[][] = [];
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((method) => jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      calls.push(args);
    }));
    try {
      const create = jest.fn().mockImplementation(async ({ data }: any) => ({
        id: 'inv-1',
        shopId: data.shopId,
        codeHash: data.codeHash,
        label: data.label,
        expiresAt: data.expiresAt,
        usedAt: null,
        canceledAt: null,
        createdByUserId: data.createdByUserId,
        createdAt: new Date('2026-12-21T12:00:00.000Z'),
        updatedAt: new Date('2026-12-21T12:00:00.000Z'),
      }));
      const created = await makeService({ invite: { create } }).service.createInvite('shop-1', 'user-1', { label: 'sigilo' });
      const now = new Date('2026-12-21T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(now);
      const tx = {
        invite: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'inv-1',
            shopId: 's1',
            codeHash: sha256(created.code),
            label: 'sigilo',
            expiresAt: new Date('2026-12-22T12:00:00.000Z'),
            usedAt: null,
            canceledAt: null,
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        driverDevice: {
          create: jest.fn().mockImplementation(async ({ data }: any) => ({
            id: 'dev-1',
            shopId: data.shopId,
            label: data.label,
            platform: data.platform,
            deviceId: data.deviceId,
            createdAt: now,
          })),
        },
      };
      const claimed = await makeService({ $transaction: async (fn: any) => fn(tx) }).service.claim({
        code: created.code,
        platform: 'android',
        deviceId: 'device-secret',
        deviceLabel: 'Celular',
      });

      const dumped = JSON.stringify(calls);
      expect(dumped).not.toContain(created.code);
      expect(dumped).not.toContain(claimed.token);
      expect(create.mock.calls[0][0].data.codeHash).toBe(sha256(created.code));
      expect(tx.driverDevice.create.mock.calls[0][0].data.tokenHash).toBe(sha256(claimed.token));
    } finally {
      spies.forEach((spy) => spy.mockRestore());
      jest.useRealTimers();
    }
  });
});

describe('DriverInvitesService (AUTH-09 realtime)', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv, DRIVER_INVITE_TTL_HOURS: '24', WEB_PUBLIC_URL: 'https://app.petroute.test' };
  });
  afterAll(() => { process.env = originalEnv; });

  function makeRealtime() {
    return {
      emitToRole: jest.fn().mockReturnValue({ eventId: 'evt-1' }),
      disconnectDriverDevice: jest.fn(),
    };
  }

  it('emits driver.device.changed to reception after a successful claim', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    const tx = {
      invite: {
        findUnique: jest.fn().mockResolvedValue({ id: 'inv-1', shopId: 's1', codeHash: sha256('code-1'), label: 'Moto', expiresAt: new Date('2026-12-22T12:00:00.000Z'), usedAt: null, canceledAt: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      driverDevice: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'dev-1', shopId: data.shopId, label: data.label, platform: data.platform, deviceId: data.deviceId, createdAt: now })),
      },
    };
    const realtime = makeRealtime();
    const service = new DriverInvitesService({ $transaction: jest.fn(async (fn: any) => fn(tx)) } as any, realtime as any);

    const result = await service.claim({ code: 'code-1', platform: 'android', deviceId: 'device-abc' });

    expect(result.device.id).toBe('dev-1');
    expect(realtime.emitToRole).toHaveBeenCalledTimes(1);
    expect(realtime.emitToRole).toHaveBeenCalledWith('reception', 'driver.device.changed', { reason: 'claimed', deviceId: 'dev-1' }, 's1');
    expect(JSON.stringify(realtime.emitToRole.mock.calls)).not.toContain(result.token);
    expect(JSON.stringify(realtime.emitToRole.mock.calls)).not.toContain('code-1');
    expect(realtime.disconnectDriverDevice).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('emits driver.device.changed and disconnects identified sockets on the first revoke', async () => {
    const existing = { id: 'd1', shopId: 's1', label: 'Cel', platform: 'android', deviceId: 'dev-1', lastSeenAt: null, revokedAt: null, createdAt: new Date('2026-12-21T11:00:00.000Z') };
    const tx = {
      driverDevice: { update: jest.fn().mockResolvedValue({ ...existing, revokedAt: new Date('2026-12-21T12:00:00.000Z') }) },
      pushDevice: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const realtime = makeRealtime();
    const service = new DriverInvitesService({
      driverDevice: { findFirst: jest.fn().mockResolvedValue(existing) },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    } as any, realtime as any);

    const result = await service.revokeDevice('s1', 'd1');

    expect(result.device.revokedAt).toBe('2026-12-21T12:00:00.000Z');
    expect(realtime.emitToRole).toHaveBeenCalledWith('reception', 'driver.device.changed', { reason: 'revoked', deviceId: 'd1' }, 's1');
    expect(realtime.disconnectDriverDevice).toHaveBeenCalledWith('d1');
  });

  it('does not emit or disconnect again when the device is already revoked', async () => {
    const existing = { id: 'd1', shopId: 's1', label: 'Cel', platform: 'android', deviceId: 'dev-1', lastSeenAt: null, revokedAt: new Date('2026-12-21T12:00:00.000Z'), createdAt: new Date('2026-12-21T11:00:00.000Z') };
    const realtime = makeRealtime();
    const prisma = { driverDevice: { findFirst: jest.fn().mockResolvedValue(existing) }, $transaction: jest.fn() };
    const service = new DriverInvitesService(prisma as any, realtime as any);

    const result = await service.revokeDevice('s1', 'd1');

    expect(result.device.revokedAt).toBe('2026-12-21T12:00:00.000Z');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(realtime.emitToRole).not.toHaveBeenCalled();
    expect(realtime.disconnectDriverDevice).not.toHaveBeenCalled();
  });
});
