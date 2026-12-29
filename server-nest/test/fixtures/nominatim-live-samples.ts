/**
 * Captured Nominatim search hits (addressdetails=1) for unit fixtures.
 * Collected 2026-12-29 against live Nominatim; keep shapes close to real JSON.
 */

export const NOMINATIM_AGUIAS_ALVORADA = {
  lat: '-30.0356312',
  lon: '-51.0770730',
  display_name:
    'Rua Águias, Porto Verde, Algarve, Alvorada, Rio Grande do Sul, Região Sul, 94858-390, Brasil',
  address: {
    road: 'Rua Águias',
    neighbourhood: 'Porto Verde',
    suburb: 'Algarve',
    city_district: 'Alvorada',
    city: 'Alvorada',
    state: 'Rio Grande do Sul',
    postcode: '94858-390',
    country: 'Brasil',
    country_code: 'br',
  },
};

export const NOMINATIM_VINTE_QUATRO_POA = {
  lat: '-30.0251282',
  lon: '-51.2014566',
  display_name:
    'Rua 24 de Outubro, Moinhos de Vento, Porto Alegre, Rio Grande do Sul, Região Sul, 90510-002, Brasil',
  address: {
    road: 'Rua 24 de Outubro',
    suburb: 'Moinhos de Vento',
    city: 'Porto Alegre',
    municipality: 'Porto Alegre',
    state: 'Rio Grande do Sul',
    postcode: '90510-002',
    country: 'Brasil',
    country_code: 'br',
  },
};

export const NOMINATIM_ASSIS_BRASIL_POA = {
  lat: '-30.0022050',
  lon: '-51.1343675',
  display_name:
    'Avenida Assis Brasil, Sarandi, Porto Alegre, Rio Grande do Sul, Região Sul, 91110-000, Brasil',
  address: {
    road: 'Avenida Assis Brasil',
    suburb: 'Sarandi',
    city: 'Porto Alegre',
    municipality: 'Porto Alegre',
    state: 'Rio Grande do Sul',
    postcode: '91110-000',
    country: 'Brasil',
    country_code: 'br',
  },
};

export const NOMINATIM_INDEPENDENCIA_WRONG = {
  lat: '-30.03',
  lon: '-51.2',
  display_name: 'Rua Independência, Centro Histórico, Porto Alegre, Rio Grande do Sul, Brasil',
  address: {
    road: 'Rua Independência',
    suburb: 'Centro Histórico',
    city: 'Porto Alegre',
    state: 'Rio Grande do Sul',
    country: 'Brasil',
    country_code: 'br',
  },
};

/** Minimal hit without `address` (simulates forgetting addressdetails=1). */
export const NOMINATIM_HIT_WITHOUT_ADDRESS = {
  lat: '-30.0356312',
  lon: '-51.0770730',
  display_name:
    'Rua Águias, Porto Verde, Algarve, Alvorada, Rio Grande do Sul, Região Sul, 94858-390, Brasil',
};
