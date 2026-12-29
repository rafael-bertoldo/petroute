import { RecordsService } from '../src/records/records.service';
import * as algorithm from '../src/routes/route-optimize.algorithm';
import { RoutePlanService } from '../src/routes/route-plan.service';
import { RoutesService } from '../src/routes/routes.service';
import { StreetRoutingService } from '../src/routes/street-routing.service';
import { TomTomUsageService } from '../src/routes/tomtom-usage.service';
import { ShopService } from '../src/shop/shop.service';
import { createRouteDb, fakeRecord, fakeShop, NOW, TODAY, type FakeRecord, type FakeShop } from './helpers/route-db';

const pickup = (recordId: string) => ({ recordId, kind: 'pickup' as const });
const giveBack = (recordId: string) => ({ recordId, kind: 'return' as const });

const manual = (stops: Array<ReturnType<typeof pickup | typeof giveBack>>, expectedVersion?: number) =>
  ({ source: 'manual' as const, expectedVersion, stops });

/** What reception sends when it confirms the suggestion for the three seeded pickups. */
const SUGGESTED = ['pickup:near', 'pickup:mid', 'pickup:far'];
const confirmSuggestion = (expectedVersion?: number) =>
  ({ source: 'optimized' as const, expectedVersion, stops: [pickup('near'), pickup('mid'), pickup('far')] });

const ROUTE_CHANGED = 'A lista da rota mudou. Recarregue e tente de novo.';
const CONFLICT = {
  status: 409,
  response: { error: { code: 'ROUTE_CONFLICT', message: 'A rota foi alterada em outra tela. Recarregue e tente de novo.' } },
};

const invalid = (field: string, message: unknown = expect.any(String)) => ({
  status: 422,
  response: { error: { code: 'VALIDATION_ERROR', fields: { [field]: message } } },
});

/** near is closer to the shop than mid, mid closer than far. */
const threePickups = () => [
  fakeRecord('far', { pickupTime: '09:00', latitude: -29.7 }),
  fakeRecord('near', { pickupTime: '10:00', latitude: -29.9 }),
  fakeRecord('mid', { pickupTime: '11:00', latitude: -29.8 }),
];

function setup(seed: { records?: FakeRecord[]; shops?: FakeShop[] } = {}) {
  const db = createRouteDb({ records: seed.records ?? threePickups(), shops: seed.shops });
  const prisma = db.prisma as never;
  const shop = new ShopService(prisma);
  const estimator = {
    geocodeAddress: jest.fn(async () => null),
    estimate: jest.fn(async () => ({
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedOriginAddress: null,
      estimatedProvider: 'unavailable' as const,
    })),
  };
  const realtime = { emitToRoles: jest.fn((..._args: any[]) => ({ eventId: 'evt' })) };
  const push = { sendToDrivers: jest.fn(async () => ({})) };
  const plans = new RoutePlanService(prisma);
  const routing = new StreetRoutingService(new TomTomUsageService(prisma));
  const fetchMock = jest.fn(async (..._args: any[]): Promise<Response> => {
    throw new Error('unexpected network call');
  });
  (routing as any).fetchImpl = fetchMock;
  const recordsService = new RecordsService(prisma, realtime as never, push as never, estimator as never, shop, plans);
  (plans as any).now = NOW;
  (recordsService as any).now = NOW;
  const routes = new RoutesService(prisma, shop, estimator as never, plans, routing, realtime as never);

  const read = async (shopId = 'shop-a') => (await recordsService.getState(shopId)).routePlan;
  const readOrder = async (shopId = 'shop-a') =>
    (await read(shopId))?.stops.map((stop) => `${stop.kind}:${stop.recordId}`);
  const routeEvents = () =>
    realtime.emitToRoles.mock.calls.filter((call) => (call[2] as { reason?: string }).reason === 'route');

  return { db, routes, plans, records: recordsService, estimator, realtime, fetchMock, read, readOrder, routeEvents };
}

