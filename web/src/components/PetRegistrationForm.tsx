import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  ApiError,
  createRecord,
  suggestDeliveryFee,
  type RecordField,
  type RecordFieldErrors,
} from '../api';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { formatPickupDate, getTodayIsoDate } from '../date';
import { findActiveSameStreetRecords } from '../streetMatch';
import AddressFieldsGroup, { type AddressFieldsGroupHandle } from '../address/AddressFieldsGroup';
import { cepForCreateOrUpdatePayload } from '../address/cepForPayload';
import { composeAddress } from '../address/composeAddress';
import { appendObservationsFragment } from '../address/appendObservations';
import {
  EMPTY_AUTOFILL_FLAGS,
  localityAutofillFlagsFromSeed,
} from '../address/autofillProvenance';
import {
  isLegacyLogradouroBlob,
  seedAddressFieldsFromComposed,
} from '../address/seedAddressFieldsFromComposed';
import { EMPTY_ADDRESS_FIELDS, type AddressFieldValues } from '../address/types';
import { getDeliveryFeeSuggestionHint } from '../deliveryFeeSuggestionUi';
import type { CreateRecordInput, DeliveryFeeSuggestion, PaymentStatus, PetRecord } from '../types';

const SAVE_ERROR_MESSAGE = 'Não foi possível salvar o cadastro.';
const MAX_PETS = 20;
const MAX_SUGGESTIONS = 8;

type TutorSuggestion = {
  key: string;
  tutor: string;
  address: string;
  cep: string | null;
  pets: string[];
  petsLabel: string;
  createdAt: number;
};

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

function normalizePetNames(pets: string[]): string[] {
  return pets.map((pet) => pet.trim().replace(/\s+/g, ' ')).filter((pet) => pet.length > 0);
}

function buildSuggestionKey(tutor: string, pets: string[]): string {
  const normalizedTutor = normalizeText(tutor);
  const petCounts = new Map<string, number>();

  for (const pet of pets) {
    const normalizedPet = normalizeText(pet);
    if (!normalizedPet) continue;
    petCounts.set(normalizedPet, (petCounts.get(normalizedPet) ?? 0) + 1);
  }

  const normalizedPets = Array.from(petCounts.entries())
    .map(([pet, count]) => (count > 1 ? `${pet}x${count}` : pet))
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));

  return `${normalizedTutor}|${normalizedPets.join('|')}`;
}

