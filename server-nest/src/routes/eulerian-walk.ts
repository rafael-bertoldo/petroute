/**
 * Closed Eulerian circuit of the complete directed graph on n labeled vertices
 * (every ordered pair i≠j exactly once), then split to TomTom's waypoint limit.
 *
 * Docs: at most 150 waypoints between origin and destination → 152 locations /
 * 151 legs per Calculate Route request. Consecutive chunks share the boundary
 * vertex so no directed pair is dropped.
 */

export const MAX_WAYPOINTS = 150;
/** origin + 150 waypoints + destination, minus 1. */
export const MAX_LEGS_PER_REQUEST = MAX_WAYPOINTS + 1;
/** Located stops above this skip the matrix and keep the straight-line order. */
export const STREET_MATRIX_MAX_STOPS = 25;

export function matrixLegCount(pointCount: number): number {
  return pointCount < 2 ? 0 : pointCount * (pointCount - 1);
}

export function matrixChunkCount(pointCount: number): number {
  const legs = matrixLegCount(pointCount);
  return legs === 0 ? 0 : Math.ceil(legs / MAX_LEGS_PER_REQUEST);
}

/** Max TomTom calls for one optimize click: matrix chunks + up to two finals. */
export function optimizeRequestBudget(locatedStopCount: number): {
  matrix: number;
  finalsMax: number;
  totalMax: number;
} {
  if (locatedStopCount > STREET_MATRIX_MAX_STOPS) {
    return { matrix: 0, finalsMax: 1, totalMax: 1 };
  }
  const matrix = matrixChunkCount(locatedStopCount + 1);
  return { matrix, finalsMax: 2, totalMax: matrix + 2 };
}

/**
 * Hierholzer, unused outgoing edges in increasing vertex order. Starts at 0.
 * Returns n(n−1)+1 vertex ids; consecutive pairs are the directed edges.
 */
export function eulerianCircuit(vertexCount: number): number[] {
  if (vertexCount < 2) return vertexCount === 1 ? [0] : [];

  const unused: number[][] = Array.from({ length: vertexCount }, (_, from) => {
    const outgoing: number[] = [];
    for (let to = vertexCount - 1; to >= 0; to -= 1) {
      if (to !== from) outgoing.push(to);
    }
    return outgoing;
  });

  const circuit: number[] = [];
  const stack = [0];
  while (stack.length) {
    const from = stack[stack.length - 1];
    const next = unused[from].pop();
    if (next === undefined) circuit.push(stack.pop()!);
    else stack.push(next);
  }
  circuit.reverse();
  return circuit;
}

/** Inclusive slices of `walk` with at most `maxLegs` hops, overlapping by one vertex. */
export function chunkWalk(walk: number[], maxLegs: number = MAX_LEGS_PER_REQUEST): number[][] {
  if (walk.length < 2) return [];
  const chunks: number[][] = [];
  let start = 0;
  while (start < walk.length - 1) {
    const end = Math.min(start + maxLegs, walk.length - 1);
    chunks.push(walk.slice(start, end + 1));
    start = end;
  }
  return chunks;
}

export function directedPairs(walk: number[]): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < walk.length - 1; i += 1) {
    pairs.push([walk[i], walk[i + 1]]);
  }
  return pairs;
}
