import { GeocodeUnavailableError } from '../src/records/geocode-errors';
import { RoutePlanService } from '../src/routes/route-plan.service';
import { RoutesService } from '../src/routes/routes.service';
import { StreetRoutingService } from '../src/routes/street-routing.service';
import { TomTomUsageService } from '../src/routes/tomtom-usage.service';
import { validateOptimizeRoute, validateReorderRoute } from '../src/routes/routes.validation';
import { ShopService } from '../src/shop/shop.service';
import { createRouteDb, fakeRecord, fakeShop, NOW, type FakeRecord, type FakeShop } from './helpers/route-db';

const row = fakeRecord;

const SHOP_WITH_COORDS = fakeShop('shop-a');
const SHOP_WITHOUT_COORDS = fakeShop('shop-a', { latitude: null, longitude: null });

function setup(options: {
  rows?: FakeRecord[];
  shop?: FakeShop;
  geocode?: jest.Mock;
} = {}) {
  const db = createRouteDb({
    records: options.rows ?? [row('near'), row('far', { latitude: -29.8 })],
    shops: [{ ...(options.shop ?? SHOP_WITH_COORDS) }],
  });
  const prisma = db.prisma as never;
  const estimator = {
    geocodeAddress: options.geocode ?? jest.fn(async () => ({ latitude: -30, longitude: -51.2 })),
    estimate: jest.fn(),
  };
  const shop = new ShopService(prisma);
  const plans = new RoutePlanService(prisma);
  (plans as any).now = NOW;
  const realtime = { emitToRoles: jest.fn() };
  const routing = new StreetRoutingService(new TomTomUsageService(prisma));
  const service = new RoutesService(prisma, shop, estimator as never, plans, routing, realtime as never);
  return { service, prisma: db.prisma, estimator };
}

const pickup = (recordId: string) => ({ recordId, kind: 'pickup' as const });
const giveBack = (recordId: string) => ({ recordId, kind: 'return' as const });

