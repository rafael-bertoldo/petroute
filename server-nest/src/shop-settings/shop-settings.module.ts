import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RolesGuard } from '../auth/roles.guard';
import { ShopSettingsController } from './shop-settings.controller';
import { ShopSettingsService } from './shop-settings.service';

@Module({
  imports: [AuthModule],
  controllers: [ShopSettingsController],
  providers: [ShopSettingsService, RolesGuard],
  exports: [ShopSettingsService],
})
export class ShopSettingsModule {}
