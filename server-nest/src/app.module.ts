import { Module } from '@nestjs/common';
import { RecordsController } from './records/records.controller';
import { RecordsService } from './records/records.service';
import { PrismaService } from './prisma/prisma.service';
import { PickupEstimatorService } from './records/pickup-estimator.service';

@Module({
  controllers: [RecordsController],
  providers: [PrismaService, PickupEstimatorService, RecordsService],
})
export class AppModule {}