const originalKey = process.env.TOMTOM_API_KEY;
beforeEach(() => delete process.env.TOMTOM_API_KEY);
afterAll(() => {
  if (originalKey !== undefined) process.env.TOMTOM_API_KEY = originalKey;
});
afterEach(() => jest.restoreAllMocks());

describe('optimize is a suggestion only', () => {
  const suggestedOrder = (response: { orderedStops: Array<{ kind: string; recordId: string }> }) =>
    response.orderedStops.map((stop) => `${stop.kind}:${stop.recordId}`);

  it('writes no plan, emits nothing and does not geocode', async () => {
    const { db, routes, read, realtime, estimator, fetchMock } = setup();

    const response = await routes.optimize('shop-a', 'user-a', {});

    expect(suggestedOrder(response)).toEqual(SUGGESTED);
    expect(response).toMatchObject({ method: 'haversine_straight_line', totalDurationMin: null });
    await expect(read()).resolves.toBeNull();
    expect(db.plans).toHaveLength(0);
    expect(db.stops).toHaveLength(0);
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
    expect(realtime.emitToRoles).not.toHaveBeenCalled();
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
    expect(estimator.estimate).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves the saved driver order unchanged', async () => {
    const { db, routes, readOrder, routeEvents } = setup();
    await routes.reorder('shop-a', manual([pickup('far'), pickup('mid'), pickup('near')]));
    const before = db.saved();

    const response = await routes.optimize('shop-a', 'user-a', {});

    expect(suggestedOrder(response)).toEqual(SUGGESTED);
    expect(db.saved()).toEqual(before);
    await expect(readOrder()).resolves.toEqual(before?.order);
    expect(routeEvents()).toHaveLength(1);
  });

  it('ignores request stops for membership', async () => {
    const { routes } = setup();

    const response = await routes.optimize('shop-a', 'user-a', { stops: [pickup('far')] });

    expect(suggestedOrder(response)).toEqual(SUGGESTED);
  });
});

describe('confirmed and manual order', () => {
  it('persists a confirmed suggestion so a reload keeps it, with order-only data', async () => {
    const { db, routes, read, readOrder } = setup();

    const { routePlan } = await routes.reorder('shop-a', confirmSuggestion());

    expect(routePlan).toEqual({
      routeDate: TODAY,
      version: 1,
      source: 'optimized',
      updatedAt: NOW().toISOString(),
      origin: 'shop',
      stops: [
        { sequence: 1, recordId: 'near', kind: 'pickup', pickupTime: '10:00', hasCoordinates: true, excludedFromTotal: false },
        { sequence: 2, recordId: 'mid', kind: 'pickup', pickupTime: '11:00', hasCoordinates: true, excludedFromTotal: false },
        { sequence: 3, recordId: 'far', kind: 'pickup', pickupTime: '09:00', hasCoordinates: true, excludedFromTotal: false },
      ],
    });
    expect(db.saved()).toEqual({ version: 1, source: 'optimized', order: SUGGESTED });
    await expect(readOrder()).resolves.toEqual(SUGGESTED);
    await expect(read()).resolves.toEqual(routePlan);
  });

  it('bumps the version on every save and keeps a single plan for the day', async () => {
    const { db, routes } = setup();

    await routes.reorder('shop-a', confirmSuggestion());
    const { routePlan } = await routes.reorder('shop-a', manual([pickup('mid'), pickup('near'), pickup('far')], 1));

    expect(routePlan).toMatchObject({ version: 2, source: 'manual' });
    expect(db.plans).toHaveLength(1);
    expect(db.saved()?.order).toEqual(['pickup:mid', 'pickup:near', 'pickup:far']);
  });

  it('never calls the map provider or the optimizer, even with a key configured', async () => {
    process.env.TOMTOM_API_KEY = 'test-key';
    const { db, routes, fetchMock, estimator } = setup({ shops: [fakeShop('shop-a', { latitude: null, longitude: null })] });
    const optimizer = jest.spyOn(algorithm, 'optimizeStops');

    await routes.reorder('shop-a', manual([pickup('mid'), pickup('near'), pickup('far')]));

    expect(db.saved()?.order).toEqual(['pickup:mid', 'pickup:near', 'pickup:far']);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(optimizer).not.toHaveBeenCalled();
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
  });

  it('starts a new day without a plan', async () => {
    const { routes, plans, read } = setup();
    await routes.reorder('shop-a', confirmSuggestion());

    (plans as any).now = () => new Date('2026-12-30T15:00:00.000Z');

    await expect(read()).resolves.toBeNull();
  });

  it('emits records.changed (route) to the shop only after the plan is committed, without km or min', async () => {
    const { db, routes, realtime } = setup();
    let savedAtEmit: unknown;
    realtime.emitToRoles.mockImplementation(() => {
      savedAtEmit = db.saved();
      return { eventId: 'evt' };
    });

    await routes.reorder('shop-a', confirmSuggestion());

    expect(realtime.emitToRoles).toHaveBeenCalledTimes(1);
    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'records.changed', { reason: 'route' }, 'shop-a');
    expect(savedAtEmit).toMatchObject({ version: 1 });
  });

  it.each([
    ['a missing stop', [pickup('near'), pickup('mid')]],
    ['an extra stop', [pickup('near'), pickup('mid'), pickup('far'), pickup('ghost')]],
    ['a repeated stop', [pickup('near'), pickup('mid'), pickup('mid')]],
    ['the wrong kind', [pickup('near'), pickup('mid'), giveBack('far')]],
  ])('rejects %s and leaves the order unchanged', async (_label, stops) => {
    const { db, routes, routeEvents } = setup();
    await routes.reorder('shop-a', confirmSuggestion());
    const before = db.saved();

    await expect(routes.reorder('shop-a', manual(stops))).rejects.toMatchObject(invalid('stops', ROUTE_CHANGED));

    expect(db.saved()).toEqual(before);
    expect(routeEvents()).toHaveLength(1);
  });
});

