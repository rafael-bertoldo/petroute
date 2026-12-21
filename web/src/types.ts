export type PaymentStatus = 'pago' | 'pendente' | 'indo_para_banho';

export type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';

export type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

export type ServiceStatus = 'em_servico';

export type PetRecord = {
  id: string;
  tutor: string;
  address: string;
  pets: string[];
  pickupDate: string;
  pickupTime: string;
  observations?: string | null;
  paid: boolean;
  paymentStatus?: PaymentStatus;
  outstandingAmount?: number | null;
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
};

export type AppState = {
  items: PetRecord[];
  returningToStore: boolean;
};

export type CreateRecordInput = {
  tutor: string;
  address: string;
  pets: string[];
  pickupDate: string;
  pickupTime: string;
  observations?: string;
  paid: boolean;
  paymentStatus: PaymentStatus;
  outstandingAmount?: number;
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
