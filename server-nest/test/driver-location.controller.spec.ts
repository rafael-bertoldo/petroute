import { BadRequestException } from '@nestjs/common';
import { DriverLocationController } from '../src/driver-location/driver-location.controller';

describe('DriverLocationController', () => {
  const validBody = {
    lat: -30.03,
    lng: -51.23,
    timestamp: '2026-12-24T12:00:00.000Z',
  };

  function makeController(
    acceptUpdate = jest.fn().mockResolvedValue({
      accepted: true,
      invalid: false,
      tracking: true,
      location: null,
    }),
  ) {
    const locations = {
      getState: jest.fn().mockResolvedValue({ tracking: true, location: null }),
      acceptUpdate,
    };
    return {
      controller: new DriverLocationController(locations as never),
      locations,
    };
  }

  it('GET returns location state for the actor shop', async () => {
    const { controller, locations } = makeController();
    await expect(
      controller.getLocation({ type: 'user', id: 'u1', shopId: 'shop-1', role: 'reception' }),
    ).resolves.toEqual({ tracking: true, location: null });
    expect(locations.getState).toHaveBeenCalledWith('shop-1');
  });

  it('POST accepts a driver update and throttles by device id', async () => {
    const acceptUpdate = jest.fn().mockResolvedValue({
      accepted: true,
      invalid: false,
      tracking: true,
      location: null,
    });
    const { controller } = makeController(acceptUpdate);

    await expect(
      controller.postLocation(validBody, {
        type: 'driver',
        id: 'dev-row-1',
        shopId: 'shop-1',
        deviceId: 'device-abc',
        platform: 'android',
      }),
    ).resolves.toEqual({ accepted: true, tracking: true });

    expect(acceptUpdate).toHaveBeenCalledWith({
      shopId: 'shop-1',
      driverId: 'device-abc',
      socketId: 'http:dev-row-1',
      payload: validBody,
    });
  });

  it('POST rejects invalid payloads with VALIDATION_ERROR', async () => {
    const { controller } = makeController(
      jest.fn().mockResolvedValue({
        accepted: false,
        invalid: true,
        tracking: false,
        location: null,
      }),
    );

    await expect(
      controller.postLocation(
        { lat: 999 },
        {
          type: 'driver',
          id: 'dev-row-1',
          shopId: 'shop-1',
          deviceId: 'device-abc',
          platform: 'android',
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('POST forbids non-driver actors', async () => {
    const { controller, locations } = makeController();
    await expect(
      controller.postLocation(validBody, {
        type: 'user',
        id: 'u1',
        shopId: 'shop-1',
        role: 'reception',
      }),
    ).rejects.toMatchObject({
      response: { error: { code: 'FORBIDDEN' } },
    });
    expect(locations.acceptUpdate).not.toHaveBeenCalled();
  });
});
