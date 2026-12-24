import { Controller, Get, UseGuards } from '@nestjs/common';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import type { Actor } from '../auth/auth.types';
import { CurrentActor } from '../auth/current-actor.decorator';
import { DriverLocationService } from './driver-location.service';

@Controller('api')
@UseGuards(AuthEnforceGuard)
export class DriverLocationController {
  constructor(private readonly locations: DriverLocationService) {}

  @Get('driver/location')
  @AllowActors('user', 'driver')
  async getLocation(@CurrentActor() actor?: Actor) {
    return this.locations.getState(actor?.shopId);
  }
}
