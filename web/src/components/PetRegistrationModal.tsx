import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, createRecord, type RecordField, type RecordFieldErrors } from '../api';
import type { CreateRecordInput, PaymentStatus, PetRecord } from '../types';

const SAVE_ERROR_MESSAGE = 'Não foi possível salvar o cadastro.';
const MAX_PETS = 20;

type PetRegistrationModalProps = {
  open: boolean;
  onClose: () => void;
  onCreated: (record: PetRecord) => void;
};

function validateInput(input: CreateRecordInput): RecordFieldErrors {
  const errors: RecordFieldErrors = {};

  if (!input.tutor) {
    errors.tutor = 'Informe o nome do tutor.';
  } else if (input.tutor.length > 120) {
    errors.tutor = 'Use até 120 caracteres.';
  }

  if (!input.address) {
    errors.address = 'Informe o endereço.';
  } else if (input.address.length > 240) {
    errors.address = 'Use até 240 caracteres.';
  }

  if (input.pets.length === 0 || input.pets.every((pet) => pet.length === 0)) {
    errors.pets = 'Informe ao menos 1 pet.';
  } else if (input.pets.length > 20) {
    errors.pets = 'Máximo de 20 pets.';
  } else if (input.pets.some((pet) => pet.length < 1 || pet.length > 80)) {
    errors.pets = 'Cada pet deve ter de 1 a 80 caracteres.';
  }

  if (!input.pickupDate) {
    errors.pickupDate = 'Informe a data da coleta.';
  }
  if (!input.pickupTime) {
    errors.pickupTime = 'Informe o horário da coleta.';
  }
  if (
    input.paymentStatus === 'pendente' &&
    (input.outstandingAmount === undefined ||
      !Number.isFinite(input.outstandingAmount) ||
      input.outstandingAmount <= 0)
  ) {
    errors.outstandingAmount = 'Informe um valor pendente positivo.';
  }

  return errors;
}

