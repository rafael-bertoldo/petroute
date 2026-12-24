import { saveDeviceToken } from '../auth/deviceToken';
import { postDriverLocation, postDriverLocationSafe } from './driverLocation';

describe('postDriverLocation', () => {
  const payload = {
    lat: -30.03,
    lng: -51.23,
    timestamp: '2026-12-24T12:00:00.000Z',
  };

  let previousFetch: typeof fetch;

  beforeEach(async () => {
    await saveDeviceToken('device-token-test');
    previousFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = previousFetch;
  });

  it('POSTs the GPS payload to /driver/location with the device bearer', async () => {
    const fetchImpl = jest.fn(
      async () =>
        new Response(JSON.stringify({ accepted: true, tracking: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    global.fetch = fetchImpl as typeof fetch;

    await expect(postDriverLocation(payload)).resolves.toEqual({
      accepted: true,
      tracking: true,
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining('/driver/location'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer device-token-test',
        }),
      }),
    );
  });

  it('postDriverLocationSafe swallows network failures', async () => {
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as typeof fetch;

    await expect(postDriverLocationSafe(payload)).resolves.toBe(false);
  });
});
