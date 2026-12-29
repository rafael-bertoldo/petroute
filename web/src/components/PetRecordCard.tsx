import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, notifyReturnReady, updateRecordDetails, type RecordDetailsPatch, type RecordFieldErrors, type RecordStatusPatch } from '../api';
import type { PaymentStatus, PetRecord, PickupStatus, ReturnStatus } from '../types';
import { formatPickupDate } from '../date';
import { buildWazeUrl } from '../waze';
import { appendObservationsFragment } from '../address/appendObservations';
import { localityAutofillFlagsFromSeed } from '../address/autofillProvenance';
import AddressFieldsGroup, { type AddressFieldsGroupHandle } from '../address/AddressFieldsGroup';
import { cepDigitsFromMasked } from '../address/cep';
import { cepForCreateOrUpdatePayload } from '../address/cepForPayload';
import { composeAddress } from '../address/composeAddress';
import {
  isLegacyLogradouroBlob,
  isUnchangedLegacyAddressSeed,
  seedAddressFieldsFromComposed,
} from '../address/seedAddressFieldsFromComposed';
import type { AddressFieldValues } from '../address/types';
import {
  addressUnlocatedDetailsNotice,
  addressUnlocatedFieldMessage,
  ESTIMATE_UNAVAILABLE_MESSAGE,
  isEstimateUnavailableWithCoords,
} from '../addressUnlocated';
import { mergeRecordEditField } from '../recordEditMerge';
import { getReceptionOperationalStatus } from '../status';