describe('reconciliation', () => {
  async function confirmed(seed?: Parameters<typeof setup>[0]) {
    const context = setup(seed);
    const eligible = await context.routes.optimize('shop-a', 'user-a', {});
    await context.routes.reorder('shop-a', {
      source: 'optimized',
      stops: eligible.orderedStops.map(({ recordId, kind }) => ({ recordId, kind })),
    });
    const optimizer = jest.spyOn(algorithm, 'optimizeStops');
    context.realtime.emitToRoles.mockClear();
    return { ...context, optimizer };
  }

  it('appends a newly created record at the end and persists it', async () => {
    const { db, records, readOrder, optimizer, routeEvents } = await confirmed();

    const created = await records.create(
      { tutor: 'Bia', address: 'Rua B, 2', pets: ['Mel'], pickupDate: new Date(`${TODAY}T00:00:00.000Z`), pickupTime: '07:00', paymentStatus: 'pago' } as never,
      'shop-a',
    );

    const expected = ['pickup:near', 'pickup:mid', 'pickup:far', `pickup:${created.id}`];
    await expect(readOrder()).resolves.toEqual(expected);
    expect(db.saved()).toEqual({ version: 1, source: 'optimized', order: expected });
    expect(optimizer).not.toHaveBeenCalled();
    expect(routeEvents()).toHaveLength(0);
  });

  it('keeps order and does not optimize on a status change that keeps membership', async () => {
    const { db, records, readOrder, optimizer } = await confirmed();
    const before = db.saved();
    db.prisma.$transaction.mockClear();

    await records.updateStatus('mid', { pickupStatus: 'a_caminho' }, 'shop-a');

    await expect(readOrder()).resolves.toEqual(before?.order);
    expect(db.saved()).toEqual(before);
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
    expect(optimizer).not.toHaveBeenCalled();
  });

  it('drops a completed record', async () => {
    const { db, records, readOrder, optimizer } = await confirmed({
      records: [...threePickups(), fakeRecord('back', { pickupStatus: 'coletado', returnStatus: 'a_caminho', latitude: -29.95 })],
    });

    await records.updateStatus('back', { returnStatus: 'entregue' }, 'shop-a');

    await expect(readOrder()).resolves.toEqual(['pickup:near', 'pickup:mid', 'pickup:far']);
    expect(db.saved()?.order).not.toContain('return:back');
    expect(optimizer).not.toHaveBeenCalled();
  });

  it('drops a deleted record', async () => {
    const { records, read, optimizer } = await confirmed();

    await records.delete('mid', 'shop-a');

    const plan = await read();
    expect(plan?.stops.map((stop) => [stop.sequence, stop.recordId])).toEqual([[1, 'near'], [2, 'far']]);
    expect(optimizer).not.toHaveBeenCalled();
  });

  it('drops the collected pickup and appends the return at the end once the pet is ready', async () => {
    const { db, records, readOrder, optimizer } = await confirmed();

    await records.updateStatus('near', { pickupStatus: 'a_caminho' }, 'shop-a');
    await records.updateStatus('near', { pickupStatus: 'coletado' }, 'shop-a');
    await expect(readOrder()).resolves.toEqual(['pickup:mid', 'pickup:far']);

    await records.notifyReturnReady('near', 'shop-a');

    await expect(readOrder()).resolves.toEqual(['pickup:mid', 'pickup:far', 'return:near']);
    expect(db.saved()?.source).toBe('optimized');
    expect(optimizer).not.toHaveBeenCalled();
  });

  it('does not give the return the pickup slot when nothing read the plan in between', async () => {
    const { records, readOrder } = await confirmed();

    await records.updateStatus('near', { pickupStatus: 'a_caminho' }, 'shop-a');
    await records.updateStatus('near', { pickupStatus: 'coletado' }, 'shop-a');
    await records.notifyReturnReady('near', 'shop-a');

    await expect(readOrder()).resolves.toEqual(['pickup:mid', 'pickup:far', 'return:near']);
  });
});

