import { useEffect, useRef, useState } from 'react';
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
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    formRef.current?.focusTutor();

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

  function handleClose(): void {
    if (savingRef.current) return;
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
          <h2 className="modal-title" id="pet-registration-title">
            Novo cadastro
          </h2>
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

        <PetRegistrationForm
          ref={formRef}
          idPrefix="registration"
          className="modal-form"
          onCreated={handleCreated}
          onCancel={handleClose}
          onSavingChange={handleSavingChange}
        />
      </div>
    </div>
  );
}
