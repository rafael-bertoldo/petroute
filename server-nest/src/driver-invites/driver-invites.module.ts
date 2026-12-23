import { Module } from '@nestjs/common';
import { DriverInvitesService } from './driver-invites.service';
import { DriverInvitesController } from './driver-invites.controller';
import { DriverDevicesController } from './driver-devices.controller';
import { DriverAuthController } from './driver-auth.controller';
import { DriverDeviceGuard } from '../auth/driver-device.guard';
import { RolesGuard } from '../auth/roles.guard';
import { RealtimeModule } from '../realtime/realtime.module';

@Module({
  imports: [RealtimeModule],
  controllers: [DriverInvitesController, DriverDevicesController, DriverAuthController],
  providers: [DriverInvitesService, DriverDeviceGuard, RolesGuard],
})
export class DriverInvitesModule {}
