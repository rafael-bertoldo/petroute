import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import type { Actor } from '../auth/auth.types';
import { CurrentActor } from '../auth/current-actor.decorator';
import { RouteMetricsAuthGuard } from './route-metrics-auth.guard';
import { RoutesService } from './routes.service';

/** Apart from RoutesController because drivers may read metrics but never optimize or reorder. */
@Controller('api/routes')
@UseGuards(RouteMetricsAuthGuard)
export class RouteMetricsController {
  constructor(private readonly routes: RoutesService) {}

  @Get('metrics')
  @Header('Cache-Control', 'no-store')
  async metrics(@CurrentActor() actor?: Actor) {
    return this.routes.metrics(actor!.shopId, actor!.id);
  }
}
