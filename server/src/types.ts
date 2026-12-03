export type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';

export type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

export type PetRecord = {
  id: string;
  tutor: string;
  address: string;
  pets: string[];
  createdAt: string;
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
};

export type AppState = {
  items: PetRecord[];
  returningToStore: boolean;
};

export type CreateRecordInput = {
  tutor: string;
  address: string;
  pets: string[];
};
