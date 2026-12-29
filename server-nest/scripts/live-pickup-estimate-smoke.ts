/**
 * Manual live smoke for PickupEstimatorService against Nominatim + OSRM.
 * NOT part of CI — run locally when validating geocode changes:
 *
 *   cd server-nest && npx ts-node --transpile-only scripts/live-pickup-estimate-smoke.ts
 *
 * Uses synthetic / public street samples only. Rate-limits via the service
 * (≥1s between Nominatim calls). Origin is a neutral Porto Alegre example.
 */

import {
  PickupEstimatorService,
  parseDisplayAddress,
} from '../src/records/pickup-estimator.service';

/** Real geocodable shop-area origin (matches owner distance baseline). */
const SHOP_ORIGIN =
  'Avenida Dona Adda Mascarenhas de Moraes, 787 - Passo das Pedras, Porto Alegre';

type Case = {
  label: string;
  address: string;
};

const CASES: Case[] = [
  { label: 'Águias 40', address: 'Rua Águias, 40 - Jardim Algarve, Alvorada' },
  // Neighborhoods from ViaCEP/OSM suburb when available; no-neighborhood fallback still applies.
  { label: 'Getúlio Vargas 1000', address: 'Avenida Getúlio Vargas, 1000 - Americana, Alvorada' },
  // OSM/ViaCEP name these as Avenida in Alvorada (Rua … returns empty / wrong city).
  { label: 'Zero Hora 200', address: 'Avenida Zero Hora, 200 - Algarve, Alvorada' },
  { label: 'Tiradentes 100', address: 'Avenida Tiradentes, 100 - Intersul, Alvorada' },
  { label: 'Maringá 300', address: 'Rua Maringá, 300 - Jardim Algarve, Alvorada' },
  { label: 'São Paulo 150', address: 'Rua São Paulo, 150 - Americana, Alvorada' },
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
  const originStarted = Date.now();
  const originCoords = await estimator.geocodeAddress(SHOP_ORIGIN);
  console.log(
    `Origin geocode: ${
      originCoords
        ? `${originCoords.latitude.toFixed(5)},${originCoords.longitude.toFixed(5)}`
        : 'FAILED'
    } (${Date.now() - originStarted} ms)`,
  );
  if (!originCoords) {
    throw new Error('Shop origin did not geocode; cannot measure distances.');
  }

  console.log('parseDisplayAddress kinds:');
  for (const c of CASES) {
    const parsed = parseDisplayAddress(c.address);
    console.log(`  - ${c.label}: ${parsed.kind}`);
  }
  console.log('');
  console.log(
    ['label'.padEnd(22), 'kind'.padEnd(10), 'resolved'.padEnd(23), 'km'.padEnd(8), 'ms', 'provider'].join(' | '),
  );

  for (const c of CASES) {
    const started = Date.now();
    const geocode = await estimator.geocodeAddress(c.address);
    const estimate = await estimator.estimate(c.address, SHOP_ORIGIN, {
      originCoords,
      destinationCoords: geocode ?? undefined,
    });
    const elapsedMs = Date.now() - started;
    const resolvedStreet =
      geocode == null
        ? null
        : parseDisplayAddress(c.address).kind === 'structured'
          ? (parseDisplayAddress(c.address) as { street: string }).street
          : c.address;
    rows.push({
      label: c.label,
      kind: parseDisplayAddress(c.address).kind,
      resolvedStreet,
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
        (estimate.estimatedDistanceKm == null ? '—' : String(estimate.estimatedDistanceKm)).padEnd(8),
        String(elapsedMs).padEnd(6),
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
