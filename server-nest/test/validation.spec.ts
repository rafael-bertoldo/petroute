import { validateCreate, validateDetails, validateState, validateStatus } from '../src/records/validation';
import { ValidationException } from '../src/common/errors';

describe('contract validation', () => {
  it('trims valid create input', () => {
    expect(validateCreate({ tutor: ' Maria ', address: ' Rua A ', pets: [' Rex '], pickupDate: '2026-12-03', pickupTime: '14:30', observations: ' Cobrir ', paymentStatus: 'pendente', outstandingAmount: 25 })).toEqual({ tutor: 'Maria', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: 'Cobrir', paymentStatus: 'pendente', outstandingAmount: 25 });
  });

  it('rejects unpaid records without a positive outstanding amount', () => {
    expect.assertions(1);
    try { validateCreate({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', paid: false, outstandingAmount: 0 }); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('rejects outstanding amount for paid records', () => {
    expect.assertions(1);
    try { validateCreate({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', paid: true, outstandingAmount: 10 }); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('trims and validates detail edits', () => {
    expect(validateDetails({ address: ' Rua Nova ', pets: [' Rex ', ' Mimi '], observations: ' Cobrir ', paymentStatus: 'pendente', outstandingAmount: 12.5 })).toEqual({ address: 'Rua Nova', pets: ['Rex', 'Mimi'], observations: 'Cobrir', paymentStatus: 'pendente', outstandingAmount: 12.5 });
  });

  it('clears outstanding amount for paid detail edits', () => {
    expect(validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago' })).toEqual({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', outstandingAmount: null });
  });

  it('accepts indo_para_banho detail edits', () => {
    expect(validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'indo_para_banho' })).toEqual({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'indo_para_banho', outstandingAmount: null });
  });

  it('rejects outstanding amount for paid detail edits', () => {
    expect.assertions(1);
    try { validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paid: true, outstandingAmount: 10 }); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('rejects unpaid detail edits without a positive outstanding amount', () => {
    expect.assertions(1);
    try { validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paid: false, outstandingAmount: 0 }); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('rejects invalid status with the contract field', () => {
    expect.assertions(1);
    try { validateStatus({ pickupStatus: 'invalid' }); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('rejects missing status fields', () => {
    expect.assertions(1);
    try { validateStatus({}); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('validates app state boolean', () => {
    expect(validateState({ returningToStore: true })).toBe(true);
  });
});
