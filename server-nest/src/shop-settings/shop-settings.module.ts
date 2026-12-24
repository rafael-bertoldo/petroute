import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RolesGuard } from '../auth/roles.guard';
import { PickupEstimatorService } from '../records/pickup-estimator.service';
import { ShopSettingsController } from './shop-settings.controller';
import { ShopSettingsService } from './shop-settings.service';

@Module({
  imports: [AuthModule],
  controllers: [ShopSettingsController],
  providers: [ShopSettingsService, PickupEstimatorService, RolesGuard],
  exports: [ShopSettingsService],
})
export class ShopSettingsModule {}
