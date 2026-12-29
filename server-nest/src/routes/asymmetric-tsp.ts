/**
 * Closed-tour search on a directed distance matrix (node 0 = depot).
 * Symmetric 2-opt deltas are wrong here: reversing a segment uses the opposite arcs.
 */

const EPSILON = 1e-9;

export function directedTourCost(order: number[], dist: number[][]): number {
  if (!order.length) return 0;
  let total = dist[0][order[0]];
  for (let i = 0; i < order.length - 1; i += 1) {
    total += dist[order[i]][order[i + 1]];
  }
  return total + dist[order[order.length - 1]][0];
}

function nearestNeighborFrom(start: number, dist: number[][]): number[] {
  const n = dist.length;
  const remaining = new Set<number>();
  for (let node = 1; node < n; node += 1) {
    if (node !== start) remaining.add(node);
  }
  const order = start === 0 ? [] : [start];
  let current = start;
  while (remaining.size) {
    let best = -1;
    let bestCost = Infinity;
    for (const node of remaining) {
      const cost = dist[current][node];
      if (cost < bestCost - EPSILON || (Math.abs(cost - bestCost) <= EPSILON && (best < 0 || node < best))) {
        best = node;
        bestCost = cost;
      }
    }
    remaining.delete(best);
    order.push(best);
    current = best;
  }
  return order;
}

function reverseSegment(tour: number[], left: number, right: number): number[] {
  const next = [...tour];
  for (; left < right; left += 1, right -= 1) {
    [next[left], next[right]] = [next[right], next[left]];
  }
  return next;
}

function relocateSegment(tour: number[], from: number, length: number, insertAt: number): number[] | null {
  const n = tour.length;
  const to = from + length;
  if (to > n) return null;
  if (insertAt >= from && insertAt <= to) return null;
  const segment = tour.slice(from, to);
  const rest = [...tour.slice(0, from), ...tour.slice(to)];
  const dest = insertAt > from ? insertAt - length : insertAt;
  if (dest < 0 || dest > rest.length) return null;
  return [...rest.slice(0, dest), ...segment, ...rest.slice(dest)];
}

type Clock = { now: () => number; yieldFn: () => Promise<void>; until: number };

async function maybeYield(clock: Clock, steps: { count: number }): Promise<boolean> {
  steps.count += 1;
  if (clock.now() >= clock.until) return false;
  if (steps.count % 32 === 0) await clock.yieldFn();
  return clock.now() < clock.until;
}

async function improve(tour: number[], dist: number[][], clock: Clock): Promise<number[]> {
  let best = [...tour];
  let bestCost = directedTourCost(best, dist);
  const steps = { count: 0 };
  let improved = true;

  while (improved) {
    improved = false;
    for (let i = 0; i < best.length; i += 1) {
      for (let j = i + 1; j < best.length; j += 1) {
        if (!(await maybeYield(clock, steps))) return best;
        const candidate = reverseSegment(best, i, j);
        const cost = directedTourCost(candidate, dist);
        if (cost < bestCost - EPSILON) {
          best = candidate;
          bestCost = cost;
          improved = true;
          i = best.length;
          break;
        }
      }
    }
    if (improved) continue;

    for (const length of [1, 2, 3]) {
      for (let from = 0; from < best.length; from += 1) {
        for (let insertAt = 0; insertAt <= best.length; insertAt += 1) {
          if (!(await maybeYield(clock, steps))) return best;
          const candidate = relocateSegment(best, from, length, insertAt);
          if (!candidate) continue;
          const cost = directedTourCost(candidate, dist);
          if (cost < bestCost - EPSILON) {
            best = candidate;
            bestCost = cost;
            improved = true;
            from = best.length;
            break;
          }
        }
      }
      if (improved) break;
    }
  }

  return best;
}

const DEFAULT_CPU_MS = 80;

/**
 * Deterministic multi-start: nearest neighbor from the depot and from each stop
 * in index order, then directed 2-opt + or-opt. Yields so location POSTs in this
 * process are not stalled. Returns stop nodes (1..n-1), depot implicit.
 */
export async function optimizeAsymmetricTour(
  dist: number[][],
  options: {
    now?: () => number;
    yieldFn?: () => Promise<void>;
    cpuMs?: number;
  } = {},
): Promise<number[]> {
  const n = dist.length;
  if (n <= 1) return [];
  if (n === 2) return [1];

  const now = options.now ?? (() => Date.now());
  const yieldFn = options.yieldFn ?? (() => new Promise<void>((resolve) => setImmediate(resolve)));
  const clock: Clock = { now, yieldFn, until: now() + (options.cpuMs ?? DEFAULT_CPU_MS) };

  let best: number[] = nearestNeighborFrom(0, dist);
  let bestCost = directedTourCost(best, dist);

  const starts = [0, ...Array.from({ length: n - 1 }, (_, i) => i + 1)];
  for (const start of starts) {
    if (now() >= clock.until) break;
    await yieldFn();
    const improved = await improve(nearestNeighborFrom(start, dist), dist, clock);
    const cost = directedTourCost(improved, dist);
    if (cost < bestCost - EPSILON) {
      best = improved;
      bestCost = cost;
    }
  }

  return best;
}

export function sameOrder(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((node, i) => node === b[i]);
}
