export type DashboardDayMetrics = {
  date: string;
  weekdayLabel: string;
  isToday: boolean;
  petsCount: number;
  kmDriven: number;
  deliveryFeesTotal: number;
  petsMissingDistance: number;
  petsOutOfFeeRange: number;
  petsUnresolvedFee: number;
};

export type DashboardPeriodTotals = {
  petsCount: number;
  kmDriven: number;
  deliveryFeesTotal: number;
  petsMissingDistance: number;
  petsOutOfFeeRange: number;
  petsUnresolvedFee: number;
};

export type DashboardMetricsResponse = {
  timeZone: string;
  /** Week definition: Monday–Sunday inclusive in calendar YMD for the business timezone. */
  weekDefinition: 'monday_sunday';
  today: string;
  weekStart: string;
  weekEnd: string;
  hasDeliveryFeeTiers: boolean;
  /**
   * Distance used for km totals: round-trip estimate (2 × one-way `estimatedDistanceKm`),
   * matching the product's `estimatedRoundTripDistanceKm` exposure.
   */
  kmBasis: 'estimated_round_trip';
  /**
   * Historical: tier suggestions at registration still use one-way `estimatedDistanceKm`.
   * Dashboard tele totals sum the fee persisted on each `PetRecord.deliveryFeeAmount`
   * and never recompute from `delivery_fee_tiers`.
   */
  feeDistanceBasis: 'estimated_one_way';
  todayTotals: DashboardPeriodTotals;
  weekTotals: DashboardPeriodTotals;
  daily: DashboardDayMetrics[];
};
