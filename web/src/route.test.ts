import { describe, expect, it } from 'vitest';
import {
  formatRouteTotals,
  moveStop,
  readOptimizeResponse,
  readRouteMetrics,
  readRoutePlan,
} from './route';

const plan = {
  routeDate: '2026-12-29',
  version: 3,
  source: 'optimized',
  updatedAt: '2026-12-29T17:00:00.000Z',
  origin: 'shop',
  stops: [
    {
      sequence: 1,
      recordId: 'a',
      kind: 'pickup',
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
