import {
  MAX_LEGS_PER_REQUEST,
  chunkWalk,
  directedPairs,
  eulerianCircuit,
  matrixChunkCount,
  matrixLegCount,
  optimizeRequestBudget,
} from '../src/routes/eulerian-walk';

function pairKey(from: number, to: number): string {
  return `${from}->${to}`;
}

describe('eulerianCircuit', () => {
  it.each(Array.from({ length: 25 }, (_, i) => i + 2))(
    'covers every ordered pair once for n=%i, including chunk boundaries',
    (n) => {
      const walk = eulerianCircuit(n);
      const pairs = directedPairs(walk);
      expect(pairs).toHaveLength(n * (n - 1));
      expect(walk[0]).toBe(0);
      expect(walk[walk.length - 1]).toBe(walk[0]);

      const seen = new Set<string>();
      for (const [from, to] of pairs) {
        expect(from).not.toBe(to);
        const key = pairKey(from, to);
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
      for (let from = 0; from < n; from += 1) {
        for (let to = 0; to < n; to += 1) {
          if (from !== to) expect(seen.has(pairKey(from, to))).toBe(true);
        }
      }

      const chunks = chunkWalk(walk);
      expect(chunks.length).toBe(matrixChunkCount(n));
      const replayed: Array<[number, number]> = [];
      chunks.forEach((chunk, index) => {
        expect(chunk.length - 1).toBeLessThanOrEqual(MAX_LEGS_PER_REQUEST);
        expect(chunk.length).toBeGreaterThan(1);
        if (index > 0) expect(chunk[0]).toBe(chunks[index - 1][chunks[index - 1].length - 1]);
        replayed.push(...directedPairs(chunk));
      });
      expect(replayed).toEqual(pairs);
    },
  );
});

describe('optimizeRequestBudget', () => {
  it('counts matrix chunks plus up to two finals', () => {
    expect(optimizeRequestBudget(5)).toEqual({ matrix: 1, finalsMax: 2, totalMax: 3 });
    expect(optimizeRequestBudget(10)).toEqual({ matrix: 1, finalsMax: 2, totalMax: 3 });
    expect(optimizeRequestBudget(15)).toEqual({ matrix: 2, finalsMax: 2, totalMax: 4 });
    expect(optimizeRequestBudget(25)).toEqual({ matrix: 5, finalsMax: 2, totalMax: 7 });
    expect(optimizeRequestBudget(26)).toEqual({ matrix: 0, finalsMax: 1, totalMax: 1 });
  });

  it('splits 240 legs (15 stops) across a 151-leg boundary', () => {
    expect(matrixLegCount(16)).toBe(240);
    const chunks = chunkWalk(eulerianCircuit(16));
    expect(chunks).toHaveLength(2);
    expect(chunks[0].length - 1).toBe(MAX_LEGS_PER_REQUEST);
    expect(chunks[1].length - 1).toBe(240 - MAX_LEGS_PER_REQUEST);
    expect(chunks[1][0]).toBe(chunks[0][chunks[0].length - 1]);
  });
});
