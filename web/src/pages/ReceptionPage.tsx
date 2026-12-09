import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, createRecord, deleteRecord, type RecordField, type RecordFieldErrors } from '../api';
import DateTabs from '../components/DateTabs';
import PetRecordCard from '../components/PetRecordCard';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { getStatusMessages } from '../status';
import { formatPickupDate, getRecordDates, reconcileRecordDate } from '../date';
import type { CreateRecordInput, PaymentStatus, PetRecord } from '../types';

const SAVE_ERROR_MESSAGE = 'Não foi possível salvar o cadastro.';
const MAX_PETS = 20;

function isCompleted(record: PetRecord): boolean {
  return record.pickupStatus === 'coletado' && record.returnStatus === 'entregue';
}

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
  if (input.paymentStatus === 'pendente' && (input.outstandingAmount === undefined || !Number.isFinite(input.outstandingAmount) || input.outstandingAmount <= 0)) {
    errors.outstandingAmount = 'Informe um valor pendente positivo.';
  }

  return errors;
}

export default function ReceptionPage() {
  const { state, loading, refresh, removeRecord } = useAppStateContext();

  const [tutor, setTutor] = useState('');
  const [address, setAddress] = useState('');
  const [pets, setPets] = useState<string[]>(['']);
  const [pickupDate, setPickupDate] = useState('');
  const [pickupTime, setPickupTime] = useState('');
  const [observations, setObservations] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('pago');
  const [outstandingAmount, setOutstandingAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<RecordFieldErrors>({});
  const [topTab, setTopTab] = useState<'active' | 'completed'>('active');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [completedDate, setCompletedDate] = useState<string | null>(null);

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

  function handlePaymentStatusChange(value: PaymentStatus): void {
    setPaymentStatus(value);
    if (value !== 'pendente') setOutstandingAmount('');
    clearFieldError('paid');
    clearFieldError('paymentStatus' as RecordField);
    clearFieldError('outstandingAmount');
    clearStatus();
  }

  const activeItems = state?.items.filter((record) => !isCompleted(record)) ?? [];
  const concludedItems = state?.items.filter(isCompleted) ?? [];
  const activeDates = getRecordDates(activeItems);
  const completedDates = getRecordDates(concludedItems);
  const activeDatesKey = activeDates.join('\u0001');
  const completedDatesKey = completedDates.join('\u0001');

  useEffect(() => {
    setActiveDate((current) => reconcileRecordDate(current, activeDates));
  }, [activeDatesKey]);

  useEffect(() => {
    setCompletedDate((current) => reconcileRecordDate(current, completedDates));
  }, [completedDatesKey]);

  async function handleDelete(record: PetRecord): Promise<void> {
    if (deletingId) return;

    setDeletingId(record.id);
    setSuccessMessage(null);
    setErrorMessage(null);

    try {
      await deleteRecord(record.id);
      removeRecord(record.id);
      refresh();
      setSuccessMessage(`Cadastro de ${record.tutor} excluído.`);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOT_FOUND') {
        setErrorMessage('Cadastro não encontrado. Atualize a lista e tente novamente.');
      } else {
        setErrorMessage(error instanceof ApiError ? error.message : 'Não foi possível excluir o cadastro.');
      }
    } finally {
      setDeletingId(null);
    }
  }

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
      setPickupDate('');
      setPickupTime('');
      setObservations('');
      setPaymentStatus('pago');
      setOutstandingAmount('');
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
        <h2 className="record-form-title">Cadastro</h2>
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

        <div className="form-row">
          <div className="form-field">
            <label htmlFor="pickupDate">Data da coleta</label>
            <input
              id="pickupDate"
              name="pickupDate"
              type="date"
              value={pickupDate}
              onChange={(event) => { setPickupDate(event.target.value); clearFieldError('pickupDate'); clearStatus(); }}
              aria-invalid={Boolean(fieldErrors.pickupDate)}
              aria-describedby={fieldErrors.pickupDate ? 'pickupDate-error' : undefined}
              disabled={saving}
              required
            />
            {fieldErrors.pickupDate && <span className="field-error" id="pickupDate-error" role="alert">{fieldErrors.pickupDate}</span>}
          </div>

          <div className="form-field">
            <label htmlFor="pickupTime">Horário da coleta</label>
            <input
              id="pickupTime"
              name="pickupTime"
              type="time"
              value={pickupTime}
              onChange={(event) => { setPickupTime(event.target.value); clearFieldError('pickupTime'); clearStatus(); }}
              aria-invalid={Boolean(fieldErrors.pickupTime)}
              aria-describedby={fieldErrors.pickupTime ? 'pickupTime-error' : undefined}
              disabled={saving}
              required
            />
            {fieldErrors.pickupTime && <span className="field-error" id="pickupTime-error" role="alert">{fieldErrors.pickupTime}</span>}
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="observations">Observações</label>
          <textarea
            id="observations"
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
            <input type="radio" name="paymentStatus" checked={paymentStatus === 'pago'} onChange={() => handlePaymentStatusChange('pago')} disabled={saving} />
            Pago
          </label>
          <label className="radio-row">
            <input type="radio" name="paymentStatus" checked={paymentStatus === 'pendente'} onChange={() => handlePaymentStatusChange('pendente')} disabled={saving} />
            Pendente
          </label>
          <label className="radio-row">
            <input type="radio" name="paymentStatus" checked={paymentStatus === 'indo_para_banho'} onChange={() => handlePaymentStatusChange('indo_para_banho')} disabled={saving} />
            Indo para banho
          </label>
          {paymentStatus === 'pendente' && (
            <div className="form-field">
              <label htmlFor="outstandingAmount">Valor pendente</label>
              <input
                id="outstandingAmount"
                name="outstandingAmount"
                type="number"
                min="0"
                step="0.01"
                value={outstandingAmount}
                onChange={(event) => { setOutstandingAmount(event.target.value); clearFieldError('outstandingAmount'); clearStatus(); }}
                aria-invalid={Boolean(fieldErrors.outstandingAmount)}
                aria-describedby={fieldErrors.outstandingAmount ? 'outstandingAmount-error' : undefined}
                disabled={saving}
                required
              />
              {fieldErrors.outstandingAmount && <span className="field-error" id="outstandingAmount-error" role="alert">{fieldErrors.outstandingAmount}</span>}
            </div>
          )}
        </fieldset>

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

      <section className="reception-records" aria-label="Cadastros por coleta">
        <div className="top-tabs" role="tablist" aria-label="Tipo de cadastro">
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'active'}
            className={`tab-button${topTab === 'active' ? ' tab-button-active' : ''}`}
            onClick={() => setTopTab('active')}
          >
            Ativos <span className="tab-count">{activeItems.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'completed'}
            className={`tab-button${topTab === 'completed' ? ' tab-button-active' : ''}`}
            onClick={() => setTopTab('completed')}
          >
            Concluídas <span className="tab-count">{concludedItems.length}</span>
          </button>
        </div>

        {topTab === 'active' && (
          <div className="tab-panel" role="tabpanel">
            <DateTabs
              id="active-date"
              label="Dias com cadastros ativos"
              dates={activeDates}
              activeDate={activeDate}
              onChange={setActiveDate}
              formatDate={formatPickupDate}
              getCount={(date) => activeItems.filter((record) => record.pickupDate === date).length}
            >
              {(date) => activeItems.filter((record) => record.pickupDate === date).length > 0 ? (
                <div className="record-grid">
                  {activeItems
                    .filter((record) => record.pickupDate === date)
                    .map((record) => (
                      <PetRecordCard
                        key={record.id}
                        record={record}
                        onStatusChange={async () => undefined}
                        editable
                        onDetailsSaved={refresh}
                        onDelete={handleDelete}
                        deleting={deletingId === record.id}
                      />
                    ))}
                </div>
              ) : (
                !loading && <StateMessage message="Nenhum cadastro ativo nesta data." />
              )}
            </DateTabs>
          </div>
        )}

        {topTab === 'completed' && (
          <div className="tab-panel" role="tabpanel">
            <DateTabs
              id="concluded-date"
              label="Dias com cadastros concluídos"
              dates={completedDates}
              activeDate={completedDate}
              onChange={setCompletedDate}
              formatDate={formatPickupDate}
              getCount={(date) => concludedItems.filter((record) => record.pickupDate === date).length}
            >
              {(date) => concludedItems.filter((record) => record.pickupDate === date).length > 0 ? (
                <div className="record-grid concluded-grid">
                  {concludedItems
                    .filter((record) => record.pickupDate === date)
                    .map((record) => (
                      <PetRecordCard
                        key={record.id}
                        record={record}
                        onStatusChange={async () => undefined}
                        readOnly
                        onDelete={handleDelete}
                        deleting={deletingId === record.id}
                      />
                    ))}
                </div>
              ) : (
                !loading && <StateMessage message="Nenhum cadastro concluído nesta data." />
              )}
            </DateTabs>
          </div>
        )}
      </section>


    </section>
  );
}
