import { Module } from '@nestjs/common';
import { RecordsController } from './records/records.controller';
import { HealthController } from './health/health.controller';
import { RecordsService } from './records/records.service';
import { RealtimeModule } from './realtime/realtime.module';
import { PushModule } from './push/push.module';
import { PrismaModule } from './prisma/prisma.module';
import { ShopModule } from './shop/shop.module';
import { AuthModule } from './auth/auth.module';
import { DriverInvitesModule } from './driver-invites/driver-invites.module';
import { DriverLocationModule } from './driver-location/driver-location.module';
import { ShopSettingsModule } from './shop-settings/shop-settings.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { GeocodeModule } from './geocode/geocode.module';
import { RoutesModule } from './routes/routes.module';

@Module({
  imports: [
    PrismaModule,
    GeocodeModule,
    ShopModule,
    AuthModule,
    DriverInvitesModule,
    RealtimeModule,
    PushModule,
    DriverLocationModule,
    ShopSettingsModule,
    DashboardModule,
    RoutesModule,
  ],
  controllers: [RecordsController, HealthController],
  providers: [RecordsService],
})
export class AppModule {}
