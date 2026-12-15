import { Module } from '@nestjs/common';
import { RecordsController } from './records/records.controller';
import { RecordsService } from './records/records.service';
import { PickupEstimatorService } from './records/pickup-estimator.service';
import { RealtimeModule } from './realtime/realtime.module';
import { PushModule } from './push/push.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [PrismaModule, RealtimeModule, PushModule],
  controllers: [RecordsController],
  providers: [PickupEstimatorService, RecordsService],
})
export class AppModule {}
