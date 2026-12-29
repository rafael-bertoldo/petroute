import { Global, Injectable, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { PickupEstimatorService } from '../records/pickup-estimator.service';
import {
  createPoolNominatimGate,
  sharedNominatimThrottle,
} from '../records/nominatim-throttle';

/** Attach cross-process Nominatim gate once Prisma is available. */
@Injectable()
class GeocodeThrottleBootstrap implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    const pool = typeof this.prisma.getPool === 'function' ? this.prisma.getPool() : null;
    if (!pool) return;
    sharedNominatimThrottle.setPgGate(createPoolNominatimGate(pool));
  }
}

/**
 * Single Nest provider for PickupEstimatorService so Auth / ShopSettings / Records
 * share one instance. Nominatim spacing uses sharedNominatimThrottle with a
 * Postgres advisory lock so API processes + backfill share one 1 req/s budget.
 */
@Global()
@Module({
  imports: [PrismaModule],
  providers: [PickupEstimatorService, GeocodeThrottleBootstrap],
  exports: [PickupEstimatorService],
})
export class GeocodeModule {}
