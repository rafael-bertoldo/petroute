import { formatRouteTotals, readRoutePlan, routeMetricsKey } from './route';

describe('readRoutePlan', () => {
  it('returns null for omitted or malformed plans so old servers keep working', () => {
    expect(readRoutePlan(undefined)).toBeNull();
    expect(readRoutePlan(null)).toBeNull();
    expect(readRoutePlan({ routeDate: 'hoje' })).toBeNull();
  });
});

describe('routeMetricsKey', () => {
  it('includes the stop list so a membership change refetches', () => {
    const plan = {
      routeDate: '2026-12-29',
      version: 1,
      source: 'manual' as const,
      updatedAt: '2026-12-29T17:00:00.000Z',
      origin: 'shop' as const,
      stops: [
        {
          sequence: 1,
          recordId: 'a',
          kind: 'pickup' as const,
          pickupTime: '10:00',
          hasCoordinates: true,
          excludedFromTotal: false,
        },
      ],
    };
    expect(routeMetricsKey(plan)).toBe(routeMetricsKey({ ...plan, stops: [...plan.stops] }));
    expect(routeMetricsKey({ ...plan, stops: [] })).not.toBe(routeMetricsKey(plan));
  });
});

describe('formatRouteTotals', () => {
  it('never mixes street time into a straight-line total', () => {
    expect(formatRouteTotals('tomtom_shortest', 18.4, 42)).toMatch(/pelas ruas/);
    expect(formatRouteTotals('haversine_straight_line', 12, 40)).toBe(
      `${(12).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km em linha reta`,
    );
  });
});
