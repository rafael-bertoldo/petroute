import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { ApiError, createRecord, type RecordField, type RecordFieldErrors } from '../api';
import type { CreateRecordInput, PaymentStatus, PetRecord } from '../types';

const SAVE_ERROR_MESSAGE = 'Não foi possível salvar o cadastro.';
const MAX_PETS = 20;

export type PetRegistrationFormHandle = {
  focusTutor: () => void;
  isSaving: () => boolean;
  isDirty: () => boolean;
};

export type PetRegistrationFormProps = {
  /** Unique prefix applied to every input id, label, error id and radio name. */
  idPrefix: string;
  onCreated: (record: PetRecord) => void;
  defaultPickupDate?: string;
  /** When provided, a cancel button is rendered next to the submit button. */
  onCancel?: () => void;
  cancelLabel?: string;
  /** Extra class applied to the form element (for example `modal-form`). */
  className?: string;
  onSavingChange?: (saving: boolean) => void;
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

const PetRegistrationForm = forwardRef<PetRegistrationFormHandle, PetRegistrationFormProps>(
  function PetRegistrationForm(
    {
      idPrefix,
      onCreated,
      defaultPickupDate,
      onCancel,
      cancelLabel = 'Cancelar',
      className,
      onSavingChange,
    },
    ref,
  ) {
    const [tutor, setTutor] = useState('');
    const [address, setAddress] = useState('');
    const [pets, setPets] = useState<string[]>(['']);
    const [pickupDate, setPickupDate] = useState(defaultPickupDate ?? '');
    const [pickupTime, setPickupTime] = useState('');
    const [observations, setObservations] = useState('');
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('pago');
    const [outstandingAmount, setOutstandingAmount] = useState('');
    const [saving, setSaving] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<RecordFieldErrors>({});
    const [focusTutorAfterSave, setFocusTutorAfterSave] = useState(false);

    const tutorInputRef = useRef<HTMLInputElement>(null);
    const savingRef = useRef(saving);
    savingRef.current = saving;
    const defaultPickupDateRef = useRef(defaultPickupDate);
    defaultPickupDateRef.current = defaultPickupDate;
    const previousDefaultPickupDateRef = useRef(defaultPickupDate);
    const pickupDateTouchedRef = useRef(false);

    const isDirty =
      tutor !== '' ||
      address !== '' ||
      pets.length !== 1 ||
      pets[0] !== '' ||
      pickupDate !== (defaultPickupDate ?? '') ||
      pickupTime !== '' ||
      observations !== '' ||
      paymentStatus !== 'pago' ||
      outstandingAmount !== '';
    const dirtyRef = useRef(isDirty);
    dirtyRef.current = isDirty;

    useImperativeHandle(
      ref,
      () => ({
        focusTutor: () => tutorInputRef.current?.focus(),
        isSaving: () => savingRef.current,
        isDirty: () => dirtyRef.current,
      }),
      [],
    );

    useEffect(() => {
      if (previousDefaultPickupDateRef.current === defaultPickupDate) return;
      previousDefaultPickupDateRef.current = defaultPickupDate;

      // Only follow the selected day while the user has not typed a date themselves.
      if (!pickupDateTouchedRef.current) {
        setPickupDate(defaultPickupDate ?? '');
      }
    }, [defaultPickupDate]);

    useEffect(() => {
      if (saving || !focusTutorAfterSave) return;
      setFocusTutorAfterSave(false);
      // Never steal focus from an open dialog (for example the global registration modal).
      if (document.querySelector('[aria-modal="true"]')) return;
      tutorInputRef.current?.focus();
    }, [saving, focusTutorAfterSave]);

    function updateSaving(next: boolean): void {
      savingRef.current = next;
      setSaving(next);
      onSavingChange?.(next);
    }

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
      setPickupDate(defaultPickupDateRef.current ?? '');
      pickupDateTouchedRef.current = false;
      setPickupTime('');
      setObservations('');
      setPaymentStatus('pago');
      setOutstandingAmount('');
      setFieldErrors({});
      setErrorMessage(null);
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

    function handlePickupDateChange(value: string): void {
      pickupDateTouchedRef.current = true;
      setPickupDate(value);
      clearFieldError('pickupDate');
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

    async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
      event.preventDefault();
      if (savingRef.current) return;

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

      updateSaving(true);
      setFieldErrors({});
      setErrorMessage(null);

      try {
        const created = await createRecord(input);
        resetForm();
        onCreated(created);
        setFocusTutorAfterSave(true);
      } catch (error) {
        setErrorMessage(SAVE_ERROR_MESSAGE);
        setFieldErrors(error instanceof ApiError ? error.fields : {});
      } finally {
        updateSaving(false);
      }
    }

    return (
      <form
        className={`record-form${className ? ` ${className}` : ''}`}
        onSubmit={handleSubmit}
        aria-busy={saving}
        noValidate
      >
        <div className="form-field">
          <label htmlFor={`${idPrefix}-tutor`}>Nome do tutor</label>
          <input
            ref={tutorInputRef}
            id={`${idPrefix}-tutor`}
            name="tutor"
            type="text"
            value={tutor}
            onChange={(event) => handleTutorChange(event.target.value)}
            aria-invalid={Boolean(fieldErrors.tutor)}
            aria-describedby={fieldErrors.tutor ? `${idPrefix}-tutor-error` : undefined}
            disabled={saving}
          />
          {fieldErrors.tutor && (
            <span className="field-error" id={`${idPrefix}-tutor-error`} role="alert">
              {fieldErrors.tutor}
            </span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-address`}>Endereço</label>
          <input
            id={`${idPrefix}-address`}
            name="address"
            type="text"
            value={address}
            onChange={(event) => handleAddressChange(event.target.value)}
            aria-invalid={Boolean(fieldErrors.address)}
            aria-describedby={fieldErrors.address ? `${idPrefix}-address-error` : undefined}
            disabled={saving}
          />
          {fieldErrors.address && (
            <span className="field-error" id={`${idPrefix}-address-error`} role="alert">
              {fieldErrors.address}
            </span>
          )}
        </div>

        <div className="form-row">
          <div className="form-field">
            <label htmlFor={`${idPrefix}-pickup-date`}>Data da coleta</label>
            <input
              id={`${idPrefix}-pickup-date`}
              name="pickupDate"
              type="date"
              value={pickupDate}
              onChange={(event) => handlePickupDateChange(event.target.value)}
              aria-invalid={Boolean(fieldErrors.pickupDate)}
              aria-describedby={fieldErrors.pickupDate ? `${idPrefix}-pickup-date-error` : undefined}
              disabled={saving}
              required
            />
            {fieldErrors.pickupDate && (
              <span className="field-error" id={`${idPrefix}-pickup-date-error`} role="alert">
                {fieldErrors.pickupDate}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor={`${idPrefix}-pickup-time`}>Horário da coleta</label>
            <input
              id={`${idPrefix}-pickup-time`}
              name="pickupTime"
              type="time"
              value={pickupTime}
              onChange={(event) => {
                setPickupTime(event.target.value);
                clearFieldError('pickupTime');
                clearStatus();
              }}
              aria-invalid={Boolean(fieldErrors.pickupTime)}
              aria-describedby={fieldErrors.pickupTime ? `${idPrefix}-pickup-time-error` : undefined}
              disabled={saving}
              required
            />
            {fieldErrors.pickupTime && (
              <span className="field-error" id={`${idPrefix}-pickup-time-error`} role="alert">
                {fieldErrors.pickupTime}
              </span>
            )}
          </div>
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-observations`}>Observações</label>
          <textarea
            id={`${idPrefix}-observations`}
            name="observations"
            value={observations}
            onChange={(event) => {
              setObservations(event.target.value);
              clearFieldError('observations');
              clearStatus();
            }}
            rows={3}
            disabled={saving}
          />
        </div>

        <fieldset className="payment-fieldset">
          <legend>Pagamento</legend>
          <label className="radio-row">
            <input
              type="radio"
              name={`${idPrefix}-paymentStatus`}
              checked={paymentStatus === 'pago'}
              onChange={() => handlePaymentStatusChange('pago')}
              disabled={saving}
            />
            Pago
          </label>
          <label className="radio-row">
            <input
              type="radio"
              name={`${idPrefix}-paymentStatus`}
              checked={paymentStatus === 'pendente'}
              onChange={() => handlePaymentStatusChange('pendente')}
              disabled={saving}
            />
            Pendente
          </label>
          <label className="radio-row">
            <input
              type="radio"
              name={`${idPrefix}-paymentStatus`}
              checked={paymentStatus === 'indo_para_banho'}
              onChange={() => handlePaymentStatusChange('indo_para_banho')}
              disabled={saving}
            />
            Indo para banho
          </label>
          {paymentStatus === 'pendente' && (
            <div className="form-field">
              <label htmlFor={`${idPrefix}-outstanding-amount`}>Valor pendente</label>
              <input
                id={`${idPrefix}-outstanding-amount`}
                name="outstandingAmount"
                type="number"
                min="0"
                step="0.01"
                value={outstandingAmount}
                onChange={(event) => {
                  setOutstandingAmount(event.target.value);
                  clearFieldError('outstandingAmount');
                  clearStatus();
                }}
                aria-invalid={Boolean(fieldErrors.outstandingAmount)}
                aria-describedby={
                  fieldErrors.outstandingAmount ? `${idPrefix}-outstanding-amount-error` : undefined
                }
                disabled={saving}
                required
              />
              {fieldErrors.outstandingAmount && (
                <span
                  className="field-error"
                  id={`${idPrefix}-outstanding-amount-error`}
                  role="alert"
                >
                  {fieldErrors.outstandingAmount}
                </span>
              )}
            </div>
          )}
        </fieldset>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-pet-0`}>Pets</label>
          <div className="pet-inputs">
            {pets.map((pet, index) => (
              <div className="pet-row" key={index}>
                <label className="sr-only" htmlFor={`${idPrefix}-pet-${index}`}>
                  Pet {index + 1}
                </label>
                <input
                  id={`${idPrefix}-pet-${index}`}
                  type="text"
                  value={pet}
                  onChange={(event) => handlePetChange(index, event.target.value)}
                  aria-invalid={Boolean(fieldErrors.pets)}
                  aria-describedby={fieldErrors.pets ? `${idPrefix}-pets-error` : undefined}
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
            <span className="field-error" id={`${idPrefix}-pets-error`} role="alert">
              {fieldErrors.pets}
            </span>
          )}
        </div>

        {errorMessage && (
          <p className="form-error" role="alert">
            {errorMessage}
          </p>
        )}

        <div className="record-form-actions">
          {onCancel && (
            <button type="button" className="secondary-button" onClick={onCancel} disabled={saving}>
              {cancelLabel}
            </button>
          )}
          <button type="submit" className="primary-button" disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar cadastro'}
          </button>
        </div>
      </form>
    );
  },
);

export default PetRegistrationForm;
