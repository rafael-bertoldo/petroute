import { describe, expect, it } from 'vitest';
import {
  eligibleRouteStops,
  formatRouteTotals,
  moveStop,
  readOptimizeResponse,
  readRouteMetrics,
  readRoutePlan,
  routeMetricsKey,
} from './route';

const plan = {
  routeDate: '2026-12-29',
  version: 3,
  source: 'optimized' as const,
  updatedAt: '2026-12-29T17:00:00.000Z',
  origin: 'shop' as const,
  stops: [
    {
      sequence: 1,
      recordId: 'a',
      kind: 'pickup' as const,
      pickupTime: '14:30',
      hasCoordinates: true,
      excludedFromTotal: false,
    },
  ],
};

describe('readRoutePlan', () => {
  it('keeps a valid plan', () => {
    expect(readRoutePlan(plan)?.stops[0].recordId).toBe('a');
  });

  it('treats missing or malformed plans as null', () => {
    expect(readRoutePlan(undefined)).toBeNull();
    expect(readRoutePlan(null)).toBeNull();
    expect(readRoutePlan({ ...plan, stops: [{ recordId: 'a' }] })).toBeNull();
    expect(readRoutePlan({ ...plan, routeDate: 'hoje' })).toBeNull();
  });
});

describe('formatRouteTotals', () => {
  it('never mixes street time into a straight-line total', () => {
    expect(formatRouteTotals('tomtom_shortest', 18.4, 42)).toBe(
      '18,4 km pelas ruas, cerca de 42 min com o trânsito de agora',
    );
    expect(formatRouteTotals('tomtom_shortest', 18.4, null)).toBe('18,4 km pelas ruas');
    expect(formatRouteTotals('haversine_straight_line', 12.2, 40)).toBe('12,2 km em linha reta');
  });
});

describe('readOptimizeResponse', () => {
  it('requires a distance-chosen order', () => {
    expect(
      readOptimizeResponse({
        method: 'tomtom_shortest',
        orderChosenBy: 'traffic',
        distanceMetric: 'tomtom_road',
        totalDistanceKm: 1,
        totalDurationMin: 2,
        excludedFromTotalCount: 0,
        orderedStops: [],
      }),
    ).toBeNull();
  });
});

describe('readRouteMetrics', () => {
  it('accepts an empty payload when there is no plan', () => {
    expect(readRouteMetrics({ method: null, stops: [] })).toEqual({ method: null, stops: [] });
  });
});

describe('moveStop', () => {
  it('reorders without dropping items', () => {
    expect(moveStop(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('eligibleRouteStops', () => {
  const base = {
    pickupTime: '10:00',
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    returnReadyAt: null as string | null,
  };

  it('keeps today pickups and ready returns, ordered by scheduled time', () => {
    const stops = eligibleRouteStops(
      [
        { ...base, id: 'later', pickupDate: '2026-12-29', pickupTime: '11:00' },
        { ...base, id: 'in-service', pickupDate: '2026-12-29', pickupStatus: 'coletado' },
        { ...base, id: 'ready', pickupDate: '2026-12-28', pickupStatus: 'coletado', returnReadyAt: '2026-12-29T12:00:00.000Z' },
        { ...base, id: 'other-day', pickupDate: '2026-12-28' },
        { ...base, id: 'earlier', pickupDate: '2026-12-29', pickupTime: '09:00' },
      ],
      '2026-12-29',
    );
    expect(stops.map((stop) => `${stop.kind}:${stop.recordId}`)).toEqual([
      'pickup:earlier',
      'return:ready',
      'pickup:later',
    ]);
  });
});

describe('routeMetricsKey', () => {
  it('stays stable when only the object identity changes', () => {
    const a = routeMetricsKey(plan);
    const b = routeMetricsKey({ ...plan, stops: [...plan.stops] });
    expect(a).toBe(b);
    expect(routeMetricsKey({ ...plan, version: 4 })).not.toBe(a);
  });
});