function formatEstimatedDistanceKm(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Estimativa indisponível';
  return `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

function formatEstimatedDurationMin(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 'Estimativa indisponível';
  const total = Math.round(value);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

function formatRoundTripDistanceDisplay(
  record: Pick<PetRecord, 'latitude' | 'longitude' | 'estimatedRoundTripDistanceKm'>,
): string {
  if (isEstimateUnavailableWithCoords(record)) return ESTIMATE_UNAVAILABLE_MESSAGE;
  return formatEstimatedDistanceKm(record.estimatedRoundTripDistanceKm);
}

function formatRoundTripDurationDisplay(
  record: Pick<PetRecord, 'latitude' | 'longitude' | 'estimatedRoundTripDistanceKm' | 'estimatedRoundTripDurationMin'>,
): string {
  if (isEstimateUnavailableWithCoords(record)) return ESTIMATE_UNAVAILABLE_MESSAGE;
  return formatEstimatedDurationMin(record.estimatedRoundTripDurationMin);
}


type PetRecordCardProps = {
  record: PetRecord;
  onStatusChange: (patch: RecordStatusPatch) => Promise<void>;
  readOnly?: boolean;
  editable?: boolean;
  showStatusControls?: boolean;
  onDetailsSaved?: () => void;
  onDelete?: (record: PetRecord) => Promise<void>;
  deleting?: boolean;
  compact?: boolean;
};

type StatusSnapshot = {
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
};

export default function PetRecordCard({
  record,
  onStatusChange,
  readOnly = false,
  editable = false,
  showStatusControls = true,
  onDetailsSaved,
  onDelete,
  deleting = false,
  compact = false,
}: PetRecordCardProps) {
  const [pending, setPending] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [discardDetailsOpen, setDiscardDetailsOpen] = useState(false);
  const addressFieldsGroupRef = useRef<AddressFieldsGroupHandle>(null);
  const detailsDialogRef = useRef<HTMLDivElement>(null);
  const detailsToggleRef = useRef<HTMLButtonElement>(null);
  const keepEditingDetailsRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [notifyMessage, setNotifyMessage] = useState<string | null>(null);
  const [notifyError, setNotifyError] = useState<string | null>(null);
  const [detailsSavedNotice, setDetailsSavedNotice] = useState<string | null>(null);
  const [statusOverride, setStatusOverride] = useState<StatusSnapshot | null>(null);
  const [editingFields, setEditingFields] = useState({
    address: false,
    observations: false,
    paymentStatus: false,
    outstandingAmount: false,
    deliveryFeeAmount: false,
    pets: false,
    pickupDate: false,
    pickupTime: false,
  });
  const [dirtyFields, setDirtyFields] = useState({
    address: false,
    observations: false,
    paymentStatus: false,
    outstandingAmount: false,
    deliveryFeeAmount: false,
    pets: false,
    pickupDate: false,
    pickupTime: false,
  });
  const [savingDetails, setSavingDetails] = useState(false);
  const [addressFields, setAddressFields] = useState<AddressFieldValues>(() =>
    seedAddressFieldsFromComposed(record.address, record.cep ?? null),
  );
  const composedAddress = useMemo(() => composeAddress(addressFields), [addressFields]);
  const legacyLogradouroBlob = useMemo(
    () => isLegacyLogradouroBlob(record.address, record.cep ?? null, addressFields),
    [record.address, record.cep, addressFields],
  );
  const persistedAddressSeed = useMemo(
    () => seedAddressFieldsFromComposed(record.address, record.cep ?? null),
    [record.address, record.cep],
  );
  const addressGroupAutofillSeed = useMemo(
    () => localityAutofillFlagsFromSeed(persistedAddressSeed, Boolean(record.cep)),
    [persistedAddressSeed, record.cep],
  );
  const [pickupDate, setPickupDate] = useState(record.pickupDate);
  const [pickupTime, setPickupTime] = useState(record.pickupTime ?? '');
  const [observations, setObservations] = useState(record.observations ?? '');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    record.paymentStatus ?? (record.paid ? 'pago' : 'pendente'),
  );
  const [outstandingAmount, setOutstandingAmount] = useState(
    record.outstandingAmount == null ? '' : String(record.outstandingAmount),
  );
  const [deliveryFeeAmount, setDeliveryFeeAmount] = useState(
    record.deliveryFeeAmount == null ? '' : String(record.deliveryFeeAmount),
  );
  const [detailsErrors, setDetailsErrors] = useState<RecordFieldErrors>({});
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [pets, setPets] = useState<string[]>(record.pets);

  const pickupStatus = statusOverride?.pickupStatus ?? record.pickupStatus;
  const returnStatus = statusOverride?.returnStatus ?? record.returnStatus;
  const isConcluded = pickupStatus === 'coletado' && returnStatus === 'entregue';
  const isActiveTrip = pickupStatus === 'a_caminho' || returnStatus === 'a_caminho';
  const hasValidInServiceStatus = pickupStatus === 'coletado' && returnStatus === 'pendente' && record.serviceStatus === 'em_servico';
  const cardStateClass = record.completed === true || isConcluded
    ? 'record-card--completed'
    : returnStatus === 'a_caminho'
      ? 'record-card--return-transit'
      : hasValidInServiceStatus
        ? 'record-card--in-service'
        : pickupStatus === 'coletado'
          ? 'record-card--collected'
          : pickupStatus === 'a_caminho'
            ? 'record-card--pickup-transit'
            : 'record-card--pending';
  const unlocatedFieldMessage = addressUnlocatedFieldMessage(record);
  const operationalStatus = getReceptionOperationalStatus({
    ...record,
    pickupStatus,
    returnStatus,
    serviceStatus:
      pickupStatus === 'coletado' && returnStatus === 'pendente'
        ? record.serviceStatus
        : null,
  });
  const operationalStatusTone = operationalStatus === 'Concluído' || operationalStatus === 'Em serviço' || operationalStatus === 'Coletado'
    ? 'success'
    : operationalStatus.includes('a caminho')
      ? 'info'
      : 'neutral';
  const latestStatusRef = useRef({ pickupStatus, returnStatus });
  latestStatusRef.current = { pickupStatus, returnStatus };

  // Drop the optimistic snapshot once the server data reflects it.
  useEffect(() => {
    if (
      statusOverride !== null &&
      record.pickupStatus === statusOverride.pickupStatus &&
      record.returnStatus === statusOverride.returnStatus
    ) {
      setStatusOverride(null);
    }
  }, [record.pickupStatus, record.returnStatus, statusOverride]);

  // Reset transient state if the card is reused for a different record.
  useEffect(() => {
    setStatusOverride(null);
    setPending(false);
    setError(false);
    setEditingFields({ address: false, observations: false, paymentStatus: false, outstandingAmount: false, deliveryFeeAmount: false, pets: false, pickupDate: false, pickupTime: false });
    setDirtyFields({ address: false, observations: false, paymentStatus: false, outstandingAmount: false, deliveryFeeAmount: false, pets: false, pickupDate: false, pickupTime: false });
    setSavingDetails(false);
    setAddressFields(seedAddressFieldsFromComposed(record.address, record.cep ?? null));
    setPickupDate(record.pickupDate);
    setPickupTime(record.pickupTime ?? '');
    setObservations(record.observations ?? '');
    setPaymentStatus(record.paymentStatus ?? (record.paid ? 'pago' : 'pendente'));
    setOutstandingAmount(record.outstandingAmount == null ? '' : String(record.outstandingAmount));
    setDeliveryFeeAmount(record.deliveryFeeAmount == null ? '' : String(record.deliveryFeeAmount));
    setPets(record.pets);
    setDetailsErrors({});
    setDetailsError(null);
    setDetailsSavedNotice(null);
    setDetailsOpen(false);
    setDiscardDetailsOpen(false);
    setDeleteConfirmOpen(false);
  }, [record.id]);

  useEffect(() => {
    if (dirtyFields.address) return;
    setAddressFields(seedAddressFieldsFromComposed(record.address, record.cep ?? null));
  }, [record.address, record.cep, dirtyFields.address]);

  const markAddressDirty = useCallback(
    (nextFields: AddressFieldValues) => {
      setAddressFields(nextFields);
      const nextComposed = composeAddress(nextFields).trim();
      const nextCep = cepDigitsFromMasked(nextFields.cep);
      const serverComposed = record.address.trim();
      const serverCep = record.cep ?? null;
      const dirty = nextComposed !== serverComposed || nextCep !== serverCep;
      setDirtyFields((current) => ({ ...current, address: dirty }));
      setDetailsErrors((current) => ({ ...current, address: undefined }));
    },
    [record.address, record.cep],
  );

  useEffect(() => {
    setPickupDate((current) => mergeRecordEditField(current, record.pickupDate, dirtyFields.pickupDate));
  }, [record.pickupDate, dirtyFields.pickupDate]);

  useEffect(() => {
    setPickupTime((current) => mergeRecordEditField(current, record.pickupTime ?? '', dirtyFields.pickupTime));
  }, [record.pickupTime, dirtyFields.pickupTime]);

  useEffect(() => {
    setObservations((current) => mergeRecordEditField(current, record.observations ?? '', dirtyFields.observations));
  }, [record.observations, dirtyFields.observations]);

  useEffect(() => {
    const serverPaymentStatus = record.paymentStatus ?? (record.paid ? 'pago' : 'pendente');
    setPaymentStatus((current) => mergeRecordEditField(current, serverPaymentStatus, dirtyFields.paymentStatus));
  }, [record.paid, record.paymentStatus, dirtyFields.paymentStatus]);

  useEffect(() => {
    const serverAmount = record.outstandingAmount == null ? '' : String(record.outstandingAmount);
    setOutstandingAmount((current) => mergeRecordEditField(current, serverAmount, dirtyFields.outstandingAmount));
  }, [record.outstandingAmount, dirtyFields.outstandingAmount]);

  useEffect(() => {
    const serverFee = record.deliveryFeeAmount == null ? '' : String(record.deliveryFeeAmount);
    setDeliveryFeeAmount((current) => mergeRecordEditField(current, serverFee, dirtyFields.deliveryFeeAmount));
  }, [record.deliveryFeeAmount, dirtyFields.deliveryFeeAmount]);

  useEffect(() => {
    setPets((current) => mergeRecordEditField(current, record.pets, dirtyFields.pets));
  }, [record.pets, dirtyFields.pets]);

  const hasUnsavedChanges = Object.values(dirtyFields).some(Boolean);

  function toggleEditingField(field: keyof typeof editingFields): void {
    setEditingFields((current) => ({ ...current, [field]: !current[field] }));
  }

  async function handleDetailsSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const nextErrors: RecordFieldErrors = {};
    const trimmedAddress = composedAddress.trim();
    if (!trimmedAddress) nextErrors.address = 'Informe o endereço.';
    else if (trimmedAddress.length > 240) nextErrors.address = 'Use até 240 caracteres.';

    const trimmedPickupDate = pickupDate.trim();
    if (!trimmedPickupDate || !/^\d{4}-\d{2}-\d{2}$/.test(trimmedPickupDate)) {
      nextErrors.pickupDate = 'Informe uma data válida (AAAA-MM-DD).';
    }

    const trimmedPickupTime = pickupTime.trim();
    if (!trimmedPickupTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedPickupTime)) {
      nextErrors.pickupTime = 'Informe um horário válido (HH:mm).';
    }

    const trimmedObservations = observations.trim();
    if (trimmedObservations.length > 1000) nextErrors.observations = 'Use até 1000 caracteres.';

    const trimmedPets = pets.map((pet) => pet.trim());
    if (trimmedPets.length === 0) nextErrors.pets = 'Informe ao menos 1 pet.';
    else if (trimmedPets.length > 20) nextErrors.pets = 'Máximo de 20 pets.';
    else if (trimmedPets.some((pet) => pet.length < 1 || pet.length > 80)) nextErrors.pets = 'Cada pet deve ter de 1 a 80 caracteres.';

    const amount = paymentStatus === 'pendente' ? Number(outstandingAmount) : null;
    if (paymentStatus === 'pendente' && (!outstandingAmount.trim() || !Number.isFinite(amount) || amount === null || amount <= 0)) {
      nextErrors.outstandingAmount = 'Informe um valor pendente positivo.';
    }

    const trimmedFee = deliveryFeeAmount.trim();
    const parsedFee = trimmedFee === '' ? null : Number(trimmedFee);
    if (trimmedFee !== '' && (!Number.isFinite(parsedFee) || parsedFee === null || parsedFee < 0)) {
      nextErrors.deliveryFeeAmount = 'Informe um valor de tele válido (R$ 0,00 ou mais).';
    }

    if (Object.keys(nextErrors).length > 0) {
      setDetailsErrors(nextErrors);
      setDetailsError('Não foi possível salvar os detalhes.');
      return;
    }

    const addressToPersist =
      !dirtyFields.address && isUnchangedLegacyAddressSeed(record.address, record.cep ?? null, addressFields)
        ? record.address
        : trimmedAddress;
    const resolvedCep = cepForCreateOrUpdatePayload(
      addressFields.cep,
      addressFieldsGroupRef.current?.getPersistedCep,
    );

    const patch: RecordDetailsPatch = {
      address: addressToPersist,
      cep: resolvedCep,
      observations: trimmedObservations || null,
      paid: paymentStatus === 'pago',
      paymentStatus,
      outstandingAmount: paymentStatus === 'pendente' ? amount : null,
      deliveryFeeAmount: parsedFee,
      pets: pets.map((pet) => pet.trim()),
      pickupDate: trimmedPickupDate,
      pickupTime: trimmedPickupTime,
    };

    setSavingDetails(true);
    setDetailsErrors({});
    setDetailsError(null);

    try {
      const updated = await updateRecordDetails(record.id, patch);
      setEditingFields({ address: false, observations: false, paymentStatus: false, outstandingAmount: false, deliveryFeeAmount: false, pets: false, pickupDate: false, pickupTime: false });
      setDirtyFields({ address: false, observations: false, paymentStatus: false, outstandingAmount: false, deliveryFeeAmount: false, pets: false, pickupDate: false, pickupTime: false });
      setAddressFields(seedAddressFieldsFromComposed(patch.address, patch.cep ?? record.cep ?? null));
      setPickupDate(patch.pickupDate);
      setPickupTime(patch.pickupTime);
      setObservations(patch.observations ?? '');
      setPaymentStatus(patch.paymentStatus);
      setOutstandingAmount(patch.outstandingAmount == null ? '' : String(patch.outstandingAmount));
      setDeliveryFeeAmount(patch.deliveryFeeAmount == null ? '' : String(patch.deliveryFeeAmount));
      setPets(patch.pets);
      setDetailsSavedNotice(addressUnlocatedDetailsNotice(updated));
      onDetailsSaved?.();
    } catch (caught) {
      setDetailsError(caught instanceof ApiError ? caught.message : 'Não foi possível salvar os detalhes.');
      setDetailsErrors(caught instanceof ApiError ? caught.fields : {});
    } finally {
      setSavingDetails(false);
    }
  }

  async function handleDeleteConfirm(): Promise<void> {
    if (!onDelete || deleting) return;

    try {
      await onDelete(record);
    } catch {
      // Feedback de exclusão é exibido pela página; o card permanece visível.
    } finally {
      setDeleteConfirmOpen(false);
    }
  }

  async function handleStatusChange(patch: RecordStatusPatch): Promise<void> {
    if (pending) return;

    setPending(true);
    setError(false);

    try {
      await onStatusChange(patch);
      setStatusOverride({
        pickupStatus: patch.pickupStatus ?? latestStatusRef.current.pickupStatus,
        returnStatus: patch.returnStatus ?? latestStatusRef.current.returnStatus,
      });
    } catch {
      // Keep the previously displayed status when the request fails.
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function handleNotifyReturnReady(): Promise<void> {
    if (notifying) return;
    setNotifying(true);
    setNotifyError(null);
    setNotifyMessage(null);
    try {
      await notifyReturnReady(record.id);
      setNotifyMessage('Motorista notificado.');
    } catch (caught) {
      setNotifyError(caught instanceof ApiError ? caught.message : 'Não foi possível notificar o motorista.');
    } finally {
      setNotifying(false);
    }
  }

  function resetDetailsDraft(): void {
    setEditingFields({ address: false, observations: false, paymentStatus: false, outstandingAmount: false, deliveryFeeAmount: false, pets: false, pickupDate: false, pickupTime: false });
    setDirtyFields({ address: false, observations: false, paymentStatus: false, outstandingAmount: false, deliveryFeeAmount: false, pets: false, pickupDate: false, pickupTime: false });
    setAddressFields(seedAddressFieldsFromComposed(record.address, record.cep ?? null));
    setPickupDate(record.pickupDate);
    setPickupTime(record.pickupTime ?? '');
    setObservations(record.observations ?? '');
    setPaymentStatus(record.paymentStatus ?? (record.paid ? 'pago' : 'pendente'));
    setOutstandingAmount(record.outstandingAmount == null ? '' : String(record.outstandingAmount));
    setDeliveryFeeAmount(record.deliveryFeeAmount == null ? '' : String(record.deliveryFeeAmount));
    setPets(record.pets);
    setDetailsErrors({});
    setDetailsError(null);
    setDetailsSavedNotice(null);
  }

  function closeDetailsModal(): void {
    setDetailsOpen(false);
    setDiscardDetailsOpen(false);
    detailsToggleRef.current?.focus();
  }

  function requestCloseDetails(): void {
    if (savingDetails) return;
    if (hasUnsavedChanges) {
      setDiscardDetailsOpen(true);
      return;
    }
    closeDetailsModal();
  }

  function handleDetailsBackdropMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    if (event.target !== event.currentTarget) return;
    if (discardDetailsOpen) return;
    requestCloseDetails();
  }

  function handleKeepEditingDetails(): void {
    setDiscardDetailsOpen(false);
  }

  function handleDiscardDetails(): void {
    resetDetailsDraft();
    closeDetailsModal();
  }

  useEffect(() => {
    if (!compact || !detailsOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    detailsDialogRef.current?.querySelector<HTMLElement>('.modal-close-button')?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [compact, detailsOpen]);

  useEffect(() => {
    if (!compact || !detailsOpen) return;

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !savingDetails) {
        event.preventDefault();
        if (discardDetailsOpen) {
          setDiscardDetailsOpen(false);
          return;
        }
        if (deleteConfirmOpen) {
          setDeleteConfirmOpen(false);
          return;
        }
        requestCloseDetails();
        return;
      }

      if (event.key !== 'Tab' || !detailsDialogRef.current) return;

      const focusable = Array.from(
        detailsDialogRef.current.querySelectorAll<HTMLElement>(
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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [compact, detailsOpen, discardDetailsOpen, deleteConfirmOpen, savingDetails, hasUnsavedChanges]);

  useEffect(() => {
    if (discardDetailsOpen) keepEditingDetailsRef.current?.focus();
  }, [discardDetailsOpen]);

  const canNotifyDriver =
    editable &&
    !readOnly &&
    !isConcluded &&
    (pickupStatus === 'coletado' || hasValidInServiceStatus) &&
    returnStatus !== 'a_caminho' &&
    returnStatus !== 'entregue';

  function renderNotifyButton(variant: 'full' | 'compact' = 'full') {
    if (!canNotifyDriver) return null;

    return (
      <button
        type="button"
        className={
          variant === 'compact'
            ? 'status-button status-button-secondary record-notify-button'
            : 'status-button status-button-secondary'
        }
        onClick={() => void handleNotifyReturnReady()}
        disabled={notifying || savingDetails}
        aria-busy={notifying}
      >
        {notifying
          ? 'Notificando...'
          : variant === 'compact'
            ? 'Avisar motorista'
            : 'Avisar motorista: pronto para retorno'}
      </button>
    );
  }

  function renderDeleteButton() {
    if (!onDelete || deleteConfirmOpen) return null;

    return (
      <button
        type="button"
        className="icon-button record-delete-button"
        onClick={() => setDeleteConfirmOpen(true)}
        disabled={deleting}
        aria-label="Excluir cadastro"
        title="Excluir cadastro"
        aria-haspopup="dialog"
        aria-expanded="false"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M9 3h6l1 2h5v2H3V5h5l1-2Zm1 6h2v9h-2V9Zm4 0h2v9h-2V9ZM6 7h12l-1 14H7L6 7Z" />
        </svg>
      </button>
    );
  }

  function renderDeleteConfirmation() {
    if (!onDelete || !deleteConfirmOpen) return null;

    return (
      <div
        className="delete-confirmation"
        role="dialog"
        aria-modal="false"
        aria-labelledby={`delete-confirm-title-${record.id}`}
      >
        <p id={`delete-confirm-title-${record.id}`}>
          Excluir permanentemente este cadastro?
        </p>
        <div className="delete-confirmation-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => setDeleteConfirmOpen(false)}
            disabled={deleting}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={() => void handleDeleteConfirm()}
            disabled={deleting}
            aria-busy={deleting}
          >
            {deleting ? 'Excluindo...' : 'Confirmar exclusão'}
          </button>
        </div>
      </div>
    );
  }

  function renderPickupControl() {
    if (pickupStatus === 'pendente') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ pickupStatus: 'a_caminho' })}
          disabled={pending}
        >
          {pending ? 'Atualizando status...' : 'Retirada: marcar a caminho'}
        </button>
      );
    }

    if (pickupStatus === 'a_caminho') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ pickupStatus: 'coletado' })}
          disabled={pending}
        >
          {pending ? 'Atualizando status...' : 'Retirada: marcar coletado'}
        </button>
      );
    }

    return <span className="status-done">Retirada: coletado</span>;
  }

  function renderReturnControl() {
    if (returnStatus === 'pendente') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ returnStatus: 'a_caminho' })}
          disabled={pending}
        >
          {pending ? 'Atualizando status...' : 'Devolução: marcar a caminho'}
        </button>
      );
    }

    if (returnStatus === 'a_caminho') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ returnStatus: 'entregue' })}
          disabled={pending}
        >
          {pending ? 'Atualizando status...' : 'Devolução: marcar entregue'}
        </button>
      );
    }

    return <span className="status-done">Devolução: entregue</span>;
  }

  const fullCard = (
    <article className={`record-card ${cardStateClass}${isActiveTrip ? ' record-card-active-trip' : ''}${compact ? ' record-card--in-modal' : ''}`}>
      <div className="record-card-heading">
        <div className="record-primary-name">
          <h2 className="record-pet-name">{record.pets.join(' · ')}</h2>
          {!compact && <p className="record-tutor">Tutor: {record.tutor}</p>}
        </div>
        <div className="record-card-statuses">
          {isActiveTrip ? (
            <span className="active-trip-badge">Em rota</span>
          ) : (
            <span className={`operational-status operational-status-${operationalStatusTone}`}>Status: {operationalStatus}</span>
          )}
          {renderNotifyButton('full')}
          {!compact && renderDeleteButton()}
        </div>
      </div>

      {editable && !readOnly && !isConcluded ? (
        <form className="details-edit-form" onSubmit={handleDetailsSubmit} noValidate>
          <div className="inline-detail">
            <div className="inline-detail-heading">
              <span className="detail-label">Tutor</span>
            </div>
            <p className="detail-value">{record.tutor || 'Não informado'}</p>
          </div>

          <div className="inline-detail" id={`address-edit-${record.id}`}>
            <div className="inline-detail-heading">
              <span className="detail-label">Endereço</span>
              <button type="button" className="pencil-button" onClick={() => toggleEditingField('address')} aria-label="Editar endereço" title="Editar endereço" aria-expanded={editingFields.address} aria-controls={`address-edit-${record.id}`} disabled={savingDetails}><span aria-hidden="true">✎</span></button>
            </div>
            {editingFields.address ? (
              <AddressFieldsGroup
                key={`address-fields-${record.id}`}
                ref={addressFieldsGroupRef}
                idPrefix={`address-${record.id}`}
                fields={addressFields}
                onFieldsChange={markAddressDirty}
                disabled={savingDetails}
                addressError={detailsErrors.address}
                onClearAddressError={() => setDetailsErrors((current) => ({ ...current, address: undefined }))}
                legacyLogradouroBlob={legacyLogradouroBlob}
                addressSeedKey={`${record.id}-${record.cep ?? 'none'}`}
                localityAutofillSeed={addressGroupAutofillSeed}
                deferLookupCepDigits={record.cep}
                onObservationsAppend={(fragment) => {
                  setObservations((current) => {
                    const next = appendObservationsFragment(current, fragment);
                    setDirtyFields((dirty) => ({
                      ...dirty,
                      observations: next !== (record.observations ?? ''),
                    }));
                    return next;
                  });
                }}
              />
            ) : (
              <p className="detail-value">
                {composedAddress || record.address || 'Não informado'}
              </p>
            )}
            {unlocatedFieldMessage && !detailsSavedNotice && (
              <p className="field-warning" id={`address-unlocated-${record.id}`} role="alert">
                {unlocatedFieldMessage}
              </p>
            )}
          </div>

          <div className="inline-detail" id={`pickup-date-edit-${record.id}`}>
            <div className="inline-detail-heading">
              <span className="detail-label">Data da coleta</span>
              <button
                type="button"
                className="pencil-button"
                onClick={() => toggleEditingField('pickupDate')}
                aria-label="Editar data da coleta"
                title="Editar data da coleta"
                aria-expanded={editingFields.pickupDate}
                aria-controls={`pickup-date-edit-${record.id}`}
                disabled={savingDetails}
              >
                <span aria-hidden="true">✎</span>
              </button>
            </div>
            {editingFields.pickupDate ? (
              <div className="form-field">
                <label className="sr-only" htmlFor={`pickupDate-${record.id}`}>Data da coleta</label>
                <input
                  id={`pickupDate-${record.id}`}
                  name="pickupDate"
                  type="date"
                  value={pickupDate}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPickupDate(value);
                    setDirtyFields((current) => ({ ...current, pickupDate: value !== record.pickupDate }));
                    setDetailsErrors((current) => ({ ...current, pickupDate: undefined }));
                  }}
                  aria-invalid={Boolean(detailsErrors.pickupDate)}
                  aria-describedby={detailsErrors.pickupDate ? `pickupDate-error-${record.id}` : undefined}
                  disabled={savingDetails}
                />
                {detailsErrors.pickupDate && <span className="field-error" id={`pickupDate-error-${record.id}`} role="alert">{detailsErrors.pickupDate}</span>}
              </div>
            ) : (
              <p className="detail-value">{formatPickupDate(pickupDate || 'Não informada')}</p>
            )}
          </div>

          <div className="inline-detail" id={`pickup-time-edit-${record.id}`}>
            <div className="inline-detail-heading">
              <span className="detail-label">Horário da coleta</span>
              <button
                type="button"
                className="pencil-button"
                onClick={() => toggleEditingField('pickupTime')}
                aria-label="Editar horário da coleta"
                title="Editar horário da coleta"
                aria-expanded={editingFields.pickupTime}
                aria-controls={`pickup-time-edit-${record.id}`}
                disabled={savingDetails}
              >
                <span aria-hidden="true">✎</span>
              </button>
            </div>
            {editingFields.pickupTime ? (
              <div className="form-field">
                <label className="sr-only" htmlFor={`pickupTime-${record.id}`}>Horário da coleta</label>
                <input
                  id={`pickupTime-${record.id}`}
                  name="pickupTime"
                  type="time"
                  value={pickupTime}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPickupTime(value);
                    setDirtyFields((current) => ({ ...current, pickupTime: value !== (record.pickupTime ?? '') }));
                    setDetailsErrors((current) => ({ ...current, pickupTime: undefined }));
                  }}
                  aria-invalid={Boolean(detailsErrors.pickupTime)}
                  aria-describedby={detailsErrors.pickupTime ? `pickupTime-error-${record.id}` : undefined}
                  disabled={savingDetails}
                />
                {detailsErrors.pickupTime && <span className="field-error" id={`pickupTime-error-${record.id}`} role="alert">{detailsErrors.pickupTime}</span>}
              </div>
            ) : (
              <p className="detail-value">{pickupTime || 'Não informado'}</p>
            )}
          </div>

          <div className="inline-detail record-pets-edit" id={`pets-edit-${record.id}`}>
            <div className="inline-detail-heading">
              <span className="detail-label">Pets</span>
              <button type="button" className="pencil-button" onClick={() => toggleEditingField('pets')} aria-label="Editar pets" title="Editar pets" aria-expanded={editingFields.pets} aria-controls={`pets-edit-${record.id}`} disabled={savingDetails}><span aria-hidden="true">✎</span></button>
            </div>
            {editingFields.pets ? (
              <div className="pet-edit-fields">
                {pets.map((pet, index) => (
                  <div className="pet-row" key={index}>
                    <label className="sr-only" htmlFor={`pets-${record.id}-${index}`}>Pet {index + 1}</label>
                    <input id={`pets-${record.id}-${index}`} type="text" maxLength={80} value={pet} onChange={(event) => { const next = pets.map((value, petIndex) => petIndex === index ? event.target.value : value); setPets(next); setDirtyFields((dirty) => ({ ...dirty, pets: next.join('\u0001') !== record.pets.join('\u0001') })); setDetailsErrors((current) => ({ ...current, pets: undefined })); }} aria-invalid={Boolean(detailsErrors.pets)} aria-describedby={detailsErrors.pets ? `pets-error-${record.id}` : undefined} disabled={savingDetails} />
                    <button type="button" className="secondary-button" onClick={() => { const next = pets.filter((_, petIndex) => petIndex !== index); setPets(next); setDirtyFields((dirty) => ({ ...dirty, pets: next.join('\u0001') !== record.pets.join('\u0001') })); }} disabled={savingDetails || pets.length <= 1}>Remover</button>
                  </div>
                ))}
                <button type="button" className="secondary-button add-pet-button" onClick={() => { const next = pets.length < 20 ? [...pets, ''] : pets; setPets(next); setDirtyFields((dirty) => ({ ...dirty, pets: next.join('\u0001') !== record.pets.join('\u0001') })); }} disabled={savingDetails || pets.length >= 20}>Adicionar pet</button>
                {detailsErrors.pets && <span className="field-error" id={`pets-error-${record.id}`} role="alert">{detailsErrors.pets}</span>}
              </div>
            ) : (
              <ul className="pet-list">
                {pets.map((pet, index) => <li className="pet-chip" key={`${pet}-${index}`}>{pet}</li>)}
              </ul>
            )}
          </div>

          <div className="inline-detail" id={`observations-edit-${record.id}`}>
            <div className="inline-detail-heading">
              <span className="detail-label">Observações</span>
              <button type="button" className="pencil-button" onClick={() => toggleEditingField('observations')} aria-label="Editar observações" title="Editar observações" aria-expanded={editingFields.observations} aria-controls={`observations-edit-${record.id}`} disabled={savingDetails}><span aria-hidden="true">✎</span></button>
            </div>
            {editingFields.observations ? (
              <div className="form-field">
                <label className="sr-only" htmlFor={`observations-${record.id}`}>Observações</label>
                <textarea id={`observations-${record.id}`} name="observations" rows={3} value={observations} onChange={(event) => { const value = event.target.value; setObservations(value); setDirtyFields((current) => ({ ...current, observations: value !== (record.observations ?? '') })); setDetailsErrors((current) => ({ ...current, observations: undefined })); }} aria-invalid={Boolean(detailsErrors.observations)} aria-describedby={
                  detailsErrors.observations
                    ? `observations-error-${record.id}`
                    : `observations-hint-${record.id}`
                } disabled={savingDetails} />
                <p className="field-hint" id={`observations-hint-${record.id}`}>
                  Bloco, apto, ponto de referência e outras orientações para o motorista.
                </p>
                {detailsErrors.observations && <span className="field-error" id={`observations-error-${record.id}`} role="alert">{detailsErrors.observations}</span>}
              </div>
            ) : <p className="detail-value">{observations || 'Nenhuma observação'}</p>}
          </div>

          <fieldset className="payment-fieldset details-payment" id={`payment-edit-${record.id}`}>
            <legend>
              Pagamento
              <button type="button" className="pencil-button legend-pencil" onClick={() => toggleEditingField('paymentStatus')} aria-label="Editar pagamento" title="Editar pagamento" aria-expanded={editingFields.paymentStatus} aria-controls={`payment-edit-${record.id}`} disabled={savingDetails}><span aria-hidden="true">✎</span></button>
            </legend>
            {editingFields.paymentStatus ? (
              <>
                <label className="radio-row"><input type="radio" name={`paymentStatus-${record.id}`} checked={paymentStatus === 'pago'} onChange={() => { const nextStatus: PaymentStatus = 'pago'; const originalStatus = record.paymentStatus ?? (record.paid ? 'pago' : 'pendente'); const originalAmount = record.outstandingAmount == null ? '' : String(record.outstandingAmount); setPaymentStatus(nextStatus); setOutstandingAmount(''); setDirtyFields((current) => ({ ...current, paymentStatus: nextStatus !== originalStatus, outstandingAmount: '' !== originalAmount })); setDetailsErrors((current) => ({ ...current, paid: undefined, paymentStatus: undefined, outstandingAmount: undefined })); }} disabled={savingDetails} />Pago</label>
                <label className="radio-row"><input type="radio" name={`paymentStatus-${record.id}`} checked={paymentStatus === 'pendente'} onChange={() => { const nextStatus: PaymentStatus = 'pendente'; const originalStatus = record.paymentStatus ?? (record.paid ? 'pago' : 'pendente'); setPaymentStatus(nextStatus); setDirtyFields((current) => ({ ...current, paymentStatus: nextStatus !== originalStatus })); setDetailsErrors((current) => ({ ...current, paid: undefined, paymentStatus: undefined })); }} disabled={savingDetails} />Pendente</label>
                <label className="radio-row"><input type="radio" name={`paymentStatus-${record.id}`} checked={paymentStatus === 'indo_para_banho'} onChange={() => { const nextStatus: PaymentStatus = 'indo_para_banho'; const originalStatus = record.paymentStatus ?? (record.paid ? 'pago' : 'pendente'); const originalAmount = record.outstandingAmount == null ? '' : String(record.outstandingAmount); setPaymentStatus(nextStatus); setOutstandingAmount(''); setDirtyFields((current) => ({ ...current, paymentStatus: nextStatus !== originalStatus, outstandingAmount: '' !== originalAmount })); setDetailsErrors((current) => ({ ...current, paid: undefined, paymentStatus: undefined, outstandingAmount: undefined })); }} disabled={savingDetails} />Indo para banho</label>
              </>
            ) : <span className={`payment-value${paymentStatus === 'pendente' ? ' payment-value-pending' : ''}`}>{paymentStatus === 'indo_para_banho' ? 'Indo para banho' : paymentStatus === 'pago' ? 'Pago' : 'Pendente'}</span>}
          </fieldset>

          {paymentStatus === 'pendente' && (
            <div className="inline-detail" id={`outstanding-edit-${record.id}`}>
              <div className="inline-detail-heading">
                <span className="detail-label">Valor pendente</span>
                <button type="button" className="pencil-button" onClick={() => toggleEditingField('outstandingAmount')} aria-label="Editar valor pendente" title="Editar valor pendente" aria-expanded={editingFields.outstandingAmount} aria-controls={`outstanding-edit-${record.id}`} disabled={savingDetails}><span aria-hidden="true">✎</span></button>
              </div>
              {editingFields.outstandingAmount ? (
                <div className="form-field">
                  <label className="sr-only" htmlFor={`outstanding-${record.id}`}>Valor pendente</label>
                  <input id={`outstanding-${record.id}`} name="outstandingAmount" type="number" min="0.01" step="0.01" value={outstandingAmount} onChange={(event) => { const value = event.target.value; const originalAmount = record.outstandingAmount == null ? '' : String(record.outstandingAmount); setOutstandingAmount(value); setDirtyFields((current) => ({ ...current, outstandingAmount: value !== originalAmount })); setDetailsErrors((current) => ({ ...current, outstandingAmount: undefined })); }} aria-invalid={Boolean(detailsErrors.outstandingAmount)} aria-describedby={detailsErrors.outstandingAmount ? `outstanding-error-${record.id}` : undefined} disabled={savingDetails} />
                  {detailsErrors.outstandingAmount && <span className="field-error" id={`outstanding-error-${record.id}`} role="alert">{detailsErrors.outstandingAmount}</span>}
                </div>
              ) : <p className="detail-value">{outstandingAmount ? Number(outstandingAmount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'Não informado'}</p>}
            </div>
          )}

          <div className="inline-detail" id={`delivery-fee-edit-${record.id}`}>
            <div className="inline-detail-heading">
              <span className="detail-label">Valor da tele</span>
              <button type="button" className="pencil-button" onClick={() => toggleEditingField('deliveryFeeAmount')} aria-label="Editar valor da tele" title="Editar valor da tele" aria-expanded={editingFields.deliveryFeeAmount} aria-controls={`delivery-fee-edit-${record.id}`} disabled={savingDetails}><span aria-hidden="true">✎</span></button>
            </div>
            {editingFields.deliveryFeeAmount ? (
              <div className="form-field">
                <label className="sr-only" htmlFor={`delivery-fee-${record.id}`}>Valor da tele</label>
                <input
                  id={`delivery-fee-${record.id}`}
                  name="deliveryFeeAmount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={deliveryFeeAmount}
                  onChange={(event) => {
                    const value = event.target.value;
                    const originalFee = record.deliveryFeeAmount == null ? '' : String(record.deliveryFeeAmount);
                    setDeliveryFeeAmount(value);
                    setDirtyFields((current) => ({ ...current, deliveryFeeAmount: value !== originalFee }));
                    setDetailsErrors((current) => ({ ...current, deliveryFeeAmount: undefined }));
                  }}
                  aria-invalid={Boolean(detailsErrors.deliveryFeeAmount)}
                  aria-describedby={detailsErrors.deliveryFeeAmount ? `delivery-fee-error-${record.id}` : undefined}
                  disabled={savingDetails}
                />
                {detailsErrors.deliveryFeeAmount && <span className="field-error" id={`delivery-fee-error-${record.id}`} role="alert">{detailsErrors.deliveryFeeAmount}</span>}
              </div>
            ) : (
              <p className="detail-value">
                {deliveryFeeAmount
                  ? Number(deliveryFeeAmount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                  : 'Não informado'}
              </p>
            )}
          </div>

          {detailsSavedNotice && (
            <p className="field-warning" role="status">
              {detailsSavedNotice}
            </p>
          )}
          {detailsError && <p className="status-error" role="alert">{detailsError}</p>}
          {hasUnsavedChanges && <div className="details-actions"><button type="submit" className="primary-button" disabled={savingDetails}>Salvar</button></div>}
        </form>
      ) : (
        <>
          <dl className="record-details">
            {compact ? (
              <div>
                <dt>Tutor</dt>
                <dd>{record.tutor || 'Não informado'}</dd>
              </div>
            ) : null}
            <div>
              <dt>Endereço</dt>
              <dd>
                <span className="record-address-row">
                  <span>{record.address || 'Não informado'}</span>
                  {!readOnly && !editable && record.address.trim() && (
                    <a
                      className="waze-navigation-icon"
                      href={buildWazeUrl(
                        record.address,
                        record.latitude != null && record.longitude != null
                          ? { latitude: record.latitude, longitude: record.longitude }
                          : null,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir endereço no Waze: ${record.address}`}
                      title="Abrir no Waze"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path d="M12 2 4.5 20l7.5-3.2 7.5 3.2L12 2Zm0 5.1 3.8 9.2-3.8-1.6-3.8 1.6L12 7.1Z" />
                      </svg>
                      <span>Abrir no Waze</span>
                    </a>
                  )}
                </span>
              </dd>
              {/* Reception-only: driver cards are not editable and must not ask to “salvar de novo”. */}
              {editable && !readOnly && unlocatedFieldMessage && (
                <p className="field-warning" role="alert">
                  {unlocatedFieldMessage}
                </p>
              )}
            </div>
            <div><dt>Data da coleta</dt><dd>{formatPickupDate(record.pickupDate || 'Não informada')}</dd></div>
            <div><dt>Horário da coleta</dt><dd>{record.pickupTime || 'Não informado'}</dd></div>
            {record.observations && <div><dt>Observações</dt><dd>{record.observations}</dd></div>}
            <div><dt>Pagamento</dt><dd className={(record.paymentStatus ?? (record.paid ? 'pago' : 'pendente')) === 'pendente' ? 'payment-value-pending' : ''}>{(record.paymentStatus ?? (record.paid ? 'pago' : 'pendente')) === 'indo_para_banho' ? 'Indo para banho' : (record.paymentStatus ?? (record.paid ? 'pago' : 'pendente')) === 'pago' ? 'Pago' : 'Pendente'}</dd></div>
            {(record.paymentStatus ?? (record.paid ? 'pago' : 'pendente')) === 'pendente' && record.outstandingAmount != null && <div><dt>Valor pendente</dt><dd>{record.outstandingAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</dd></div>}
            <div><dt>Valor da tele</dt><dd>{record.deliveryFeeAmount != null ? record.deliveryFeeAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'Não informado'}</dd></div>
          </dl>
        </>
      )}

      <section className="record-estimate" aria-label="Estimativa de deslocamento até o tutor">
        <p className="record-estimate-title">Deslocamento loja → tutor (ida e volta)</p>
        <dl className="record-details record-estimate-details">
          <div>
            <dt>Distância estimada</dt>
            <dd>{formatRoundTripDistanceDisplay(record)}</dd>
          </div>
          <div>
            <dt>Tempo estimado</dt>
            <dd>{formatRoundTripDurationDisplay(record)}</dd>
          </div>
        </dl>
      </section>

      {(!editable || readOnly || isConcluded) && (
        <div className="record-pets">
          <span className="pets-label">Pets</span>
          <ul className="pet-list">
            {record.pets.map((pet, index) => (
              <li className="pet-chip" key={`${pet}-${index}`}>{pet}</li>
            ))}
          </ul>
        </div>
      )}

      {showStatusControls && !readOnly && !editable && !isConcluded && (
        <div className="status-controls" aria-busy={pending}>
          {renderPickupControl()}
          {renderReturnControl()}
        </div>
      )}

      {(readOnly || isConcluded) && (
        <div className="completed-status" aria-label="Cadastro concluído">
          <span className="status-done">Concluído</span>
          <span>Retirada coletada · Devolução entregue</span>
        </div>
      )}

      {notifyMessage && <p className="form-success" role="status">{notifyMessage}</p>}
      {notifyError && <p className="status-error" role="alert">{notifyError}</p>}
      {error && (
        <p className="status-error" role="alert">
          Não foi possível atualizar o status.
        </p>
      )}

      {!compact && onDelete && deleteConfirmOpen && (
        <div className="record-card-delete-actions">
          {renderDeleteConfirmation()}
        </div>
      )}

      {compact && onDelete && (
        <div className="record-card-modal-footer">
          {deleteConfirmOpen ? renderDeleteConfirmation() : renderDeleteButton()}
        </div>
      )}

    </article>
  );

  if (!compact) return fullCard;

  const detailsTitleId = `record-details-title-${record.id}`;

  return (
    <>
      <article className={`record-card record-card--compact ${cardStateClass}${isActiveTrip ? ' record-card-active-trip' : ''}`}>
        <div className="record-card-compact-top">
          <div className="record-card-compact-identity">
            <p className="record-compact-time">
              <span className="sr-only">Horário da coleta: </span>
              {record.pickupTime || 'Sem horário'}
            </p>
            <h2 className="record-pet-name">{record.pets.join(' · ') || 'Sem pets'}</h2>
            <p className="record-compact-tutor"><span className="sr-only">Tutor: </span>{record.tutor}</p>
            <p className="record-compact-address"><span className="sr-only">Endereço: </span>{record.address}</p>
            {!detailsOpen && unlocatedFieldMessage && (
              <p className="field-warning record-compact-unlocated" role="alert">
                {unlocatedFieldMessage}
              </p>
            )}
          </div>
        </div>
        <div className="record-card-compact-badges" aria-label="Status e pagamento">
          {isActiveTrip ? (
            <span className="active-trip-badge">Em rota</span>
          ) : (
            <span className={`operational-status operational-status-${operationalStatusTone}`}>
              {operationalStatus}
            </span>
          )}
          <span
            className={`payment-chip payment-chip--${record.paymentStatus ?? (record.paid ? 'pago' : 'pendente')}`}
          >
            {(record.paymentStatus ?? (record.paid ? 'pago' : 'pendente')) === 'indo_para_banho'
              ? 'Indo para banho'
              : (record.paymentStatus ?? (record.paid ? 'pago' : 'pendente')) === 'pago'
                ? 'Pago'
                : 'Pendente'}
          </span>
          <button
            ref={detailsToggleRef}
            type="button"
            className="record-card-details-toggle"
            onClick={() => setDetailsOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={detailsOpen}
          >
            Exibir detalhes
          </button>
        </div>
        {!detailsOpen && canNotifyDriver ? (
          <div className="record-card-compact-actions">
            {renderNotifyButton('compact')}
          </div>
        ) : null}
        {!detailsOpen && notifyMessage && <p className="form-success" role="status">{notifyMessage}</p>}
        {!detailsOpen && notifyError && <p className="status-error" role="alert">{notifyError}</p>}
      </article>

      {detailsOpen && createPortal(
        <div className="modal-backdrop" onMouseDown={handleDetailsBackdropMouseDown}>
          <div
            className="modal-dialog record-details-modal"
            ref={detailsDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={detailsTitleId}
          >
            <div className="modal-header">
              <h2 className="modal-title" id={detailsTitleId}>
                Detalhes do cadastro
              </h2>
              <button
                type="button"
                className="modal-close-button"
                onClick={requestCloseDetails}
                disabled={savingDetails}
                aria-label="Fechar detalhes"
                title="Fechar detalhes"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </div>

            {fullCard}

            {discardDetailsOpen && (
              <div
                className="discard-confirmation"
                role="alertdialog"
                aria-labelledby={`record-details-discard-title-${record.id}`}
                aria-describedby={`record-details-discard-description-${record.id}`}
              >
                <h3 className="discard-confirmation-title" id={`record-details-discard-title-${record.id}`}>
                  Descartar alterações não salvas?
                </h3>
                <p className="discard-confirmation-text" id={`record-details-discard-description-${record.id}`}>
                  Os dados editados serão perdidos.
                </p>
                <div className="discard-confirmation-actions">
                  <button
                    ref={keepEditingDetailsRef}
                    type="button"
                    className="secondary-button"
                    onClick={handleKeepEditingDetails}
                  >
                    Continuar editando
                  </button>
                  <button type="button" className="danger-button" onClick={handleDiscardDetails}>
                    Descartar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