function fieldError(field: string, message: string | RegExp) {
  return {
    status: 422,
    response: {
      error: {
        code: 'VALIDATION_ERROR',
        fields: {
          [field]: typeof message === 'string' ? message : expect.stringMatching(message),
        },
      },
    },
  };
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

const originalKey = process.env.TOMTOM_API_KEY;
beforeEach(() => delete process.env.TOMTOM_API_KEY);
afterAll(() => {
  if (originalKey !== undefined) process.env.TOMTOM_API_KEY = originalKey;
});

describe('validateOptimizeRoute', () => {
  it.each([
    ['null stops', { stops: null }],
    ['non-array stops', { stops: 'x' }],
    ['empty stops', { stops: [] }],
    ['51 stops', { stops: Array.from({ length: 51 }, (_, i) => pickup(`r${i}`)) }],
    ['non-object item', { stops: [null] }],
    ['blank recordId', { stops: [pickup('   ')] }],
    ['numeric recordId', { stops: [{ recordId: 1, kind: 'pickup' }] }],
    ['unknown kind', { stops: [{ recordId: 'a', kind: 'delivery' }] }],
    ['NUL in recordId', { stops: [pickup('a\u0000b')] }],
    ['oversized recordId', { stops: [pickup('x'.repeat(65))] }],
  ])('rejects %s with fields.stops', (_label, body) => {
    expect(thrownBy(() => validateOptimizeRoute(body))).toMatchObject(fieldError('stops', /.+/));
  });

  it.each([undefined, {}])('accepts an omitted body or stops (%p)', (body) => {
    expect(validateOptimizeRoute(body)).toEqual({});
  });

  it.each([null, [], 'text', 3])('rejects a non-object body (%p) with 400', (body) => {
    expect(thrownBy(() => validateOptimizeRoute(body))).toMatchObject({
      status: 400,
      response: { error: { code: 'BAD_REQUEST' } },
    });
  });

  it('rejects a duplicated (recordId, kind) pair with the contract message', () => {
    expect(thrownBy(() => validateOptimizeRoute({ stops: [pickup('a'), pickup('a')] })))
      .toMatchObject(fieldError('stops', 'Parada duplicada na lista.'));
  });

  it('accepts 50 stops, the same record with two kinds, and drops unknown fields', () => {
    expect(validateOptimizeRoute({ stops: Array.from({ length: 50 }, (_, i) => pickup(`r${i}`)) }).stops)
      .toHaveLength(50);
    expect(validateOptimizeRoute({ shopId: 'evil', stops: [{ ...pickup('a'), extra: 1 }, giveBack('a')] }))
      .toEqual({ stops: [pickup('a'), giveBack('a')] });
  });
});

describe('validateReorderRoute', () => {
  it('requires a body', () => {
    expect(thrownBy(() => validateReorderRoute(undefined))).toMatchObject({ status: 400 });
  });

  it.each([
    ['missing stops', {}],
    ['non-object item', { stops: [null] }],
    ['unknown kind', { stops: [{ recordId: 'a', kind: 'delivery' }] }],
  ])('rejects %s with fields.stops', (_label, body) => {
    expect(thrownBy(() => validateReorderRoute(body))).toMatchObject(fieldError('stops', /.+/));
  });

  it('defaults source to manual and accepts optimized', () => {
    expect(validateReorderRoute({ stops: [] })).toEqual({ source: 'manual', expectedVersion: undefined, stops: [] });
    expect(validateReorderRoute({ source: 'optimized', expectedVersion: 3, stops: [pickup('a')] }))
      .toEqual({ source: 'optimized', expectedVersion: 3, stops: [pickup('a')] });
  });

  it.each(['auto', null, 1])('rejects source %p', (source) => {
    expect(thrownBy(() => validateReorderRoute({ source, stops: [] }))).toMatchObject(fieldError('source', /.+/));
  });

  it.each(['3', 1.5, -1, {}])('rejects expectedVersion %p', (expectedVersion) => {
    expect(thrownBy(() => validateReorderRoute({ expectedVersion, stops: [] })))
      .toMatchObject(fieldError('expectedVersion', /.+/));
  });

  it('reports a repeated stop with the reorder contract message', () => {
    expect(thrownBy(() => validateReorderRoute({ stops: [pickup('a'), pickup('a')] })))
      .toMatchObject(fieldError('stops', 'A lista da rota mudou. Recarregue e tente de novo.'));
  });
});

describe('RoutesService.optimize', () => {
  it('returns the fallback contract shape using saved shop coordinates without geocoding', async () => {
    const { service, prisma, estimator } = setup({
      rows: [row('far', { latitude: -29.8 }), row('nopin', { latitude: null, longitude: null }), row('near')],
    });

    const result = await service.optimize('shop-a', 'user-a', { stops: [pickup('far'), pickup('nopin'), pickup('near')] });

    expect(result).toEqual({
      method: 'haversine_straight_line',
      orderChosenBy: 'distance',
      distanceMetric: 'haversine_straight_line',
      distanceIsApproximate: true,
      trafficAffects: 'time_only',
      totalDistanceKm: expect.any(Number),
      totalDurationMin: null,
      excludedFromTotalCount: 1,
      orderedStops: [
        { recordId: 'near', kind: 'pickup', sequence: 1, hasCoordinates: true, excludedFromTotal: false },
        { recordId: 'far', kind: 'pickup', sequence: 2, hasCoordinates: true, excludedFromTotal: false },
        { recordId: 'nopin', kind: 'pickup', sequence: 3, hasCoordinates: false, excludedFromTotal: true },
      ],
    });
    expect(result.totalDistanceKm).toBeCloseTo(44.478, 2);
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
    expect(estimator.estimate).not.toHaveBeenCalled();
    expect(prisma.shop.updateMany).not.toHaveBeenCalled();
    expect(prisma.petRecord.updateMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('validates request stops with unique record ids, scoped to the actor shop', async () => {
    const { service, prisma } = setup({ rows: [row('a'), row('b', { pickupStatus: 'coletado' })] });

    await service.optimize('shop-a', 'user-a', { stops: [pickup('a'), giveBack('b')] });

    expect(prisma.petRecord.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { shopId: 'shop-a', id: { in: ['a', 'b'] } } }),
    );
  });

  it('rejects other-shop and missing ids together instead of omitting them', async () => {
    const { service } = setup({ rows: [row('mine'), row('theirs', { shopId: 'shop-b' })] });

    await expect(service.optimize('shop-a', 'user-a', { stops: [pickup('mine'), pickup('theirs'), pickup('ghost')] }))
      .rejects.toMatchObject(fieldError('stops', 'Cadastro não encontrado na loja. (theirs, ghost)'));
  });

  it.each([
    ['pickup', 'pendente', 'pendente', true],
    ['pickup', 'a_caminho', 'pendente', true],
    ['pickup', 'coletado', 'pendente', false],
    ['return', 'coletado', 'pendente', true],
    ['return', 'coletado', 'a_caminho', true],
    ['return', 'coletado', 'entregue', false],
    ['return', 'pendente', 'pendente', false],
    ['return', 'a_caminho', 'pendente', false],
  ] as const)('%s with pickup=%s return=%s is eligible: %s', async (kind, pickupStatus, returnStatus, eligible) => {
    const { service } = setup({ rows: [row('a', { pickupStatus, returnStatus })] });
    const run = service.optimize('shop-a', 'user-a', { stops: [{ recordId: 'a', kind }] });

    if (!eligible) await expect(run).rejects.toMatchObject(fieldError('stops', /Status do cadastro/));
    // Stage 3 accepts it, but a pet still in service (no ready mark) is not a route stop.
    else if (kind === 'return' && returnStatus === 'pendente') {
      await expect(run).rejects.toMatchObject(fieldError('stops', 'Não há paradas para otimizar.'));
    } else await expect(run).resolves.toMatchObject({ orderedStops: [{ recordId: 'a', kind }] });
  });

  it('geocodes the shop address once, persists it, and reuses it afterwards', async () => {
    const { service, prisma, estimator } = setup({ shop: SHOP_WITHOUT_COORDS });

    await service.optimize('shop-a', 'user-a', { stops: [pickup('near')] });
    await service.optimize('shop-a', 'user-a', { stops: [pickup('near')] });

    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
    expect(estimator.geocodeAddress).toHaveBeenCalledWith('Rua da Loja, 1');
    expect(prisma.shop.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.shop.updateMany).toHaveBeenCalledWith({
      where: { id: 'shop-a', address: 'Rua da Loja, 1' },
      data: { latitude: -30, longitude: -51.2, geocodedAt: expect.any(Date) },
    });
  });

  it.each([null, '   '])('rejects a shop without address (%p) even if stale coordinates exist', async (address) => {
    const { service, estimator } = setup({ shop: { ...SHOP_WITH_COORDS, address } });

    await expect(service.optimize('shop-a', 'user-a', { stops: [pickup('near')] })).rejects.toMatchObject(
      fieldError('shopAddress', 'Informe e salve o endereço da loja com localização no mapa antes de otimizar.'),
    );
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
  });

  it.each([
    ['finds nothing', jest.fn(async () => null)],
    ['is unavailable', jest.fn(async () => { throw new GeocodeUnavailableError('timeout'); })],
  ])('rejects with fields.shopAddress and persists nothing when the map %s', async (_label, geocode) => {
    const { service, prisma, estimator } = setup({ shop: SHOP_WITHOUT_COORDS, geocode });

    await expect(service.optimize('shop-a', 'user-a', { stops: [pickup('near')] }))
      .rejects.toMatchObject(fieldError('shopAddress', /localização no mapa/));
    expect(prisma.shop.updateMany).not.toHaveBeenCalled();

    // Negative cache: a second optimize must not hit Nominatim again within the TTL.
    await expect(service.optimize('shop-a', 'user-a', { stops: [pickup('near')] }))
      .rejects.toMatchObject(fieldError('shopAddress', /localização no mapa/));
    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
  });

  it('single-flights concurrent geocode attempts for the same shop without coords', async () => {
    let releases!: (value: { latitude: number; longitude: number }) => void;
    const barrier = new Promise<{ latitude: number; longitude: number }>((resolve) => {
      releases = resolve;
    });
    const geocode = jest.fn(() => barrier);
    const { service, estimator } = setup({ shop: SHOP_WITHOUT_COORDS, geocode });

    const first = service.optimize('shop-a', 'user-a', { stops: [pickup('near')] });
    const second = service.optimize('shop-a', 'user-a', { stops: [pickup('near')] });
    for (let i = 0; i < 20 && estimator.geocodeAddress.mock.calls.length === 0; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
    releases!({ latitude: -30, longitude: -51.2 });
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
  });
});
