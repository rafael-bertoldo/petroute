import {
  buildDistanceMatrix,
  haversineKm,
  nearestNeighborOrder,
  optimizeStops,
  tourDistanceKm,
  TWO_OPT_MAX_ITERATIONS,
  twoOptImprove,
  type GeoPoint,
  type OptimizerStop,
} from '../src/routes/route-optimize.algorithm';

const DEPOT: GeoPoint = { latitude: -30, longitude: -51.2 };

function stop(index: number, latitude: number | null, longitude: number | null = -51.2): OptimizerStop {
  return { id: `s${index}`, kind: 'pickup', index, latitude, longitude };
}

/** mulberry32: small seeded PRNG so random cases are reproducible. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomStops(count: number, random: () => number, missingRate = 0): OptimizerStop[] {
  return Array.from({ length: count }, (_, index) => {
    if (random() < missingRate) return stop(index, null, null);
    return stop(index, -30 + (random() - 0.5) * 0.2, -51.2 + (random() - 0.5) * 0.2);
  });
}

function locatedPoints(stops: OptimizerStop[]) {
  return stops as Array<OptimizerStop & GeoPoint>;
}

function permutations(values: number[]): number[][] {
  if (values.length <= 1) return [values];
  return values.flatMap((value, i) =>
    permutations([...values.slice(0, i), ...values.slice(i + 1)]).map((rest) => [value, ...rest]),
  );
}

const ids = (stops: OptimizerStop[]) => stops.map((item) => item.id);

describe('haversineKm', () => {
  it('measures one degree of latitude and is symmetric and zero on itself', () => {
    const north = { latitude: -29, longitude: -51.2 };
    expect(haversineKm(DEPOT, north)).toBeCloseTo(111.195, 2);
    expect(haversineKm(north, DEPOT)).toBe(haversineKm(DEPOT, north));
    expect(haversineKm(DEPOT, DEPOT)).toBe(0);
  });
});

describe('twoOptImprove', () => {
  // Unit square: depot (0,0), 1=(0,1), 2=(1,1), 3=(1,0).
  const d = Math.SQRT2;
  const square = [
    [0, 1, d, 1],
    [1, 0, 1, d],
    [d, 1, 0, 1],
    [1, d, 1, 0],
  ];

  it('uncrosses a known small matrix into the perimeter order', () => {
    const order = twoOptImprove([2, 1, 3], square, { maxIterations: TWO_OPT_MAX_ITERATIONS });
    expect(order).toEqual([1, 2, 3]);
    expect(tourDistanceKm(order, square)).toBeCloseTo(4, 9);
  });

  it('respects the iteration cap and does not mutate the input', () => {
    const input = [2, 1, 3];
    expect(twoOptImprove(input, square, { maxIterations: 0 })).toEqual([2, 1, 3]);
    twoOptImprove(input, square, { maxIterations: 10 });
    expect(input).toEqual([2, 1, 3]);
  });

  it('never worsens the nearest-neighbor tour or an arbitrary starting tour', () => {
    const random = seededRandom(7);
    for (let run = 0; run < 200; run += 1) {
      const stops = locatedPoints(randomStops(1 + Math.floor(random() * 30), random));
      const matrix = buildDistanceMatrix([DEPOT, ...stops]);
      const starts = [nearestNeighborOrder(DEPOT, stops), stops.map((_, i) => i + 1)];
      for (const start of starts) {
        for (const maxIterations of [1, TWO_OPT_MAX_ITERATIONS]) {
          const improved = twoOptImprove(start, matrix, { maxIterations });
          expect(tourDistanceKm(improved, matrix)).toBeLessThanOrEqual(tourDistanceKm(start, matrix) + 1e-9);
          expect([...improved].sort((a, b) => a - b)).toEqual(stops.map((_, i) => i + 1));
        }
      }
    }
  });
});

describe('nearestNeighborOrder', () => {
  it('walks outward by proximity and returns depot-based node numbers', () => {
    const stops = locatedPoints([stop(0, -29.7), stop(1, -29.9), stop(2, -29.8)]);
    expect(nearestNeighborOrder(DEPOT, stops)).toEqual([2, 3, 1]);
  });

  it('breaks equidistant ties with the lower request index', () => {
    const east = { latitude: -30, longitude: -51.1 };
    const west = { latitude: -30, longitude: -51.3 };
    expect(nearestNeighborOrder(DEPOT, [{ ...east, index: 0 }, { ...west, index: 1 }])).toEqual([1, 2]);
    expect(nearestNeighborOrder(DEPOT, [{ ...west, index: 0 }, { ...east, index: 1 }])).toEqual([1, 2]);
    expect(nearestNeighborOrder(DEPOT, [{ ...east, index: 5 }, { ...west, index: 2 }])).toEqual([2, 1]);
  });
});

describe('optimizeStops', () => {
  it('returns an empty tour with zero distance when there are no stops', () => {
    expect(optimizeStops({ depot: DEPOT, stops: [] })).toEqual({
      orderedStops: [],
      totalDistanceKm: 0,
      excludedFromTotalCount: 0,
    });
  });

  it('keeps every stop in request order when none is located', () => {
    const result = optimizeStops({ depot: DEPOT, stops: [stop(0, null, null), stop(1, -30, null)] });
    expect(ids(result.orderedStops)).toEqual(['s0', 's1']);
    expect(result.totalDistanceKm).toBe(0);
    expect(result.excludedFromTotalCount).toBe(2);
  });

  it('counts the round trip for a single located stop, rounded to 3 decimals', () => {
    const only = stop(0, -29.9);
    const result = optimizeStops({ depot: DEPOT, stops: [only] });
    expect(result.totalDistanceKm).toBe(Math.round(2 * haversineKm(DEPOT, only as GeoPoint) * 1000) / 1000);
    expect(result.excludedFromTotalCount).toBe(0);
  });

  it('orders two located stops by proximity', () => {
    const result = optimizeStops({ depot: DEPOT, stops: [stop(0, -29.8), stop(1, -29.9)] });
    expect(ids(result.orderedStops)).toEqual(['s1', 's0']);
    expect(result.totalDistanceKm).toBeCloseTo(2 * haversineKm(DEPOT, { latitude: -29.8, longitude: -51.2 }), 3);
  });

  it('appends stops without coordinates at the end in request order, outside the total', () => {
    const stops = [stop(0, null, null), stop(1, -29.8), stop(2, null, null), stop(3, -29.9)];
    const result = optimizeStops({ depot: DEPOT, stops });
    const locatedOnly = optimizeStops({ depot: DEPOT, stops: [stops[1], stops[3]] });

    expect(ids(result.orderedStops)).toEqual(['s3', 's1', 's0', 's2']);
    expect(result.excludedFromTotalCount).toBe(2);
    expect(result.totalDistanceKm).toBe(locatedOnly.totalDistanceKm);
  });

  it('is deterministic for identical coordinates', () => {
    const stops = [stop(0, -29.9), stop(1, -29.9), stop(2, -29.9), stop(3, -29.9)];
    for (let run = 0; run < 3; run += 1) {
      expect(ids(optimizeStops({ depot: DEPOT, stops }).orderedStops)).toEqual(['s0', 's1', 's2', 's3']);
    }
  });

  it('outputs a permutation of the input for seeded random inputs, with the same result on repeat', () => {
    const random = seededRandom(1234);
    for (let run = 0; run < 300; run += 1) {
      const stops = randomStops(Math.floor(random() * 51), random, 0.2);
      const result = optimizeStops({ depot: DEPOT, stops });

      expect(result.orderedStops).toHaveLength(stops.length);
      expect(ids(result.orderedStops).sort()).toEqual(ids(stops).sort());
      expect(result.excludedFromTotalCount).toBe(stops.filter((item) => item.latitude === null).length);
      expect(optimizeStops({ depot: DEPOT, stops })).toEqual(result);
    }
  });

  describe('quality against brute force (n <= 8)', () => {
    function ratioToOptimal(count: number, seed: number): number {
      const stops = locatedPoints(randomStops(count, seededRandom(seed)));
      const matrix = buildDistanceMatrix([DEPOT, ...stops]);
      const optimal = Math.min(
        ...permutations(stops.map((_, i) => i + 1)).map((order) => tourDistanceKm(order, matrix)),
      );
      const result = optimizeStops({ depot: DEPOT, stops });
      const found = tourDistanceKm(result.orderedStops.map((item) => item.index + 1), matrix);
      return found / optimal;
    }

    it('is optimal for up to 3 stops, where 2-opt covers every tour', () => {
      for (const count of [1, 2, 3]) {
        for (let seed = 1; seed <= 200; seed += 1) {
          expect(ratioToOptimal(count, seed)).toBeCloseTo(1, 9);
        }
      }
    });

    // NN + 2-opt is a heuristic: a few random layouts land above 5%, so the bound is statistical.
    it('stays within 5% of optimal in at least 95% of 4 to 8 stop layouts, never beyond 12%', () => {
      const ratios: number[] = [];
      for (const count of [4, 5, 6, 7, 8]) {
        for (let seed = 1; seed <= 40; seed += 1) ratios.push(ratioToOptimal(count, seed * 100 + count));
      }
      const within = ratios.filter((ratio) => ratio <= 1.05).length;

      expect(within / ratios.length).toBeGreaterThanOrEqual(0.95);
      expect(Math.max(...ratios)).toBeLessThanOrEqual(1.12);
    }, 30000);
  });

  it.each([
    [15, 50],
    [50, 200],
  ])('optimizes %i stops in under %i ms', (count, budgetMs) => {
    const stops = randomStops(count, seededRandom(count));
    const startedAt = performance.now();
    optimizeStops({ depot: DEPOT, stops });
    expect(performance.now() - startedAt).toBeLessThan(budgetMs);
  });
});
