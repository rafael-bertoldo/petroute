/**
 * Manual live smoke for PickupEstimatorService against Nominatim + OSRM.
 * NOT part of CI — run locally when validating geocode changes:
 *
 *   npx tsx server-nest/scripts/live-pickup-estimate-smoke.ts
 *
 * Uses synthetic / public street samples only. Rate-limits via the service
 * (≥1s between Nominatim calls). Origin is a neutral Porto Alegre example.
 */

import {
  PickupEstimatorService,
  parseDisplayAddress,
} from '../src/records/pickup-estimator.service';

const SHOP_ORIGIN = 'Rua Exemplo, 100 - Centro, Porto Alegre';

type Case = {
  label: string;
  address: string;
};

const CASES: Case[] = [
  { label: 'Águias 40', address: 'Rua Águias, 40 - Jardim Algarve, Alvorada' },
  { label: 'Getúlio Vargas 1000', address: 'Avenida Getúlio Vargas, 1000 - Bela Vista, Alvorada' },
  { label: 'Zero Hora 200', address: 'Rua Zero Hora, 200 - Bela Vista, Alvorada' },
  { label: 'Tiradentes 100', address: 'Rua Tiradentes, 100 - Bela Vista, Alvorada' },
  { label: 'Maringá 300', address: 'Rua Maringá, 300 - Bela Vista, Alvorada' },
  { label: 'São Paulo 150', address: 'Rua São Paulo, 150 - Bela Vista, Alvorada' },
  {
    label: 'Vinte e Quatro 500',
    address: 'Rua Vinte e Quatro de Outubro, 500 - Auxiliadora, Porto Alegre',
  },
  {
    label: 'Protásio Alves 1000',
    address: 'Avenida Protásio Alves, 1000 - Petrópolis, Porto Alegre',
  },
  {
    label: 'Dona Adda 787',
    address: 'Avenida Dona Adda Mascarenhas de Moraes, 787 - Passo das Pedras, Porto Alegre',
  },
  {
    label: 'Assis Brasil legacy',
    address: 'Av. Assis Brasil, 3000, Porto Alegre - RS, 91110-000',
  },
];

async function main() {
  const estimator = new PickupEstimatorService();
  const rows: Array<Record<string, string | number | null>> = [];

  console.log(`Origin: ${SHOP_ORIGIN}`);
  console.log('parseDisplayAddress kinds:');
  for (const c of CASES) {
    const parsed = parseDisplayAddress(c.address);
    console.log(`  - ${c.label}: ${parsed.kind}`);
  }
  console.log('');

  for (const c of CASES) {
    const started = Date.now();
    const geocode = await estimator.geocodeAddress(c.address);
    const estimate = await estimator.estimate(c.address, SHOP_ORIGIN, {
      destinationCoords: geocode ?? undefined,
    });
    const elapsedMs = Date.now() - started;
    rows.push({
      label: c.label,
      kind: parseDisplayAddress(c.address).kind,
      lat: geocode?.latitude ?? null,
      lon: geocode?.longitude ?? null,
      km: estimate.estimatedDistanceKm,
      provider: estimate.estimatedProvider,
      elapsedMs,
    });
    console.log(
      [
        c.label.padEnd(22),
        parseDisplayAddress(c.address).kind.padEnd(10),
        geocode
          ? `${geocode.latitude.toFixed(5)},${geocode.longitude.toFixed(5)}`
          : 'null'.padEnd(23),
        estimate.estimatedDistanceKm == null ? '—' : `${estimate.estimatedDistanceKm} km`,
        `${elapsedMs} ms`,
        estimate.estimatedProvider,
      ].join(' | '),
    );
  }

  console.log('\nJSON:');
  console.log(JSON.stringify(rows, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
