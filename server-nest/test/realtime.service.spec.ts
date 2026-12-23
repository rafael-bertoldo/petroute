import { RealtimeService } from '../src/realtime/realtime.service';

describe('RealtimeService rooms', () => {
  const originalEnforce = process.env.AUTH_ENFORCE;

  afterEach(() => {
    if (originalEnforce === undefined) delete process.env.AUTH_ENFORCE;
    else process.env.AUTH_ENFORCE = originalEnforce;
  });

  function bind(service: RealtimeService) {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    service.bindServer({ to } as never);
    return { to, emit };
  }

  it('emits to role rooms when AUTH_ENFORCE is false', () => {
    process.env.AUTH_ENFORCE = 'false';
    const service = new RealtimeService();
    const { to, emit } = bind(service);

    service.emitToRoles(['driver', 'reception'], 'pet.created', { recordId: 'r1' }, 'shop-a');

    expect(to).toHaveBeenCalledWith('role:driver');
    expect(to).toHaveBeenCalledWith('role:reception');
    expect(to).not.toHaveBeenCalledWith('shop:shop-a:driver');
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('emits only to shop rooms when AUTH_ENFORCE is true', () => {
    process.env.AUTH_ENFORCE = 'true';
    const service = new RealtimeService();
    const { to, emit } = bind(service);

    service.emitToRoles(['driver', 'reception'], 'records.changed', { reason: 'created', recordId: 'r1' }, 'shop-a');

    expect(to).toHaveBeenCalledWith('shop:shop-a:driver');
    expect(to).toHaveBeenCalledWith('shop:shop-a:reception');
    expect(to).not.toHaveBeenCalledWith('role:driver');
    expect(to).not.toHaveBeenCalledWith('shop:shop-b:driver');
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('skips emit when AUTH_ENFORCE is true and shop id is missing', () => {
    process.env.AUTH_ENFORCE = 'true';
    const service = new RealtimeService();
    const { to } = bind(service);
    const warn = jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);

    const envelope = service.emitToRoles(['driver', 'reception'], 'pet.created', { recordId: 'r1' });

    expect(to).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(`Realtime skipped emit event=pet.created eventId=${envelope.eventId}`);
    warn.mockRestore();
  });

  it('emits driver.device.changed only to reception rooms', () => {
    process.env.AUTH_ENFORCE = 'false';
    const service = new RealtimeService();
    const { to, emit } = bind(service);

    service.emitToRole('reception', 'driver.device.changed', { reason: 'claimed', deviceId: 'dev-1' }, 'shop-a');

    expect(to).toHaveBeenCalledWith('role:reception');
    expect(to).not.toHaveBeenCalledWith('role:driver');
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toBe('driver.device.changed');
    expect(emit.mock.calls[0][1].payload).toEqual({ reason: 'claimed', deviceId: 'dev-1' });
  });

  it('emits driver.device.changed only to the shop reception room when AUTH_ENFORCE is true', () => {
    process.env.AUTH_ENFORCE = 'true';
    const service = new RealtimeService();
    const { to } = bind(service);

    service.emitToRole('reception', 'driver.device.changed', { reason: 'revoked', deviceId: 'dev-1' }, 'shop-a');

    expect(to).toHaveBeenCalledWith('shop:shop-a:reception');
    expect(to).not.toHaveBeenCalledWith('shop:shop-a:driver');
    expect(to).not.toHaveBeenCalledWith('role:reception');
  });

  it('disconnects only sockets identified with the revoked driver device id', () => {
    const service = new RealtimeService();
    const identified = {
      data: { driverDeviceId: 'dev-1' },
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
    const otherDevice = {
      data: { driverDeviceId: 'dev-2' },
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
    const unidentified = {
      data: {},
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
    service.bindServer({
      sockets: { sockets: new Map([['a', identified], ['b', otherDevice], ['c', unidentified]]) },
    } as never);

    service.disconnectDriverDevice('dev-1');

    expect(identified.emit).toHaveBeenCalledWith('realtime.error', expect.objectContaining({
      event: 'realtime.error',
      payload: { code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' },
    }));
    expect(identified.disconnect).toHaveBeenCalledWith(true);
    expect(otherDevice.emit).not.toHaveBeenCalled();
    expect(otherDevice.disconnect).not.toHaveBeenCalled();
    expect(unidentified.emit).not.toHaveBeenCalled();
    expect(unidentified.disconnect).not.toHaveBeenCalled();
  });
});
