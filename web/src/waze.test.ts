import { describe, expect, it } from 'vitest';
import { buildWazeUrl } from './waze';

describe('buildWazeUrl', () => {
  it('uses coordinates when both are finite', () => {
    expect(buildWazeUrl('Rua A, 1', { latitude: -30.03, longitude: -51.23 })).toBe(
      'https://waze.com/ul?ll=-30.03,-51.23&navigate=yes',
    );
  });

  it('falls back to the address when coordinates are missing', () => {
    expect(buildWazeUrl('Rua A, 1')).toBe('https://waze.com/ul?q=Rua%20A%2C%201');
    expect(buildWazeUrl('Rua A, 1', { latitude: Number.NaN, longitude: -51 })).toBe(
      'https://waze.com/ul?q=Rua%20A%2C%201',
    );
  });
});