describe('optimize rejections leave the saved order unchanged', () => {
  async function reordered() {
    const context = setup();
    await context.routes.reorder('shop-a', manual([pickup('mid'), pickup('near'), pickup('far')]));
    context.realtime.emitToRoles.mockClear();
    return { ...context, before: context.db.saved() };
  }

  it('with no eligible stop', async () => {
    const { db, routes, before, routeEvents, estimator } = await reordered();
    db.records.forEach((record) => Object.assign(record, { pickupStatus: 'coletado' }));

    await expect(routes.optimize('shop-a', 'user-a', {}))
      .rejects.toMatchObject(invalid('stops', 'Não há paradas para otimizar.'));

    expect(db.saved()).toEqual(before);
    expect(routeEvents()).toHaveLength(0);
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
  });

  it('with more than 50 eligible stops', async () => {
    const { db, routes, before, routeEvents } = await reordered();
    for (let i = 0; i < 48; i += 1) db.records.push(fakeRecord(`extra-${i}`));

    await expect(routes.optimize('shop-a', 'user-a', {}))
      .rejects.toMatchObject(invalid('stops', 'Máximo de 50 paradas por rota.'));

    expect(db.saved()).toEqual(before);
    expect(routeEvents()).toHaveLength(0);
  });

  it('with a shop that cannot be located', async () => {
    const { db, routes, before, routeEvents } = await reordered();
    Object.assign(db.shops[0], { latitude: null, longitude: null });

    await expect(routes.optimize('shop-a', 'user-a', {})).rejects.toMatchObject(invalid('shopAddress'));

    expect(db.saved()).toEqual(before);
    expect(routeEvents()).toHaveLength(0);
  });
});

