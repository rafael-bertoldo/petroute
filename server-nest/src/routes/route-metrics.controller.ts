import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { AllowActors, AlwaysAuthenticate, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import type { Actor } from '../auth/auth.types';
import { CurrentActor } from '../auth/current-actor.decorator';
import { RoutesService } from './routes.service';

/** Apart from RoutesController because drivers may read metrics but never optimize or reorder. */
@Controller('api/routes')
@UseGuards(AuthEnforceGuard)
export class RouteMetricsController {
  constructor(private readonly routes: RoutesService) {}

  @Get('metrics')
  @AlwaysAuthenticate()
  @AllowActors('user', 'driver')
  @Header('Cache-Control', 'no-store')
  async metrics(@CurrentActor() actor?: Actor) {
    return this.routes.metrics(actor!.shopId, actor!.id);
  }
}
