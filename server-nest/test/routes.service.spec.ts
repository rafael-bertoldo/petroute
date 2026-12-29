import { GeocodeUnavailableError } from '../src/records/geocode-errors';
import { RoutesService } from '../src/routes/routes.service';
import { validateOptimizeRoute } from '../src/routes/routes.validation';
import { ShopService } from '../src/shop/shop.service';

type Row = {
  id: string;
  shopId: string;
  pickupStatus: string;
  returnStatus: string;
  latitude: number | null;
  longitude: number | null;
};

function row(id: string, overrides: Partial<Row> = {}): Row {
  return {
    id,
    shopId: 'shop-a',
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    latitude: -29.9,
    longitude: -51.2,
    ...overrides,
  };
}

const SHOP_WITH_COORDS = { address: 'Rua da Loja, 1', latitude: -30 as number | null, longitude: -51.2 as number | null };
const SHOP_WITHOUT_COORDS = { address: 'Rua da Loja, 1', latitude: null, longitude: null };

function setup(options: {
  rows?: Row[];
  shop?: { address: string | null; latitude: number | null; longitude: number | null };
  geocode?: jest.Mock;
} = {}) {
  const rows = options.rows ?? [row('near'), row('far', { latitude: -29.8 })];
  const shop = { ...(options.shop ?? SHOP_WITH_COORDS) };
  const prisma = {
    shop: {
      findUnique: jest.fn(async () => ({ ...shop })),
      updateMany: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(shop, data);
        return { count: 1 };
      }),
    },
    petRecord: {
      findMany: jest.fn(async ({ where }: { where: { shopId: string; id: { in: string[] } } }) =>
        rows.filter((item) => item.shopId === where.shopId && where.id.in.includes(item.id))),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const estimator = {
    geocodeAddress: options.geocode ?? jest.fn(async () => ({ latitude: -30, longitude: -51.2 })),
    estimate: jest.fn(),
  };
  const service = new RoutesService(prisma as any, new ShopService(prisma as any), estimator as any);
  return { service, prisma, estimator };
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

describe('validateOptimizeRoute', () => {
  it.each([
    ['missing stops', {}],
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

  it.each([null, [], 'text', 3, undefined])('rejects a non-object body (%p) with 400', (body) => {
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

describe('RoutesService.optimize', () => {
  it('returns the contract shape using saved shop coordinates without geocoding', async () => {
    const { service, prisma, estimator } = setup({
      rows: [row('far', { latitude: -29.8 }), row('nopin', { latitude: null, longitude: null }), row('near')],
    });

    const result = await service.optimize('shop-a', { stops: [pickup('far'), pickup('nopin'), pickup('near')] });

    expect(result).toEqual({
      distanceMetric: 'haversine_straight_line',
      distanceIsApproximate: true,
      totalDistanceKm: expect.any(Number),
      excludedFromTotalCount: 1,
      shop: { latitude: -30, longitude: -51.2 },
      orderedStops: [
        { recordId: 'near', kind: 'pickup', sequence: 1, hasCoordinates: true, latitude: -29.9, longitude: -51.2, excludedFromTotal: false },
        { recordId: 'far', kind: 'pickup', sequence: 2, hasCoordinates: true, latitude: -29.8, longitude: -51.2, excludedFromTotal: false },
        { recordId: 'nopin', kind: 'pickup', sequence: 3, hasCoordinates: false, latitude: null, longitude: null, excludedFromTotal: true },
      ],
    });
    expect(result.totalDistanceKm).toBeCloseTo(44.478, 2);
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
    expect(estimator.estimate).not.toHaveBeenCalled();
    expect(prisma.shop.updateMany).not.toHaveBeenCalled();
    expect(prisma.petRecord.update).not.toHaveBeenCalled();
    expect(prisma.petRecord.updateMany).not.toHaveBeenCalled();
  });

  it('loads unique record ids once, scoped to the actor shop', async () => {
    const { service, prisma } = setup({ rows: [row('a'), row('b', { pickupStatus: 'coletado' })] });

    await service.optimize('shop-a', { stops: [pickup('a'), giveBack('b')] });

    expect(prisma.petRecord.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.petRecord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { shopId: 'shop-a', id: { in: ['a', 'b'] } } }),
    );
  });

  it('rejects other-shop and missing ids together instead of omitting them', async () => {
    const { service } = setup({ rows: [row('mine'), row('theirs', { shopId: 'shop-b' })] });

    await expect(service.optimize('shop-a', { stops: [pickup('mine'), pickup('theirs'), pickup('ghost')] }))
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
    const run = service.optimize('shop-a', { stops: [{ recordId: 'a', kind }] });

    if (eligible) await expect(run).resolves.toMatchObject({ orderedStops: [{ recordId: 'a', kind }] });
    else await expect(run).rejects.toMatchObject(fieldError('stops', /Status do cadastro/));
  });

  it('geocodes the shop address once, persists it, and reuses it afterwards', async () => {
    const { service, prisma, estimator } = setup({ shop: SHOP_WITHOUT_COORDS });

    const first = await service.optimize('shop-a', { stops: [pickup('near')] });
    await service.optimize('shop-a', { stops: [pickup('near')] });

    expect(first.shop).toEqual({ latitude: -30, longitude: -51.2 });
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

    await expect(service.optimize('shop-a', { stops: [pickup('near')] })).rejects.toMatchObject(
      fieldError('shopAddress', 'Informe e salve o endereço da loja com localização no mapa antes de otimizar.'),
    );
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
  });

  it.each([
    ['finds nothing', jest.fn(async () => null)],
    ['is unavailable', jest.fn(async () => { throw new GeocodeUnavailableError('timeout'); })],
  ])('rejects with fields.shopAddress and persists nothing when the map %s', async (_label, geocode) => {
    const { service, prisma, estimator } = setup({ shop: SHOP_WITHOUT_COORDS, geocode });

    await expect(service.optimize('shop-a', { stops: [pickup('near')] }))
      .rejects.toMatchObject(fieldError('shopAddress', /localização no mapa/));
    expect(prisma.shop.updateMany).not.toHaveBeenCalled();

    // Negative cache: a second optimize must not hit Nominatim again within the TTL.
    await expect(service.optimize('shop-a', { stops: [pickup('near')] }))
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

    const first = service.optimize('shop-a', { stops: [pickup('near')] });
    const second = service.optimize('shop-a', { stops: [pickup('near')] });
    for (let i = 0; i < 20 && estimator.geocodeAddress.mock.calls.length === 0; i += 1) {
      await Promise.resolve();
    }
    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
    releases!({ latitude: -30, longitude: -51.2 });
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
  });
});
