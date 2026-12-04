export type PaymentStatus = 'pago' | 'pendente' | 'indo_para_banho';

export type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';

export type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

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
  completed?: boolean;
  storeAddress?: string;
  estimateDistance?: string;
  estimateDuration?: string;
  estimatedDistance?: string;
  estimatedDuration?: string;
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
