import { describe, expect, it } from 'vitest';
import { cepDigitsFromMasked, formatCepMask, maskCepInput, normalizeCepDigits } from './cep';

describe('cep mask', () => {
  it('normalizes and masks while typing', () => {
    expect(maskCepInput('9')).toBe('9');
    expect(maskCepInput('90000')).toBe('90000');
    expect(maskCepInput('900001')).toBe('90000-1');
    expect(maskCepInput('90000-000')).toBe('90000-000');
  });

  it('supports paste with punctuation', () => {
    expect(maskCepInput('90000-000')).toBe('90000-000');
    expect(normalizeCepDigits('90.000-000')).toBe('90000000');
    expect(formatCepMask('90000000')).toBe('90000-000');
    expect(cepDigitsFromMasked('90000-000')).toBe('90000000');
  });
});