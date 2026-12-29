export type PaymentStatus = 'pago' | 'pendente' | 'indo_para_banho';

export type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';

export type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

export type ServiceStatus = 'em_servico';

/** Derived map pin status (server). pending = retry-eligible; not_found = permanent miss. */
export type MapLocationStatus = 'located' | 'not_found' | 'pending';

export type PetRecord = {
  id: string;
  tutor: string;
  address: string;
  cep: string | null;
  pets: string[];
  pickupDate: string;
  pickupTime: string;
  observations?: string | null;
  paid: boolean;
  paymentStatus?: PaymentStatus;
  outstandingAmount?: number | null;
  /** Valor da tele (taxa de entrega) salvo neste card; independente das faixas da loja. */
  deliveryFeeAmount?: number | null;
  createdAt: string;
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
  serviceStatus?: ServiceStatus | null;
  completed?: boolean;
  estimatedDistanceKm?: number | null;
  estimatedDurationMin?: number | null;
  estimatedRoundTripDistanceKm?: number | null;
  estimatedRoundTripDurationMin?: number | null;
  estimatedOriginAddress?: string | null;
  estimatedProvider?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geocodedAt?: string | null;
  mapLocationStatus?: MapLocationStatus;
  /** ISO timestamp when reception marked pet ready for return (additive; mobile ignores). */
  returnReadyAt?: string | null;
};

export type DriverLocationSnapshot = {
  driverId: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
  heading: number | null;
  speedMps: number | null;
  timestamp: string;
  updatedAt: string;
};

export type DriverLocationState = {
  tracking: boolean;
  location: DriverLocationSnapshot | null;
};

export type AppState = {
  items: PetRecord[];
  returningToStore: boolean;
  /** Today's visit order when the server has a saved plan; omitted/null on older APIs. */
  routePlan?: import('./route').RoutePlan | null;
};

export type CreateRecordInput = {
  tutor: string;
  address: string;
  cep?: string | null;
  pets: string[];
  pickupDate: string;
  pickupTime: string;
  observations?: string;
  paid: boolean;
  paymentStatus: PaymentStatus;
  outstandingAmount?: number;
  /**
   * Valor da tele cobrado neste card.
   * Omitir para o servidor snapshotar a sugestão da tabela de faixas;
   * enviar número (ou null) para gravar override/customização da recepção.
   */
  deliveryFeeAmount?: number | null;
};

export type DeliveryFeeSuggestion = {
  address: string;
  estimatedDistanceKm: number | null;
  estimatedRoundTripDistanceKm: number | null;
  hasDeliveryFeeTiers: boolean;
  feeAmount: number | null;
  status:
    | 'matched'
    | 'below_minimum'
    | 'above_maximum'
    | 'no_tiers'
    | 'invalid_distance'
    | 'missing_shop_address';
  outOfConfiguredRange: boolean;
  lowestMinKm: number | null;
  highestMaxKm: number | null;
  createOmitsFeeUsesSuggestion: true;
};

export type AuthRole = 'admin' | 'reception';

export type AuthUser = {
  id: string;
  email: string;
  role: AuthRole;
  shopId: string;
};

export type LoginResponse = {
  accessToken: string;
  user: AuthUser;
};

export type DriverInviteStatus = 'pending' | 'used' | 'expired' | 'canceled';

export type DriverInvite = {
  id: string;
  label: string | null;
  status: DriverInviteStatus;
  expiresAt: string;
  usedAt: string | null;
  canceledAt: string | null;
  createdAt: string;
};

export type CreatedDriverInvite = Pick<
  DriverInvite,
  'id' | 'label' | 'expiresAt' | 'status' | 'createdAt'
>;

export type CreateDriverInviteResponse = {
  invite: CreatedDriverInvite;
  code: string;
  deepLink: string;
  webLink: string;
};

export type CancelDriverInviteResponse = {
  invite: Pick<DriverInvite, 'id' | 'status' | 'canceledAt'>;
};

export type DriverDevice = {
  id: string;
  label: string | null;
  platform: string;
  deviceId: string | null;
  lastSeenAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type RevokeDriverDeviceResponse = {
  device: DriverDevice;
};

export type DeliveryFeeTier = {
  id: string;
  minKm: number;
  maxKm: number;
  feeAmount: number;
  createdAt: string;
  updatedAt: string;
};

export type ShopSettings = {
  shop: {
    id: string;
    name: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    geocodedAt: string | null;
  };
  deliveryFeeTiers: DeliveryFeeTier[];
  deliveryFeeBoundaryRule: 'half_open_min_inclusive_max_exclusive';
  deliveryFeeResolutionPolicy: {
    belowLowestMinKm: 'use_lowest_tier_fee';
    insideBracket: 'half_open_except_highest_max_inclusive';
    aboveHighestMaxKm: 'out_of_configured_range_manual_fee';
  };
};

export type DeliveryFeeTierInput = {
  minKm: number;
  maxKm: number;
  feeAmount: number;
};

export type DashboardPeriodTotals = {
  petsCount: number;
  kmDriven: number;
  deliveryFeesTotal: number;
  petsMissingDistance: number;
  petsOutOfFeeRange: number;
  petsUnresolvedFee: number;
};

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

export type DashboardMetrics = {
  timeZone: string;
  weekDefinition: 'monday_sunday';
  today: string;
  weekStart: string;
  weekEnd: string;
  hasDeliveryFeeTiers: boolean;
  kmBasis: 'estimated_round_trip';
  feeDistanceBasis: 'estimated_one_way';
  todayTotals: DashboardPeriodTotals;
  weekTotals: DashboardPeriodTotals;
  daily: DashboardDayMetrics[];
};
