import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RolesGuard } from '../auth/roles.guard';
import { RealtimeModule } from '../realtime/realtime.module';
import { RouteMetricsAuthGuard } from './route-metrics-auth.guard';
import { RouteMetricsController } from './route-metrics.controller';
import { RoutePlanService } from './route-plan.service';
import { RoutesController } from './routes.controller';
import { RoutesService } from './routes.service';
import { StreetRoutingService } from './street-routing.service';
import { TomTomUsageService } from './tomtom-usage.service';

@Module({
  imports: [AuthModule, RealtimeModule],
  controllers: [RoutesController, RouteMetricsController],
  providers: [RoutesService, RoutePlanService, StreetRoutingService, TomTomUsageService, RolesGuard, RouteMetricsAuthGuard],
  exports: [RoutePlanService],
})
export class RoutesModule {}
