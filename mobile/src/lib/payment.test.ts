import {
  formatBrl,
  getPaymentLabel,
  resolvePaymentStatus,
} from './payment';

describe('formatBrl', () => {
  it('formats thousands with a dot and cents with a comma', () => {
    expect(formatBrl(1234.56)).toBe('R$ 1.234,56');
  });

  it('formats zero with two decimals', () => {
    expect(formatBrl(0)).toBe('R$ 0,00');
  });

  it('pads a single decimal to two decimals', () => {
    expect(formatBrl(12.5)).toBe('R$ 12,50');
  });

  it('groups more than one thousand', () => {
    expect(formatBrl(1234567.891)).toBe('R$ 1.234.567,89');
  });

  it('keeps the sign before the currency symbol', () => {
    expect(formatBrl(-12.5)).toBe('-R$ 12,50');
  });

  it('falls back to zero for non-finite values', () => {
    expect(formatBrl(Number.NaN)).toBe('R$ 0,00');
    expect(formatBrl(Number.POSITIVE_INFINITY)).toBe('R$ 0,00');
  });
});

describe('payment status resolution', () => {
  it('maps every explicit payment status to its label', () => {
    expect(getPaymentLabel({ paymentStatus: 'pago' })).toBe('Pago');
    expect(getPaymentLabel({ paymentStatus: 'pendente' })).toBe('Pendente');
    expect(getPaymentLabel({ paymentStatus: 'indo_para_banho' })).toBe(
      'Indo para banho',
    );
  });

  it('prefers the explicit status over paid', () => {
    expect(
      getPaymentLabel({ paymentStatus: 'indo_para_banho', paid: true }),
    ).toBe('Indo para banho');
  });

  it('falls back to paid when paymentStatus is missing', () => {
    expect(getPaymentLabel({ paid: true })).toBe('Pago');
    expect(resolvePaymentStatus({ paid: true })).toBe('pago');
  });

  it('falls back to pending when neither field is usable', () => {
    expect(getPaymentLabel({ paid: false })).toBe('Pendente');
    expect(getPaymentLabel({})).toBe('Pendente');
    expect(resolvePaymentStatus({ paymentStatus: null })).toBe('pendente');
  });
});
