import { describe, expect, it } from 'vitest';
import { extractStreetName, findActiveSameStreetRecords } from './streetMatch';
import type { PetRecord } from './types';

const base: PetRecord = {
  id: 'r1',
  tutor: 'Ana',
  address: 'Rua das Flores, 10',
  cep: null,
  pets: ['Rex'],
  pickupDate: '2026-12-24',
  pickupTime: '14:30',
  paid: true,
  createdAt: '2026-12-20T12:00:00.000Z',
  pickupStatus: 'pendente',
  returnStatus: 'pendente',
};

describe('extractStreetName', () => {
  it('uses the text before the comma', () => {
    expect(extractStreetName('Rua das Flores, 10')).toBe('rua das flores');
  });

  it('uses the text before the first number when there is no comma', () => {
    expect(extractStreetName('Rua das Flores 200')).toBe('rua das flores');
  });

  it('ignores case, accents and extra spaces', () => {
    expect(extractStreetName('  RUA  DAS  FLÓRES,  10 ')).toBe('rua das flores');
  });
});

describe('findActiveSameStreetRecords', () => {
  it('matches the same street with a different number', () => {
    const matches = findActiveSameStreetRecords([base], 'Rua das Flores, 200', '2026-12-24');
    expect(matches).toHaveLength(1);
  });

  it('ignores collected, past and other-street records', () => {
    const records: PetRecord[] = [
      { ...base, id: 'collected', pickupStatus: 'coletado' },
      { ...base, id: 'past', pickupDate: '2026-12-20' },
      { ...base, id: 'other', address: 'Rua das Palmeiras, 10' },
      { ...base, id: 'future', pickupDate: '2026-12-26', pickupTime: '09:00' },
    ];

    expect(findActiveSameStreetRecords(records, 'Rua das Flores, 99', '2026-12-24').map((record) => record.id)).toEqual([
      'future',
    ]);
  });
});
