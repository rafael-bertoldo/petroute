/**
 * Deterministic closed-tour ordering (depot → stops → depot) over straight-line distances.
 *
 * Node convention shared by the helpers below: node 0 is the depot and node `i + 1` is
 * `stopsWithCoords[i]`. A tour "order" lists stop nodes only; the depot is implicit at both ends.
 */

export type GeoPoint = { latitude: number; longitude: number };

export type RouteStopKind = 'pickup' | 'return';

export type OptimizerStop = {
  id: string;
  kind: RouteStopKind;
  /** Position in the request; lower wins ties. */
  index: number;
  latitude: number | null;
  longitude: number | null;
};

export type OptimizeStopsResult = {
  orderedStops: OptimizerStop[];
  /** Closed tour among depot + located stops, 3 decimal places. */
  totalDistanceKm: number;
  excludedFromTotalCount: number;
};

type LocatedStop = OptimizerStop & GeoPoint;

export const TWO_OPT_MAX_ITERATIONS = 2000;

const EARTH_RADIUS_KM = 6371.0088;
/** Differences below this are float noise, not a shorter route. */
const EPSILON_KM = 1e-9;

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function buildDistanceMatrix(points: GeoPoint[]): number[][] {
  return points.map((from) => points.map((to) => haversineKm(from, to)));
}

export function tourDistanceKm(order: number[], distMatrix: number[][]): number {
  let total = 0;
  let previous = 0;
  for (const node of order) {
    total += distMatrix[previous][node];
    previous = node;
  }
  return order.length ? total + distMatrix[previous][0] : 0;
}

export function nearestNeighborOrder(
  depot: GeoPoint,
  stopsWithCoords: Array<GeoPoint & { index: number }>,
): number[] {
  const remaining = stopsWithCoords
    .map((stop, position) => ({ stop, node: position + 1 }))
    .sort((a, b) => a.stop.index - b.stop.index);
  const order: number[] = [];
  let current: GeoPoint = depot;

  while (remaining.length) {
    let best = 0;
    let bestDistance = haversineKm(current, remaining[0].stop);
    for (let i = 1; i < remaining.length; i += 1) {
      const distance = haversineKm(current, remaining[i].stop);
      if (distance < bestDistance - EPSILON_KM) {
        best = i;
        bestDistance = distance;
      }
    }
    const [next] = remaining.splice(best, 1);
    order.push(next.node);
    current = next.stop;
  }

  return order;
}

/** Reverses the first segment that shortens the tour; the matrix must be symmetric. */
function applyImprovingMove(tour: number[], distMatrix: number[][]): boolean {
  for (let i = 0; i < tour.length - 1; i += 1) {
    const before = i === 0 ? 0 : tour[i - 1];
    for (let j = i + 1; j < tour.length; j += 1) {
      const after = j === tour.length - 1 ? 0 : tour[j + 1];
      const delta =
        distMatrix[before][tour[j]] + distMatrix[tour[i]][after] -
        distMatrix[before][tour[i]] - distMatrix[tour[j]][after];
      if (delta < -EPSILON_KM) {
        for (let left = i, right = j; left < right; left += 1, right -= 1) {
          [tour[left], tour[right]] = [tour[right], tour[left]];
        }
        return true;
      }
    }
  }
  return false;
}

/** `maxIterations` caps the number of improving moves applied. */
export function twoOptImprove(
  order: number[],
  distMatrix: number[][],
  { maxIterations }: { maxIterations: number },
): number[] {
  const tour = [...order];
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    if (!applyImprovingMove(tour, distMatrix)) break;
  }
  return tour;
}

function hasCoordinates(stop: OptimizerStop): stop is LocatedStop {
  return Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude);
}

export function optimizeStops(input: { depot: GeoPoint; stops: OptimizerStop[] }): OptimizeStopsResult {
  const { depot } = input;
  const byIndex = [...input.stops].sort((a, b) => a.index - b.index);
  const located = byIndex.filter(hasCoordinates);
  const missing = byIndex.filter((stop) => !hasCoordinates(stop));

  const distMatrix = buildDistanceMatrix([depot, ...located]);
  const order = twoOptImprove(nearestNeighborOrder(depot, located), distMatrix, {
    maxIterations: TWO_OPT_MAX_ITERATIONS,
  });

  return {
    orderedStops: [...order.map((node) => located[node - 1]), ...missing],
    totalDistanceKm: Math.round(tourDistanceKm(order, distMatrix) * 1000) / 1000,
    excludedFromTotalCount: missing.length,
  };
}
