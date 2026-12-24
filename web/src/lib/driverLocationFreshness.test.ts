import { describe, expect, it } from 'vitest';
import { isNewerDriverLocation, locationTimeMs } from './driverLocationFreshness';

describe('driverLocationFreshness', () => {
  it('prefers GPS timestamp over updatedAt', () => {
    expect(
      locationTimeMs({
        timestamp: '2026-12-24T12:00:00.000Z',
        updatedAt: '2026-12-24T12:00:05.000Z',
      }),
    ).toBe(Date.parse('2026-12-24T12:00:00.000Z'));
  });

  it('falls back to updatedAt when timestamp is missing', () => {
    expect(
      locationTimeMs({
        timestamp: '',
        updatedAt: '2026-12-24T12:00:05.000Z',
      }),
    ).toBe(Date.parse('2026-12-24T12:00:05.000Z'));
  });

  it('treats a later GPS fix as newer', () => {
    const prev = { timestamp: '2026-12-24T12:00:00.000Z', updatedAt: '2026-12-24T12:00:01.000Z' };
    const next = { timestamp: '2026-12-24T12:00:10.000Z', updatedAt: '2026-12-24T12:00:11.000Z' };
    expect(isNewerDriverLocation(next, prev)).toBe(true);
    expect(isNewerDriverLocation(prev, next)).toBe(false);
    expect(isNewerDriverLocation(prev, prev)).toBe(false);
  });

  it('accepts the first location when previous is null', () => {
    expect(
      isNewerDriverLocation(
        { timestamp: '2026-12-24T12:00:00.000Z', updatedAt: '2026-12-24T12:00:00.000Z' },
        null,
      ),
    ).toBe(true);
    expect(isNewerDriverLocation(null, null)).toBe(false);
  });
});
