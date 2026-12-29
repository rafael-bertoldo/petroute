import { NominatimThrottle } from '../src/records/nominatim-throttle';
import { nominatimUserAgent } from '../src/records/pickup-estimator.service';

describe('NominatimThrottle', () => {
  it('serializes callers and spaces by minIntervalMs', async () => {
    let now = 1_000;
    const sleeps: number[] = [];
    const throttle = new NominatimThrottle(
      {
        now: () => now,
        sleep: async (ms) => {
          sleeps.push(ms);
          now += ms;
        },
      },
      1000,
    );

    const order: number[] = [];
    await Promise.all([
      throttle.waitTurn().then(() => order.push(1)),
      throttle.waitTurn().then(() => order.push(2)),
      throttle.waitTurn().then(() => order.push(3)),
    ]);

    expect(order).toEqual([1, 2, 3]);
    expect(sleeps).toEqual([1000, 1000]);
  });

  it('allows changing min interval for bulk jobs', async () => {
    const throttle = new NominatimThrottle({ now: () => 0, sleep: async () => undefined }, 1000);
    expect(throttle.getMinIntervalMs()).toBe(1000);
    throttle.setMinIntervalMs(15_000);
    expect(throttle.getMinIntervalMs()).toBe(15_000);
  });
});

describe('nominatimUserAgent', () => {
  const original = process.env.NOMINATIM_CONTACT_EMAIL;

  afterEach(() => {
    if (original === undefined) delete process.env.NOMINATIM_CONTACT_EMAIL;
    else process.env.NOMINATIM_CONTACT_EMAIL = original;
  });

  it('includes identifiable app name and optional contact', () => {
    delete process.env.NOMINATIM_CONTACT_EMAIL;
    expect(nominatimUserAgent()).toMatch(/^PetRoute\/1\.0/);
    expect(nominatimUserAgent()).toContain('github.com/rafael-bertoldo/petroute');

    process.env.NOMINATIM_CONTACT_EMAIL = 'ops@example.com';
    expect(nominatimUserAgent()).toContain('ops@example.com');
  });
});
