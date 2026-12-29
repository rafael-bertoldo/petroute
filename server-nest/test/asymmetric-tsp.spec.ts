import { directedTourCost, optimizeAsymmetricTour } from '../src/routes/asymmetric-tsp';

const noYield = async () => undefined;
const frozen = { now: () => 0, yieldFn: noYield, cpuMs: 10_000 };

describe('optimizeAsymmetricTour', () => {
  it('does not reverse a cheap directed segment', async () => {
    // 0 → 1 → 2 → 0 is cheap; the reverse 0 → 2 → 1 → 0 is expensive.
    const dist = [
      [0, 1, 50],
      [50, 0, 1],
      [1, 50, 0],
    ];

    const order = await optimizeAsymmetricTour(dist, frozen);

    expect(order).toEqual([1, 2]);
    expect(directedTourCost(order, dist)).toBe(3);
    expect(directedTourCost([2, 1], dist)).toBe(150);
  });

  it('relocates a stop when reversing cannot help', async () => {
    const dist = [
      [0, 10, 1, 10],
      [1, 0, 10, 10],
      [10, 10, 0, 1],
      [10, 1, 10, 0],
    ];

    const order = await optimizeAsymmetricTour(dist, frozen);

    expect(directedTourCost(order, dist)).toBe(4);
    expect(order).toEqual([2, 3, 1]);
  });
});
