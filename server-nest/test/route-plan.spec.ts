import {
  eligibleStops,
  isPermutationOf,
  reconcileStops,
  stopKey,
  toRoutePlanWire,
  type PlanRecord,
  type PlanStop,
  type StopKey,
} from '../src/routes/route-plan';

const TODAY = '2026-12-29';
const READY = new Date('2026-12-29T12:00:00.000Z');

function record(id: string, overrides: Partial<PlanRecord> = {}): PlanRecord {
  return {
    id,
    pickupDate: new Date(`${TODAY}T00:00:00.000Z`),
    pickupTime: '10:00',
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    returnReadyAt: null,
    latitude: -29.9,
    longitude: -51.2,
    ...overrides,
  };
}

function stop(recordId: string, overrides: Partial<PlanStop> = {}): PlanStop {
  return { recordId, kind: 'pickup', pickupTime: '10:00', latitude: -29.9, longitude: -51.2, ...overrides };
}

const keys = (stops: StopKey[]) => stops.map(stopKey);
const pickup = (recordId: string): StopKey => ({ recordId, kind: 'pickup' });
const giveBack = (recordId: string): StopKey => ({ recordId, kind: 'return' });

describe('eligibleStops', () => {
  const yesterday = new Date('2026-12-28T00:00:00.000Z');

  it.each<[string, Partial<PlanRecord>, string[]]>([
    ['pickup pendente today', {}, ['pickup:a']],
    ['pickup a_caminho today', { pickupStatus: 'a_caminho' }, ['pickup:a']],
    ['pickup of another day', { pickupDate: yesterday }, []],
    ['collected, still em serviço', { pickupStatus: 'coletado' }, []],
    ['collected and ready', { pickupStatus: 'coletado', returnReadyAt: READY }, ['return:a']],
    ['return a_caminho without ready mark', { pickupStatus: 'coletado', returnStatus: 'a_caminho' }, ['return:a']],
    ['ready return of an earlier pickup day', { pickupDate: yesterday, pickupStatus: 'coletado', returnReadyAt: READY }, ['return:a']],
    ['completed', { pickupStatus: 'coletado', returnStatus: 'entregue', returnReadyAt: READY }, []],
  ])('%s', (_label, overrides, expected) => {
    expect(keys(eligibleStops([record('a', overrides)], TODAY))).toEqual(expected);
  });

  it('sorts by pickupTime, then recordId', () => {
    const records = [record('c', { pickupTime: '09:00' }), record('b'), record('a')];

    expect(keys(eligibleStops(records, TODAY))).toEqual(['pickup:c', 'pickup:a', 'pickup:b']);
  });
});

describe('reconcileStops', () => {
  it('keeps the saved order and reports no change when membership is the same', () => {
    const result = reconcileStops([pickup('b'), pickup('a')], [stop('a'), stop('b')]);

    expect(keys(result.stops)).toEqual(['pickup:b', 'pickup:a']);
    expect(result.changed).toBe(false);
  });

  it('drops ineligible stops and appends new ones at the end in stable order', () => {
    const result = reconcileStops(
      [pickup('c'), pickup('gone'), pickup('a')],
      [stop('z', { pickupTime: '08:00' }), stop('a'), stop('b', { pickupTime: '08:00' }), stop('c')],
    );

    expect(keys(result.stops)).toEqual(['pickup:c', 'pickup:a', 'pickup:b', 'pickup:z']);
    expect(result.changed).toBe(true);
  });

  it('appends the return visit instead of giving it the pickup slot', () => {
    const result = reconcileStops(
      [pickup('a'), pickup('b'), pickup('c')],
      [stop('a', { kind: 'return' }), stop('b'), stop('c')],
    );

    expect(keys(result.stops)).toEqual(['pickup:b', 'pickup:c', 'return:a']);
  });

  it('never loses or duplicates an eligible stop, even with a repeated saved key', () => {
    const eligible = ['a', 'b', 'c', 'd'].map((id) => stop(id));
    const saved = [pickup('d'), pickup('d'), giveBack('a'), pickup('b')];

    const result = reconcileStops(saved, eligible);

    expect(keys(result.stops)).toEqual(['pickup:d', 'pickup:b', 'pickup:a', 'pickup:c']);
    expect(result.changed).toBe(true);
  });
});

describe('isPermutationOf', () => {
  const eligible = [pickup('a'), giveBack('b')];

  it.each<[string, StopKey[], boolean]>([
    ['reordered', [giveBack('b'), pickup('a')], true],
    ['missing', [pickup('a')], false],
    ['extra', [pickup('a'), giveBack('b'), pickup('c')], false],
    ['duplicate', [pickup('a'), pickup('a')], false],
    ['wrong kind', [pickup('a'), pickup('b')], false],
  ])('%s', (_label, requested, expected) => {
    expect(isPermutationOf(requested, eligible)).toBe(expected);
  });
});

describe('toRoutePlanWire', () => {
  const plan = (stops: PlanStop[]) => ({
    routeDate: TODAY,
    version: 3,
    source: 'manual' as const,
    updatedAt: new Date('2026-12-29T17:00:00.000Z'),
    stops,
  });
  const nopin = (recordId: string) => stop(recordId, { latitude: null, longitude: null });

  it('carries the order only, with unlocated stops last', () => {
    expect(toRoutePlanWire(plan([nopin('x'), stop('far'), nopin('y'), stop('near')]))).toEqual({
      routeDate: TODAY,
      version: 3,
      source: 'manual',
      updatedAt: '2026-12-29T17:00:00.000Z',
      origin: 'shop',
      stops: [
        { sequence: 1, recordId: 'far', kind: 'pickup', pickupTime: '10:00', hasCoordinates: true, excludedFromTotal: false },
        { sequence: 2, recordId: 'near', kind: 'pickup', pickupTime: '10:00', hasCoordinates: true, excludedFromTotal: false },
        { sequence: 3, recordId: 'x', kind: 'pickup', pickupTime: '10:00', hasCoordinates: false, excludedFromTotal: true },
        { sequence: 4, recordId: 'y', kind: 'pickup', pickupTime: '10:00', hasCoordinates: false, excludedFromTotal: true },
      ],
    });
  });
});
