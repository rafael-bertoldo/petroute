import { useState, type FormEvent } from 'react';
import { ApiError, createRecord, type RecordField, type RecordFieldErrors } from '../api';
import { useAppState } from '../hooks/useAppState';
import { getStatusMessages } from '../status';
import type { CreateRecordInput } from '../types';

const SAVE_ERROR_MESSAGE = 'Não foi possível salvar o cadastro.';
const MAX_PETS = 20;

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

  return errors;
}

export default function ReceptionPage() {
  const { state, loading } = useAppState();

  const [tutor, setTutor] = useState('');
  const [address, setAddress] = useState('');
  const [pets, setPets] = useState<string[]>(['']);
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<RecordFieldErrors>({});

  function clearStatus(): void {
    setSuccessMessage(null);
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const input: CreateRecordInput = {
      tutor: tutor.trim(),
      address: address.trim(),
      pets: pets.map((pet) => pet.trim()),
    };

    const localErrors = validateInput(input);
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setErrorMessage(SAVE_ERROR_MESSAGE);
      setSuccessMessage(null);
      return;
    }

    setSaving(true);
    setFieldErrors({});
    setSuccessMessage(null);
    setErrorMessage(null);

    try {
      await createRecord(input);
      setTutor('');
      setAddress('');
      setPets(['']);
      setSuccessMessage('Cadastro salvo.');
    } catch (error) {
      setErrorMessage(SAVE_ERROR_MESSAGE);
      setFieldErrors(error instanceof ApiError ? error.fields : {});
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="page">
      <h1>Recepção</h1>
      <p className="page-description">Cadastre o tutor, o endereço e os pets.</p>

      <section className="status-panel" aria-labelledby="status-panel-title">
        <h2 id="status-panel-title">Status do motorista</h2>
        {loading && state === null ? (
          <p className="status-panel-empty">Carregando status...</p>
        ) : state !== null ? (
          <ul className="status-list">
            {getStatusMessages(state).map((message, index) => (
              <li key={`${message}-${index}`}>{message}</li>
            ))}
          </ul>
        ) : (
          <p className="status-panel-empty">Não foi possível carregar os cadastros.</p>
        )}
      </section>

      <form className="record-form" onSubmit={handleSubmit} noValidate>
        <div className="form-field">
          <label htmlFor="tutor">Nome do tutor</label>
          <input
            id="tutor"
            name="tutor"
            type="text"
            value={tutor}
            onChange={(event) => handleTutorChange(event.target.value)}
            aria-invalid={Boolean(fieldErrors.tutor)}
            aria-describedby={fieldErrors.tutor ? 'tutor-error' : undefined}
            disabled={saving}
          />
          {fieldErrors.tutor && (
            <span className="field-error" id="tutor-error" role="alert">
              {fieldErrors.tutor}
            </span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="address">Endereço</label>
          <input
            id="address"
            name="address"
            type="text"
            value={address}
            onChange={(event) => handleAddressChange(event.target.value)}
            aria-invalid={Boolean(fieldErrors.address)}
            aria-describedby={fieldErrors.address ? 'address-error' : undefined}
            disabled={saving}
          />
          {fieldErrors.address && (
            <span className="field-error" id="address-error" role="alert">
              {fieldErrors.address}
            </span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="pet-0">Pets</label>
          <div className="pet-inputs">
            {pets.map((pet, index) => (
              <div className="pet-row" key={index}>
                <label className="sr-only" htmlFor={`pet-${index}`}>Pet {index + 1}</label>
                <input
                  id={`pet-${index}`}
                  type="text"
                  value={pet}
                  onChange={(event) => handlePetChange(index, event.target.value)}
                  aria-invalid={Boolean(fieldErrors.pets)}
                  aria-describedby={fieldErrors.pets ? 'pets-error' : undefined}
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
            <span className="field-error" id="pets-error" role="alert">
              {fieldErrors.pets}
            </span>
          )}
        </div>

        {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
        {successMessage && <p className="form-success" role="status">{successMessage}</p>}

        <button type="submit" className="primary-button" disabled={saving}>
          {saving ? 'Salvando...' : 'Salvar cadastro'}
        </button>
      </form>
    </section>
  );
}