function buildTutorSuggestions(records: PetRecord[]): TutorSuggestion[] {
  const byKey = new Map<string, TutorSuggestion>();

  for (const record of records) {
    const tutor = record.tutor.trim().replace(/\s+/g, ' ');
    const pets = normalizePetNames(record.pets);
    if (!tutor || pets.length === 0) continue;

    const key = buildSuggestionKey(tutor, pets);
    const createdAt = Date.parse(record.createdAt);
    const safeCreatedAt = Number.isNaN(createdAt) ? 0 : createdAt;
    const current = byKey.get(key);

    if (!current || safeCreatedAt >= current.createdAt) {
      byKey.set(key, {
        key,
        tutor,
        address: record.address.trim(),
        cep: record.cep ?? null,
        pets,
        petsLabel: pets.join(', '),
        createdAt: safeCreatedAt,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return a.tutor.localeCompare(b.tutor, 'pt-BR');
  });
}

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

  if (
    input.deliveryFeeAmount !== undefined &&
    input.deliveryFeeAmount !== null &&
    (!Number.isFinite(input.deliveryFeeAmount) || input.deliveryFeeAmount < 0)
  ) {
    errors.deliveryFeeAmount = 'Informe um valor de tele válido (R$ 0,00 ou mais).';
  }

  return errors;
}

function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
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
    const { state } = useAppStateContext();
    const [tutor, setTutor] = useState('');
    const [addressFields, setAddressFields] = useState<AddressFieldValues>(EMPTY_ADDRESS_FIELDS);
    const [addressSeedSource, setAddressSeedSource] = useState<{
      address: string;
      cep: string | null;
    } | null>(null);
    const [addressSeedKey, setAddressSeedKey] = useState('initial');
    const [pets, setPets] = useState<string[]>(['']);
    const [pickupDate, setPickupDate] = useState(defaultPickupDate ?? '');
    const [pickupTime, setPickupTime] = useState('');
    const [observations, setObservations] = useState('');
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('pago');
    const [outstandingAmount, setOutstandingAmount] = useState('');
    const [deliveryFeeAmount, setDeliveryFeeAmount] = useState('');
    const [deliveryFeeTouched, setDeliveryFeeTouched] = useState(false);
    const [feeSuggestion, setFeeSuggestion] = useState<DeliveryFeeSuggestion | null>(null);
    const [feeSuggestionLoading, setFeeSuggestionLoading] = useState(false);
    const [feeSuggestionError, setFeeSuggestionError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<RecordFieldErrors>({});
    const [focusTutorAfterSave, setFocusTutorAfterSave] = useState(false);
    const [tutorSuggestionsOpen, setTutorSuggestionsOpen] = useState(false);
    const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);

    const addressFieldsGroupRef = useRef<AddressFieldsGroupHandle>(null);
    const tutorInputRef = useRef<HTMLInputElement>(null);
    const tutorFieldRef = useRef<HTMLDivElement>(null);
    const savingRef = useRef(saving);
    savingRef.current = saving;
    const defaultPickupDateRef = useRef(defaultPickupDate);
    defaultPickupDateRef.current = defaultPickupDate;
    const previousDefaultPickupDateRef = useRef(defaultPickupDate);
    const pickupDateTouchedRef = useRef(false);
    const deliveryFeeTouchedRef = useRef(false);
    deliveryFeeTouchedRef.current = deliveryFeeTouched;
    const feeSuggestionRequestRef = useRef(0);

    const composedAddress = useMemo(() => composeAddress(addressFields), [addressFields]);
    const legacyLogradouroBlob = useMemo(() => {
      if (addressSeedSource) {
        return isLegacyLogradouroBlob(addressSeedSource.address, addressSeedSource.cep, addressFields);
      }
      return isLegacyLogradouroBlob(addressFields.logradouro, null, addressFields);
    }, [addressSeedSource, addressFields]);

    const addressGroupAutofillSeed = useMemo(() => {
      if (!addressSeedSource?.cep) return EMPTY_AUTOFILL_FLAGS;
      return localityAutofillFlagsFromSeed(
        seedAddressFieldsFromComposed(addressSeedSource.address, addressSeedSource.cep),
        true,
      );
    }, [addressSeedSource]);

    const isDirty =
      tutor !== '' ||
      composedAddress !== '' ||
      pets.length !== 1 ||
      pets[0] !== '' ||
      pickupDate !== (defaultPickupDate ?? '') ||
      pickupTime !== '' ||
      observations !== '' ||
      paymentStatus !== 'pago' ||
      outstandingAmount !== '' ||
      deliveryFeeAmount !== '';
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

    useEffect(() => {
      const trimmed = composedAddress.trim();
      if (trimmed.length < 5) {
        setFeeSuggestion(null);
        setFeeSuggestionError(null);
        setFeeSuggestionLoading(false);
        if (!deliveryFeeTouchedRef.current) setDeliveryFeeAmount('');
        return;
      }

      const requestId = ++feeSuggestionRequestRef.current;
      const timer = window.setTimeout(() => {
        setFeeSuggestionLoading(true);
        setFeeSuggestionError(null);
        void suggestDeliveryFee(trimmed)
          .then((suggestion) => {
            if (requestId !== feeSuggestionRequestRef.current) return;
            setFeeSuggestion(suggestion);
            if (!deliveryFeeTouchedRef.current) {
              setDeliveryFeeAmount(
                suggestion.feeAmount == null ? '' : String(suggestion.feeAmount),
              );
            }
          })
          .catch(() => {
            if (requestId !== feeSuggestionRequestRef.current) return;
            setFeeSuggestion(null);
            setFeeSuggestionError('Não foi possível sugerir o valor da tele para este endereço.');
          })
          .finally(() => {
            if (requestId !== feeSuggestionRequestRef.current) return;
            setFeeSuggestionLoading(false);
          });
      }, 450);

      return () => {
        window.clearTimeout(timer);
      };
    }, [composedAddress]);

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
      setAddressFields(EMPTY_ADDRESS_FIELDS);
      setAddressSeedSource(null);
      setPets(['']);
      setPickupDate(defaultPickupDateRef.current ?? '');
      pickupDateTouchedRef.current = false;
      setPickupTime('');
      setObservations('');
      setPaymentStatus('pago');
      setOutstandingAmount('');
      setDeliveryFeeAmount('');
      setDeliveryFeeTouched(false);
      deliveryFeeTouchedRef.current = false;
      setFeeSuggestion(null);
      setFeeSuggestionError(null);
      setFeeSuggestionLoading(false);
      setFieldErrors({});
      setErrorMessage(null);
      setTutorSuggestionsOpen(false);
      setActiveSuggestionIndex(-1);
    }

    const tutorSuggestions = useMemo(
      () => buildTutorSuggestions(state?.items ?? []),
      [state?.items],
    );

    const sameStreetMatches = useMemo(
      () => findActiveSameStreetRecords(state?.items ?? [], composedAddress, getTodayIsoDate()),
      [composedAddress, state?.items],
    );

    const feeSuggestionHint = useMemo(
      () => getDeliveryFeeSuggestionHint(feeSuggestion),
      [feeSuggestion],
    );

    const filteredTutorSuggestions = useMemo(() => {
      const query = normalizeText(tutor);
      if (!query) return [];
      return tutorSuggestions
        .filter((suggestion) => normalizeText(suggestion.tutor).includes(query))
        .slice(0, MAX_SUGGESTIONS);
    }, [tutor, tutorSuggestions]);

    const showTutorSuggestions = tutorSuggestionsOpen && filteredTutorSuggestions.length > 0;
    const activeSuggestion =
      activeSuggestionIndex >= 0 && activeSuggestionIndex < filteredTutorSuggestions.length
        ? filteredTutorSuggestions[activeSuggestionIndex]
        : undefined;

    useEffect(() => {
      if (!showTutorSuggestions) return;
      if (activeSuggestionIndex >= filteredTutorSuggestions.length) {
        setActiveSuggestionIndex(-1);
      }
    }, [activeSuggestionIndex, filteredTutorSuggestions.length, showTutorSuggestions]);

    useEffect(() => {
      function handlePointerDown(event: MouseEvent): void {
        if (!tutorFieldRef.current?.contains(event.target as Node)) {
          setTutorSuggestionsOpen(false);
          setActiveSuggestionIndex(-1);
        }
      }

      document.addEventListener('mousedown', handlePointerDown);
      return () => document.removeEventListener('mousedown', handlePointerDown);
    }, []);

    function handleTutorChange(value: string): void {
      setTutor(value);
      clearFieldError('tutor');
      clearStatus();
      setTutorSuggestionsOpen(true);
      setActiveSuggestionIndex(-1);
    }

    function handleSelectTutorSuggestion(suggestion: TutorSuggestion): void {
      setTutor(suggestion.tutor);
      setAddressSeedSource({ address: suggestion.address, cep: suggestion.cep });
      setAddressSeedKey(`tutor-${suggestion.tutor}-${suggestion.cep ?? 'legacy'}`);
      setAddressFields(seedAddressFieldsFromComposed(suggestion.address, suggestion.cep));
      setPets(suggestion.pets.length > 0 ? [...suggestion.pets] : ['']);
      clearFieldError('tutor');
      clearFieldError('address');
      clearFieldError('pets');
      clearStatus();
      setTutorSuggestionsOpen(false);
      setActiveSuggestionIndex(-1);
      tutorInputRef.current?.focus();
    }

    function handleTutorKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
      if (event.key === 'Escape') {
        if (showTutorSuggestions) {
          // Close only the listbox; never let the modal's Escape handler see it.
          event.preventDefault();
          event.stopPropagation();
        }
        setTutorSuggestionsOpen(false);
        setActiveSuggestionIndex(-1);
        return;
      }

      if (event.key === 'ArrowDown') {
        if (filteredTutorSuggestions.length === 0) return;
        event.preventDefault();
        setTutorSuggestionsOpen(true);
        setActiveSuggestionIndex((current) =>
          current < filteredTutorSuggestions.length - 1 ? current + 1 : 0,
        );
        return;
      }

      if (event.key === 'ArrowUp') {
        if (filteredTutorSuggestions.length === 0) return;
        event.preventDefault();
        setTutorSuggestionsOpen(true);
        setActiveSuggestionIndex((current) =>
          current > 0 ? current - 1 : filteredTutorSuggestions.length - 1,
        );
        return;
      }

      if (event.key === 'Enter' && showTutorSuggestions && activeSuggestion) {
        event.preventDefault();
        handleSelectTutorSuggestion(activeSuggestion);
      }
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

      const trimmedFee = deliveryFeeAmount.trim();
      const parsedFee = trimmedFee === '' ? null : Number(trimmedFee);
      const resolvedCep = cepForCreateOrUpdatePayload(
        addressFields.cep,
        addressFieldsGroupRef.current?.getPersistedCep,
      );
      const input: CreateRecordInput = {
        tutor: tutor.trim(),
        address: composedAddress.trim(),
        cep: resolvedCep,
        pets: pets.map((pet) => pet.trim()),
        pickupDate,
        pickupTime,
        observations: observations.trim() || undefined,
        paid: paymentStatus === 'pago',
        paymentStatus,
        outstandingAmount: paymentStatus === 'pendente' ? Number(outstandingAmount) : undefined,
        // Always send explicit fee so the card stores reception's value (suggested or overridden).
        deliveryFeeAmount: parsedFee,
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
        <div className="record-form-scroll">
        <section className="form-section" aria-labelledby={`${idPrefix}-section-tutor`}>
          <h3 className="form-section-title" id={`${idPrefix}-section-tutor`}>Tutor e endereço</h3>
        <div className="form-field tutor-autocomplete-field" ref={tutorFieldRef}>
          <label htmlFor={`${idPrefix}-tutor`}>Nome do tutor</label>
          <input
            ref={tutorInputRef}
            id={`${idPrefix}-tutor`}
            name="tutor"
            type="text"
            value={tutor}
            onChange={(event) => handleTutorChange(event.target.value)}
            onFocus={() => {
              if (normalizeText(tutor)) setTutorSuggestionsOpen(true);
            }}
            onBlur={() => {
              window.setTimeout(() => {
                if (!tutorFieldRef.current?.contains(document.activeElement)) {
                  setTutorSuggestionsOpen(false);
                  setActiveSuggestionIndex(-1);
                }
              }, 0);
            }}
            onKeyDown={handleTutorKeyDown}
            aria-invalid={Boolean(fieldErrors.tutor)}
            aria-describedby={fieldErrors.tutor ? `${idPrefix}-tutor-error` : undefined}
            aria-autocomplete="list"
            aria-expanded={showTutorSuggestions}
            aria-controls={showTutorSuggestions ? `${idPrefix}-tutor-suggestions` : undefined}
            aria-activedescendant={
              activeSuggestion ? `${idPrefix}-tutor-suggestion-${activeSuggestionIndex}` : undefined
            }
            role="combobox"
            autoComplete="off"
            disabled={saving}
          />
          {showTutorSuggestions && (
            <ul
              className="tutor-suggestions"
              id={`${idPrefix}-tutor-suggestions`}
              role="listbox"
              aria-label="Sugestões de tutores"
            >
              {filteredTutorSuggestions.map((suggestion, index) => {
                const active = index === activeSuggestionIndex;
                return (
                  <li
                    key={suggestion.key}
                    role="option"
                    aria-selected={active}
                    id={`${idPrefix}-tutor-suggestion-${index}`}
                    className={`tutor-suggestion-option${active ? ' tutor-suggestion-option-active' : ''}`}
                  >
                    <button
                      type="button"
                      className="tutor-suggestion-button"
                      tabIndex={-1}
                      onMouseDown={(event) => {
                        // Keep focus behavior stable and avoid input blur before selection.
                        event.preventDefault();
                        handleSelectTutorSuggestion(suggestion);
                      }}
                    >
                      <span className="tutor-suggestion-name">{suggestion.tutor}</span>
                      <span className="tutor-suggestion-pets">{suggestion.petsLabel}</span>
                      <span className="tutor-suggestion-address">{suggestion.address}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {fieldErrors.tutor && (
            <span className="field-error" id={`${idPrefix}-tutor-error`} role="alert">
              {fieldErrors.tutor}
            </span>
          )}
        </div>

        <AddressFieldsGroup
          ref={addressFieldsGroupRef}
          idPrefix={idPrefix}
          fields={addressFields}
          onFieldsChange={setAddressFields}
          legacyLogradouroBlob={legacyLogradouroBlob}
          addressSeedKey={addressSeedKey}
          localityAutofillSeed={addressGroupAutofillSeed}
          deferLookupCepDigits={addressSeedSource?.cep ?? null}
          onObservationsAppend={(fragment) =>
            setObservations((current) => appendObservationsFragment(current, fragment))
          }
          disabled={saving}
          addressError={fieldErrors.address}
          onClearAddressError={() => clearFieldError('address')}
          afterFields={
            sameStreetMatches.length > 0 ? (
              <div className="same-street-warning" role="status">
                <p className="same-street-warning-title">Já existe coleta ativa nesta rua. Vale tentar encaixar no mesmo dia e horário.</p>
                <ul className="same-street-warning-list">
                  {sameStreetMatches.map((match) => (
                    <li key={match.id}>
                      {match.tutor} · {match.pets.join(', ')} · {formatPickupDate(match.pickupDate)} · {match.pickupTime || 'horário não informado'}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null
          }
        />
        </section>

        <section className="form-section" aria-labelledby={`${idPrefix}-section-pickup`}>
          <h3 className="form-section-title" id={`${idPrefix}-section-pickup`}>Coleta</h3>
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
            aria-describedby={`${idPrefix}-observations-hint`}
          />
          <p className="field-hint" id={`${idPrefix}-observations-hint`}>
            Bloco, apto, ponto de referência e outras orientações para o motorista.
          </p>
        </div>
        </section>

        <section className="form-section" aria-labelledby={`${idPrefix}-section-pets`}>
          <h3 className="form-section-title" id={`${idPrefix}-section-pets`}>Pets</h3>
        <div className="form-field">
          <label className="sr-only" htmlFor={`${idPrefix}-pet-0`}>Pets</label>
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
        </section>

        <section className="form-section" aria-labelledby={`${idPrefix}-section-payment`}>
          <h3 className="form-section-title" id={`${idPrefix}-section-payment`}>Pagamento e tele</h3>
        <fieldset className="payment-fieldset payment-choice">
          <legend className="sr-only">Status do pagamento</legend>
          <div
            className="payment-choice-group"
            role="radiogroup"
            aria-label="Status do pagamento"
          >
            <label className={`payment-choice-option${paymentStatus === 'pago' ? ' payment-choice-option--selected' : ''}`}>
              <input
                type="radio"
                name={`${idPrefix}-paymentStatus`}
                checked={paymentStatus === 'pago'}
                onChange={() => handlePaymentStatusChange('pago')}
                disabled={saving}
              />
              <span>Pago</span>
            </label>
            <label className={`payment-choice-option${paymentStatus === 'pendente' ? ' payment-choice-option--selected' : ''}`}>
              <input
                type="radio"
                name={`${idPrefix}-paymentStatus`}
                checked={paymentStatus === 'pendente'}
                onChange={() => handlePaymentStatusChange('pendente')}
                disabled={saving}
              />
              <span>Pendente</span>
            </label>
            <label className={`payment-choice-option${paymentStatus === 'indo_para_banho' ? ' payment-choice-option--selected' : ''}`}>
              <input
                type="radio"
                name={`${idPrefix}-paymentStatus`}
                checked={paymentStatus === 'indo_para_banho'}
                onChange={() => handlePaymentStatusChange('indo_para_banho')}
                disabled={saving}
              />
              <span>Indo para banho</span>
            </label>
          </div>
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
          <label htmlFor={`${idPrefix}-delivery-fee-amount`}>Valor da tele</label>
          <input
            id={`${idPrefix}-delivery-fee-amount`}
            name="deliveryFeeAmount"
            type="number"
            min="0"
            step="0.01"
            value={deliveryFeeAmount}
            onChange={(event) => {
              setDeliveryFeeTouched(true);
              deliveryFeeTouchedRef.current = true;
              setDeliveryFeeAmount(event.target.value);
              clearFieldError('deliveryFeeAmount');
              clearStatus();
            }}
            aria-invalid={Boolean(fieldErrors.deliveryFeeAmount)}
            aria-describedby={
              [
                fieldErrors.deliveryFeeAmount ? `${idPrefix}-delivery-fee-amount-error` : null,
                feeSuggestion?.outOfConfiguredRange ? `${idPrefix}-delivery-fee-out-of-range` : null,
                feeSuggestionHint ? `${idPrefix}-delivery-fee-hint-${feeSuggestionHint.id}` : null,
                feeSuggestionLoading ? `${idPrefix}-delivery-fee-loading` : null,
              ]
                .filter(Boolean)
                .join(' ') || undefined
            }
            disabled={saving}
            placeholder="Sugestão pelas faixas da loja"
          />
          {feeSuggestionLoading ? (
            <p className="field-hint" id={`${idPrefix}-delivery-fee-loading`}>
              Calculando sugestão pela distância…
            </p>
          ) : null}
          {!feeSuggestionLoading &&
          feeSuggestion &&
          feeSuggestion.feeAmount != null &&
          !feeSuggestion.outOfConfiguredRange ? (
            <p className="field-hint">
              Sugestão da tabela: {formatBrl(feeSuggestion.feeAmount)}
              {feeSuggestion.estimatedDistanceKm != null
                ? ` (ida ~ ${feeSuggestion.estimatedDistanceKm.toLocaleString('pt-BR', {
                    maximumFractionDigits: 1,
                  })} km)`
                : ''}
              . Você pode alterar este valor.
            </p>
          ) : null}
          {!feeSuggestionLoading && feeSuggestion?.outOfConfiguredRange ? (
            <p className="field-warning" id={`${idPrefix}-delivery-fee-out-of-range`} role="alert">
              Distância fora do alcance configurado
              {feeSuggestion.highestMaxKm != null
                ? ` (acima de ${feeSuggestion.highestMaxKm.toLocaleString('pt-BR', {
                    maximumFractionDigits: 1,
                  })} km)`
                : ''}
              . Informe um valor customizado para esta tele.
            </p>
          ) : null}
          {!feeSuggestionLoading && feeSuggestionHint ? (
            <p
              className={feeSuggestionHint.tone === 'warning' ? 'field-warning' : 'field-hint'}
              id={`${idPrefix}-delivery-fee-hint-${feeSuggestionHint.id}`}
              role={feeSuggestionHint.tone === 'warning' ? 'alert' : 'status'}
            >
              {feeSuggestionHint.message}
            </p>
          ) : null}
          {!feeSuggestionLoading &&
          feeSuggestion &&
          !feeSuggestionHint &&
          !feeSuggestion.hasDeliveryFeeTiers ? (
            <p className="field-hint">
              Faixas de tele não configuradas. Informe o valor cobrado nesta entrega.
            </p>
          ) : null}
          {feeSuggestionError ? (
            <p className="field-hint" role="status">
              {feeSuggestionError}
            </p>
          ) : null}
          {fieldErrors.deliveryFeeAmount && (
            <span
              className="field-error"
              id={`${idPrefix}-delivery-fee-amount-error`}
              role="alert"
            >
              {fieldErrors.deliveryFeeAmount}
            </span>
          )}
        </div>
        </section>


        {errorMessage && (
          <p className="form-error" role="alert">
            {errorMessage}
          </p>
        )}
        </div>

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
