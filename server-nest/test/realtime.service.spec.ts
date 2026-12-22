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
});
