import { validateCreate, validateDetails, validateState, validateStatus } from '../src/records/validation';
import { ValidationException } from '../src/common/errors';

describe('contract validation', () => {
  it('trims valid create input', () => {
    expect(validateCreate({ tutor: ' Maria ', address: ' Rua A ', pets: [' Rex '], pickupDate: '2026-12-03', pickupTime: '14:30', observations: ' Cobrir ', paymentStatus: 'pendente', outstandingAmount: 25 })).toEqual({ tutor: 'Maria', address: 'Rua A', cep: null, pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: 'Cobrir', paymentStatus: 'pendente', outstandingAmount: 25, deliveryFeeAmount: undefined });
  });

  it('accepts explicit delivery fee override on create', () => {
    expect(validateCreate({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', paymentStatus: 'pago', deliveryFeeAmount: 18.5 })).toMatchObject({ deliveryFeeAmount: 18.5 });
  });

  it('accepts null delivery fee on create', () => {
    expect(validateCreate({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', paymentStatus: 'pago', deliveryFeeAmount: null })).toMatchObject({ deliveryFeeAmount: null });
  });

  it('rejects negative delivery fee on create', () => {
    expect.assertions(1);
    try {
      validateCreate({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', paymentStatus: 'pago', deliveryFeeAmount: -1 });
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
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
    expect(validateDetails({ address: ' Rua Nova ', pets: [' Rex ', ' Mimi '], observations: ' Cobrir ', paymentStatus: 'pendente', outstandingAmount: 12.5, deliveryFeeAmount: 20, pickupDate: '2026-12-10', pickupTime: '15:45' })).toEqual({ address: 'Rua Nova', pets: ['Rex', 'Mimi'], observations: 'Cobrir', paymentStatus: 'pendente', outstandingAmount: 12.5, deliveryFeeAmount: 20, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '15:45' });
  });

  it('clears outstanding amount for paid detail edits', () => {
    expect(validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 15, pickupDate: '2026-12-10', pickupTime: '09:00' })).toEqual({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', outstandingAmount: null, deliveryFeeAmount: 15, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '09:00' });
  });

  it('accepts indo_para_banho detail edits', () => {
    expect(validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'indo_para_banho', deliveryFeeAmount: null, pickupDate: '2026-12-10', pickupTime: '18:30' })).toEqual({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'indo_para_banho', outstandingAmount: null, deliveryFeeAmount: null, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '18:30' });
  });

  it('rejects outstanding amount for paid detail edits', () => {
    expect.assertions(1);
    try { validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paid: true, outstandingAmount: 10, deliveryFeeAmount: 15, pickupDate: '2026-12-10', pickupTime: '10:00' }); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('rejects unpaid detail edits without a positive outstanding amount', () => {
    expect.assertions(1);
    try { validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paid: false, outstandingAmount: 0, deliveryFeeAmount: 15, pickupDate: '2026-12-10', pickupTime: '10:00' }); } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('rejects missing delivery fee on detail edits', () => {
    expect.assertions(1);
    try {
      validateDetails({ address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', pickupDate: '2026-12-10', pickupTime: '10:00' });
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationException);
    }
  });

  it('rejects missing or invalid pickupDate on detail edits', () => {
    const cases = [
      { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 10, pickupTime: '10:00' },
      { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 10, pickupDate: '10-12-2026', pickupTime: '10:00' },
      { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 10, pickupDate: '2026-02-31', pickupTime: '10:00' },
    ];

    for (const body of cases) {
      try {
        validateDetails(body);
        throw new Error('should have failed');
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationException);
        const response = (error as ValidationException).getResponse() as any;
        expect(response.error.fields.pickupDate).toBe('Informe uma data válida no formato AAAA-MM-DD.');
        expect(response.error.message).toBe('Não foi possível atualizar os detalhes.');
      }
    }
  });

  it('rejects missing or invalid pickupTime on detail edits', () => {
    const cases = [
      { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 10, pickupDate: '2026-12-10' },
      { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 10, pickupDate: '2026-12-10', pickupTime: '9:30' },
      { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 10, pickupDate: '2026-12-10', pickupTime: '24:00' },
      { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', deliveryFeeAmount: 10, pickupDate: '2026-12-10', pickupTime: '14:3' },
    ];

    for (const body of cases) {
      try {
        validateDetails(body);
        throw new Error('should have failed');
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationException);
        const response = (error as ValidationException).getResponse() as any;
        expect(response.error.fields.pickupTime).toBe('Informe um horário válido no formato HH:mm.');
        expect(response.error.message).toBe('Não foi possível atualizar os detalhes.');
      }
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

  describe('cep', () => {
    const createBase = {
      tutor: 'Ana',
      address: 'Rua A',
      pets: ['Rex'],
      pickupDate: '2026-12-03',
      pickupTime: '14:30',
      paymentStatus: 'pago' as const,
    };

    it('accepts create with valid cep and without cep', () => {
      expect(validateCreate({ ...createBase, cep: '90000000' })).toMatchObject({ cep: '90000000' });
      expect(validateCreate(createBase)).toMatchObject({ cep: null });
      expect(validateCreate({ ...createBase, cep: null })).toMatchObject({ cep: null });
    });

    it('rejects invalid cep on create', () => {
      expect.assertions(2);
      try {
        validateCreate({ ...createBase, cep: '90000-000' });
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationException);
        const response = (error as ValidationException).getResponse() as { error: { fields: { cep: string } } };
        expect(response.error.fields.cep).toBe('Informe um CEP válido com 8 dígitos.');
      }
    });

    const detailsBase = {
      address: 'Rua Nova',
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago' as const,
      deliveryFeeAmount: 10,
      pickupDate: '2026-12-10',
      pickupTime: '10:00',
    };

    it('omits cep on details when not sent', () => {
      expect(validateDetails(detailsBase)).not.toHaveProperty('cep');
    });

    it('accepts set and clear cep on details', () => {
      expect(validateDetails({ ...detailsBase, cep: '91220000' })).toMatchObject({ cep: '91220000' });
      expect(validateDetails({ ...detailsBase, cep: null })).toMatchObject({ cep: null });
    });

    it('rejects invalid cep on details', () => {
      expect.assertions(2);
      try {
        validateDetails({ ...detailsBase, cep: '123' });
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationException);
        const response = (error as ValidationException).getResponse() as { error: { fields: { cep: string } } };
        expect(response.error.fields.cep).toBe('Informe um CEP válido com 8 dígitos.');
      }
    });
  });
});
