import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { PetRecord } from '../types';
import PetRegistrationForm, { type PetRegistrationFormHandle } from './PetRegistrationForm';

type PetRegistrationModalProps = {
  open: boolean;
  onClose: () => void;
  onCreated: (record: PetRecord) => void;
};

export default function PetRegistrationModal({
  open,
  onClose,
  onCreated,
}: PetRegistrationModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<PetRegistrationFormHandle>(null);
  const keepEditingButtonRef = useRef<HTMLButtonElement>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmOpen(false);
      return;
    }

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    formRef.current?.focusTutor();

    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !savingRef.current) {
        event.preventDefault();
        if (confirmOpen) {
          setConfirmOpen(false);
          formRef.current?.focusTutor();
          return;
        }
        requestClose();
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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, confirmOpen, onClose]);

  useEffect(() => {
    if (confirmOpen) keepEditingButtonRef.current?.focus();
  }, [confirmOpen]);

  function requestClose(): void {
    if (savingRef.current) return;
    if (formRef.current?.isDirty()) {
      setConfirmOpen(true);
      return;
    }
    onClose();
  }

  function handleBackdropMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    if (event.target !== event.currentTarget) return;
    if (confirmOpen) return;
    requestClose();
  }

  function handleKeepEditing(): void {
    setConfirmOpen(false);
    formRef.current?.focusTutor();
  }

  function handleDiscard(): void {
    setConfirmOpen(false);
    onClose();
  }

  function handleSavingChange(next: boolean): void {
    savingRef.current = next;
    setSaving(next);
  }

  function handleCreated(record: PetRecord): void {
    onCreated(record);
    onClose();
  }

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropMouseDown}>
      <div
        className="modal-dialog registration-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pet-registration-title"
      >
        <div className="modal-header">
          <h2 className="modal-title" id="pet-registration-title">
            Novo cadastro
          </h2>
          <button
            type="button"
            className="modal-close-button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Fechar cadastro"
            title="Fechar cadastro"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>

        <PetRegistrationForm
          ref={formRef}
          idPrefix="registration"
          className="modal-form"
          onCreated={handleCreated}
          onCancel={requestClose}
          onSavingChange={handleSavingChange}
        />

        {confirmOpen && (
          <div
            className="discard-confirmation"
            role="alertdialog"
            aria-labelledby="registration-discard-title"
            aria-describedby="registration-discard-description"
          >
            <h3 className="discard-confirmation-title" id="registration-discard-title">
              Descartar cadastro não salvo?
            </h3>
            <p className="discard-confirmation-text" id="registration-discard-description">
              Os dados preenchidos serão perdidos.
            </p>
            <div className="discard-confirmation-actions">
              <button
                ref={keepEditingButtonRef}
                type="button"
                className="secondary-button"
                onClick={handleKeepEditing}
              >
                Continuar editando
              </button>
              <button type="button" className="danger-button" onClick={handleDiscard}>
                Descartar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
