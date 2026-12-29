import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyViaCepWithProvenance,
  clearAutofilledLocalityFields,
  EMPTY_AUTOFILL_FLAGS,
  isViaCepLocalityPartial,
  type LocalityAutofillFlags,
} from './autofillProvenance';
import type { CepLookupOutcome, CepLookupOutcomeMap } from './resolvePersistedCep';
import { resolvePersistedCep } from './resolvePersistedCep';
import { cepDigitsFromMasked } from './cep';
import { fetchViaCep } from './viacep';
import type { AddressFieldValues, ViaCepLookupFailureReason } from './types';
import { VIACEP_HINT_COPY, VIACEP_LOADING_COPY } from './viacep';

export type AddressCepLookupState = {
  loading: boolean;
  statusHint: string | null;
  focusNumeroAfterLookup: boolean;
  getPersistedCep: () => string | null | undefined;
};

type Options = {
  fields: AddressFieldValues;
  onFieldsChange: (next: AddressFieldValues) => void;
  autofilled: LocalityAutofillFlags;
  onAutofilledChange: (next: LocalityAutofillFlags) => void;
  disabled?: boolean;
  fetchImpl?: typeof fetch;
  /** Whole legacy address string still in logradouro (no structured seed). */
  legacyLogradouroBlob?: boolean;
};

export function useAddressCepLookup({
  fields,
  onFieldsChange,
  autofilled,
  onAutofilledChange,
  disabled = false,
  fetchImpl,
  legacyLogradouroBlob = false,
}: Options): AddressCepLookupState {
  const [loading, setLoading] = useState(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [focusNumeroAfterLookup, setFocusNumeroAfterLookup] = useState(false);

  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const autofilledRef = useRef(autofilled);
  autofilledRef.current = autofilled;
  const legacyBlobRef = useRef(legacyLogradouroBlob);
  legacyBlobRef.current = legacyLogradouroBlob;
  const lookupOutcomesRef = useRef<CepLookupOutcomeMap>(new Map());

  const getPersistedCep = useCallback((): string | null | undefined => {
    return resolvePersistedCep(fieldsRef.current.cep, lookupOutcomesRef.current);
  }, []);

  useEffect(() => {
    if (disabled) {
      abortRef.current?.abort();
      abortRef.current = null;
      setLoading(false);
      return;
    }

    const digits = cepDigitsFromMasked(fields.cep);
    if (!digits) {
      abortRef.current?.abort();
      abortRef.current = null;
      setLoading(false);
      setStatusHint(null);
      return;
    }

    const requestId = ++requestIdRef.current;
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;

    setLoading(true);
    setStatusHint(VIACEP_LOADING_COPY);
    setFocusNumeroAfterLookup(false);

    void fetchViaCep(digits, { signal: controller.signal, fetchImpl })
      .then((result) => {
        if (requestId !== requestIdRef.current) return;

        if (result.ok) {
          lookupOutcomesRef.current.set(digits, 'success');
          const current = fieldsRef.current;
          const currentAutofilled = autofilledRef.current;

          if (isViaCepLocalityPartial(result.data)) {
            const cleared = clearAutofilledLocalityFields(current, currentAutofilled);
            onFieldsChange(cleared);
            onAutofilledChange(EMPTY_AUTOFILL_FLAGS);
            setStatusHint(VIACEP_HINT_COPY.not_found);
            return;
          }

          const applied = applyViaCepWithProvenance(current, currentAutofilled, result.data, {
            legacyLogradouroBlob: legacyBlobRef.current,
          });
          onFieldsChange(applied.fields);
          onAutofilledChange(applied.autofilled);
          setStatusHint(null);
          if (!applied.fields.numero.trim()) {
            setFocusNumeroAfterLookup(true);
          }
        } else {
          lookupOutcomesRef.current.set(digits, result.reason as ViaCepLookupFailureReason);
          if (result.reason === 'not_found') {
            const current = fieldsRef.current;
            const currentAutofilled = autofilledRef.current;
            const cleared = clearAutofilledLocalityFields(current, currentAutofilled);
            onFieldsChange(cleared);
            onAutofilledChange(EMPTY_AUTOFILL_FLAGS);
          }
          setStatusHint(VIACEP_HINT_COPY[result.reason as ViaCepLookupFailureReason]);
        }
      })
      .finally(() => {
        if (requestId !== requestIdRef.current) return;
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [fields.cep, disabled, fetchImpl, onAutofilledChange, onFieldsChange]);

  return { loading, statusHint, focusNumeroAfterLookup, getPersistedCep };
}