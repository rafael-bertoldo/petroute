import { Global, Module } from '@nestjs/common';
import { PickupEstimatorService } from '../records/pickup-estimator.service';

/**
 * Single Nest provider for PickupEstimatorService so Auth / ShopSettings / Records
 * share one instance. Nominatim spacing is also gated by sharedNominatimThrottle.
 */
@Global()
@Module({
  providers: [PickupEstimatorService],
  exports: [PickupEstimatorService],
})
export class GeocodeModule {}