export default function PetRegistrationModal({
  open,
  onClose,
  onCreated,
}: PetRegistrationModalProps) {
  const [tutor, setTutor] = useState('');
  const [address, setAddress] = useState('');
  const [pets, setPets] = useState<string[]>(['']);
  const [pickupDate, setPickupDate] = useState('');
  const [pickupTime, setPickupTime] = useState('');
  const [observations, setObservations] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('pago');
  const [outstandingAmount, setOutstandingAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<RecordFieldErrors>({});

  const dialogRef = useRef<HTMLDivElement>(null);
  const tutorInputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(saving);
  savingRef.current = saving;

  function clearStatus(): void {
    setErrorMessage(null);
  }

  function clearFieldError(field: RecordField): void {
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function resetForm(): void {
    setTutor('');
    setAddress('');
    setPets(['']);
    setPickupDate('');
    setPickupTime('');
    setObservations('');
    setPaymentStatus('pago');
    setOutstandingAmount('');
    setFieldErrors({});
    setErrorMessage(null);
  }

  function handleClose(): void {
    if (saving) return;
    onClose();
  }

  function handleTutorChange(value: string): void {
    setTutor(value);
    clearFieldError('tutor');
    clearStatus();
  }

  function handleAddressChange(value: string): void {
    setAddress(value);
    clearFieldError('address');
    clearStatus();
  }

  function handlePetChange(index: number, value: string): void {
    setPets((current) => current.map((pet, petIndex) => (petIndex === index ? value : pet)));
    clearFieldError('pets');
    clearStatus();
  }

  function handleAddPet(): void {
    setPets((current) => (current.length >= MAX_PETS ? current : [...current, '']));
    clearFieldError('pets');
    clearStatus();
  }

  function handleRemovePet(index: number): void {
    setPets((current) => (current.length <= 1 ? current : current.filter((_, i) => i !== index)));
    clearFieldError('pets');
    clearStatus();
  }

  function handlePaymentStatusChange(value: PaymentStatus): void {
    setPaymentStatus(value);
    if (value !== 'pendente') setOutstandingAmount('');
    clearFieldError('paid');
    clearFieldError('paymentStatus');
    clearFieldError('outstandingAmount');
    clearStatus();
  }

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    tutorInputRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !savingRef.current) {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open, onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const input: CreateRecordInput = {
      tutor: tutor.trim(),
      address: address.trim(),
      pets: pets.map((pet) => pet.trim()),
      pickupDate,
      pickupTime,
      observations: observations.trim() || undefined,
      paid: paymentStatus === 'pago',
      paymentStatus,
      outstandingAmount: paymentStatus === 'pendente' ? Number(outstandingAmount) : undefined,
    };

    const localErrors = validateInput(input);
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setErrorMessage(SAVE_ERROR_MESSAGE);
      return;
    }

    setSaving(true);
    setFieldErrors({});
    setErrorMessage(null);

    try {
      const created = await createRecord(input);
      resetForm();
      onCreated(created);
      onClose();
    } catch (error) {
      setErrorMessage(SAVE_ERROR_MESSAGE);
      setFieldErrors(error instanceof ApiError ? error.fields : {});
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        className="modal-dialog"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pet-registration-title"
      >
        <div className="modal-header">
          <h2 className="modal-title" id="pet-registration-title">Novo cadastro</h2>
          <button
            type="button"
            className="modal-close-button"
            onClick={handleClose}
            disabled={saving}
            aria-label="Fechar cadastro"
            title="Fechar cadastro"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>

        <form className="record-form modal-form" onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label htmlFor="registration-tutor">Nome do tutor</label>
            <input
              ref={tutorInputRef}
              id="registration-tutor"
              name="tutor"
              type="text"
              value={tutor}
              onChange={(event) => handleTutorChange(event.target.value)}
              aria-invalid={Boolean(fieldErrors.tutor)}
              aria-describedby={fieldErrors.tutor ? 'registration-tutor-error' : undefined}
              disabled={saving}
            />
            {fieldErrors.tutor && (
              <span className="field-error" id="registration-tutor-error" role="alert">
                {fieldErrors.tutor}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="registration-address">Endereço</label>
            <input
              id="registration-address"
              name="address"
              type="text"
              value={address}
              onChange={(event) => handleAddressChange(event.target.value)}
              aria-invalid={Boolean(fieldErrors.address)}
              aria-describedby={fieldErrors.address ? 'registration-address-error' : undefined}
              disabled={saving}
            />
            {fieldErrors.address && (
              <span className="field-error" id="registration-address-error" role="alert">
                {fieldErrors.address}
              </span>
            )}
          </div>

          <div className="form-row">
            <div className="form-field">
              <label htmlFor="registration-pickup-date">Data da coleta</label>
              <input
                id="registration-pickup-date"
                name="pickupDate"
                type="date"
                value={pickupDate}
                onChange={(event) => { setPickupDate(event.target.value); clearFieldError('pickupDate'); clearStatus(); }}
                aria-invalid={Boolean(fieldErrors.pickupDate)}
                aria-describedby={fieldErrors.pickupDate ? 'registration-pickup-date-error' : undefined}
                disabled={saving}
                required
              />
              {fieldErrors.pickupDate && <span className="field-error" id="registration-pickup-date-error" role="alert">{fieldErrors.pickupDate}</span>}
            </div>

            <div className="form-field">
              <label htmlFor="registration-pickup-time">Horário da coleta</label>
              <input
                id="registration-pickup-time"
                name="pickupTime"
                type="time"
                value={pickupTime}
                onChange={(event) => { setPickupTime(event.target.value); clearFieldError('pickupTime'); clearStatus(); }}
                aria-invalid={Boolean(fieldErrors.pickupTime)}
                aria-describedby={fieldErrors.pickupTime ? 'registration-pickup-time-error' : undefined}
                disabled={saving}
                required
              />
              {fieldErrors.pickupTime && <span className="field-error" id="registration-pickup-time-error" role="alert">{fieldErrors.pickupTime}</span>}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="registration-observations">Observações</label>
            <textarea
              id="registration-observations"
              name="observations"
              value={observations}
              onChange={(event) => { setObservations(event.target.value); clearFieldError('observations'); clearStatus(); }}
              rows={3}
              disabled={saving}
            />
          </div>

          <fieldset className="payment-fieldset">
            <legend>Pagamento</legend>
            <label className="radio-row">
              <input type="radio" name="registration-paymentStatus" checked={paymentStatus === 'pago'} onChange={() => handlePaymentStatusChange('pago')} disabled={saving} />
              Pago
            </label>
            <label className="radio-row">
              <input type="radio" name="registration-paymentStatus" checked={paymentStatus === 'pendente'} onChange={() => handlePaymentStatusChange('pendente')} disabled={saving} />
              Pendente
            </label>
            <label className="radio-row">
              <input type="radio" name="registration-paymentStatus" checked={paymentStatus === 'indo_para_banho'} onChange={() => handlePaymentStatusChange('indo_para_banho')} disabled={saving} />
              Indo para banho
            </label>
            {paymentStatus === 'pendente' && (
              <div className="form-field">
                <label htmlFor="registration-outstanding-amount">Valor pendente</label>
                <input
                  id="registration-outstanding-amount"
                  name="outstandingAmount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={outstandingAmount}
                  onChange={(event) => { setOutstandingAmount(event.target.value); clearFieldError('outstandingAmount'); clearStatus(); }}
                  aria-invalid={Boolean(fieldErrors.outstandingAmount)}
                  aria-describedby={fieldErrors.outstandingAmount ? 'registration-outstanding-amount-error' : undefined}
                  disabled={saving}
                  required
                />
                {fieldErrors.outstandingAmount && <span className="field-error" id="registration-outstanding-amount-error" role="alert">{fieldErrors.outstandingAmount}</span>}
              </div>
            )}
          </fieldset>

          <div className="form-field">
            <label htmlFor="registration-pet-0">Pets</label>
            <div className="pet-inputs">
              {pets.map((pet, index) => (
                <div className="pet-row" key={index}>
                  <label className="sr-only" htmlFor={`registration-pet-${index}`}>Pet {index + 1}</label>
                  <input
                    id={`registration-pet-${index}`}
                    type="text"
                    value={pet}
                    onChange={(event) => handlePetChange(index, event.target.value)}
                    aria-invalid={Boolean(fieldErrors.pets)}
                    aria-describedby={fieldErrors.pets ? 'registration-pets-error' : undefined}
                    disabled={saving}
                  />
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleRemovePet(index)}
                    disabled={saving || pets.length <= 1}
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="secondary-button add-pet-button"
              onClick={handleAddPet}
              disabled={saving || pets.length >= MAX_PETS}
            >
              Adicionar pet
            </button>
            {fieldErrors.pets && (
              <span className="field-error" id="registration-pets-error" role="alert">
                {fieldErrors.pets}
              </span>
            )}
          </div>

          {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}

          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={handleClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar cadastro'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
