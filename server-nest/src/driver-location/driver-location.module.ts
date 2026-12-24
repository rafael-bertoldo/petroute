import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { ShopModule } from '../shop/shop.module';
import { DriverLocationController } from './driver-location.controller';
import { DriverLocationGateway } from './driver-location.gateway';
import { DriverLocationService } from './driver-location.service';

@Module({
  imports: [RealtimeModule, ShopModule],
  controllers: [DriverLocationController],
  providers: [DriverLocationService, DriverLocationGateway],
  exports: [DriverLocationService],
})
export class DriverLocationModule {}
