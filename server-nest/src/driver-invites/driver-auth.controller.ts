import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { DriverDeviceGuard, type AuthDriverDevice } from '../auth/driver-device.guard';
import { DriverInvitesService } from './driver-invites.service';

type DeviceRequest = Request & { driverDevice?: AuthDriverDevice };

@Controller('api/auth/driver')
export class DriverAuthController {
  constructor(private readonly invites: DriverInvitesService) {}

  @Post('claim')
  @HttpCode(HttpStatus.OK)
  async claim(@Body() body: unknown) {
    return this.invites.claim(body);
  }

  @Get('me')
  @UseGuards(DriverDeviceGuard)
  async me(@Req() req: DeviceRequest) {
    const device = req.driverDevice!;
    return {
      device: {
        id: device.id,
        shopId: device.shopId,
        label: device.label ?? null,
        platform: device.platform,
        deviceId: device.deviceId ?? null,
        lastSeenAt: device.lastSeenAt ? device.lastSeenAt.toISOString() : null,
        revokedAt: null,
      },
    };
  }
}
