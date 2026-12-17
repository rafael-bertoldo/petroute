import { useEffect, useState } from 'react';

import {
  getDriverLocationSharingStatus,
  subscribeDriverLocationSharingStatus,
  type DriverLocationSharingStatus,
} from '../location/driverLocationSharing';

export function useDriverLocationSharingStatus(): DriverLocationSharingStatus {
  const [status, setStatus] = useState<DriverLocationSharingStatus>(
    getDriverLocationSharingStatus(),
  );

  useEffect(() => {
    return subscribeDriverLocationSharingStatus(setStatus);
  }, []);

  return status;
}
