import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import type { Actor } from '../auth/auth.types';
import { CurrentActor } from '../auth/current-actor.decorator';
import { forbidden } from '../auth/roles.guard';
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

  /**
   * HTTP path for driver GPS updates when Socket.IO is unavailable
   * (app backgrounded / screen locked / navigating in Waze).
   * Reuses the same validation + tracking gates as `driver.location.update`.
   */
  @Post('driver/location')
  @AllowActors('driver')
  @HttpCode(HttpStatus.OK)
  async postLocation(@Body() body: unknown, @CurrentActor() actor?: Actor) {
    if (!actor || actor.type !== 'driver') forbidden();

    const result = await this.locations.acceptUpdate({
      shopId: actor.shopId,
      driverId: actor.deviceId ?? actor.id,
      socketId: `http:${actor.id}`,
      payload: body,
    });

    if (result.invalid) {
      throw new BadRequestException({
        error: { code: 'VALIDATION_ERROR', message: 'Localização inválida.' },
      });
    }

    return {
      accepted: result.accepted,
      tracking: result.tracking,
    };
  }
}