describe('concurrent writes', () => {
  async function outcome(writes: Array<Promise<unknown>>) {
    const settled = await Promise.allSettled(writes);
    return {
      fulfilled: settled.filter((item) => item.status === 'fulfilled').length,
      rejected: settled.flatMap((item) => (item.status === 'rejected' ? [item.reason] : [])),
    };
  }

  it('accepts one of two saves that expect the same version', async () => {
    const { db, routes, routeEvents } = setup();
    await routes.reorder('shop-a', confirmSuggestion());

    const result = await outcome([
      routes.reorder('shop-a', manual([pickup('far'), pickup('mid'), pickup('near')], 1)),
      routes.reorder('shop-a', manual([pickup('mid'), pickup('far'), pickup('near')], 1)),
    ]);

    expect(result.fulfilled).toBe(1);
    expect(result.rejected).toEqual([expect.objectContaining(CONFLICT)]);
    expect(db.saved()).toEqual({ version: 2, source: 'manual', order: ['pickup:far', 'pickup:mid', 'pickup:near'] });
    expect(routeEvents()).toHaveLength(2);
  });

  it('serializes the first writes of the day into one plan', async () => {
    const { db, routes } = setup();

    const result = await outcome([
      routes.reorder('shop-a', confirmSuggestion()),
      routes.reorder('shop-a', confirmSuggestion()),
    ]);

    expect(result.fulfilled).toBe(2);
    expect(db.plans).toHaveLength(1);
    expect(db.saved()?.version).toBe(2);
    expect(db.saved()?.order).toHaveLength(3);
  });

  it('does not overwrite a concurrent reorder while reconciling on read', async () => {
    const { db, routes, read } = setup();
    await routes.reorder('shop-a', confirmSuggestion());
    db.records.push(fakeRecord('late'));

    await Promise.all([
      read(),
      routes.reorder('shop-a', manual([pickup('late'), pickup('far'), pickup('mid'), pickup('near')])),
    ]);

    expect(db.saved()).toEqual({
      version: 2,
      source: 'manual',
      order: ['pickup:late', 'pickup:far', 'pickup:mid', 'pickup:near'],
    });
  });

  it('rejects expectedVersion when no plan exists yet', async () => {
    const { db, routes } = setup();

    await expect(routes.reorder('shop-a', confirmSuggestion(3))).rejects.toMatchObject(CONFLICT);
    expect(db.plans).toHaveLength(0);
  });

  it('reads again when a record is deleted during the write', async () => {
    const { db, routes } = setup();
    db.prisma.routePlanStop.createMany.mockImplementationOnce(async () => {
      throw Object.assign(new Error('fk'), { code: 'P2003' });
    });

    await expect(routes.reorder('shop-a', confirmSuggestion()))
      .resolves.toMatchObject({ routePlan: { source: 'optimized' } });
    expect(db.prisma.$transaction).toHaveBeenCalledTimes(2);
  });
});

describe('shop isolation', () => {
  const twoShops = () => [
    ...threePickups(),
    fakeRecord('other', { shopId: 'shop-b' }),
    fakeRecord('other-2', { shopId: 'shop-b' }),
  ];

  it('keeps one plan per shop and never mixes their stops', async () => {
    const { db, routes, readOrder, realtime } = setup({ records: twoShops() });

    await routes.reorder('shop-b', manual([pickup('other-2'), pickup('other')]));
    const shopB = db.saved('shop-b');
    await routes.reorder('shop-a', confirmSuggestion());
    await routes.reorder('shop-a', manual([pickup('far'), pickup('mid'), pickup('near')]));

    expect(db.saved('shop-b')).toEqual(shopB);
    expect(shopB?.order).toEqual(['pickup:other-2', 'pickup:other']);
    await expect(readOrder('shop-b')).resolves.toEqual(shopB?.order);
    expect(realtime.emitToRoles.mock.calls.map((call) => call[3])).toEqual(['shop-b', 'shop-a', 'shop-a']);
    await expect(routes.metrics('shop-b', 'user-b')).resolves.toMatchObject({
      stops: [{ recordId: 'other-2' }, { recordId: 'other' }],
    });
  });

  it('rejects another shop record in a reorder', async () => {
    const { db, routes } = setup({ records: twoShops() });

    await expect(
      routes.reorder('shop-a', manual([pickup('far'), pickup('mid'), pickup('near'), pickup('other')])),
    ).rejects.toMatchObject(invalid('stops', ROUTE_CHANGED));
    expect(db.plans).toHaveLength(0);
  });
});
