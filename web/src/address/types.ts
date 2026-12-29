export type AddressFieldValues = {
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
};

export const EMPTY_ADDRESS_FIELDS: AddressFieldValues = {
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
};

export type ViaCepData = {
  logradouro: string;
  bairro: string;
  localidade: string;
  uf: string;
};

export type ViaCepLookupFailureReason = 'not_found' | 'timeout' | 'network' | 'malformed';

export type ViaCepFetchResult =
  | { ok: true; data: ViaCepData }
  | { ok: false; reason: ViaCepLookupFailureReason };