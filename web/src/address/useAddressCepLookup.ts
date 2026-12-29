import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyViaCepCityWide,
  applyViaCepWithProvenance,
  clearAutofilledLocalityFields,
  EMPTY_AUTOFILL_FLAGS,
  isViaCepLocalityPartial,
  type LocalityAutofillFlags,
} from './autofillProvenance';
import type { CepLookupOutcomeMap } from './resolvePersistedCep';
import { resolvePersistedCep } from './resolvePersistedCep';
import { cepDigitsFromMasked } from './cep';
import { fetchViaCep } from './viacep';
import type { AddressFieldValues, ViaCepLookupFailureReason } from './types';
import {
  LEGACY_NUMERO_UNCERTAIN_COPY,
  VIACEP_CITY_WIDE_COPY,
  VIACEP_HINT_COPY,
  VIACEP_LOADING_COPY,
} from './viacep';

export type AddressCepLookupState = {
  loading: boolean;
  statusHint: string | null;
  focusNumeroAfterLookup: boolean;
  getPersistedCep: () => string | null | undefined;
  /** Call when the user edits CEP so a deferred seed lookup is not skipped. */
  notifyCepEditedByUser: () => void;
};

type Options = {
  fields: AddressFieldValues;
  onFieldsChange: (next: AddressFieldValues) => void;
  autofilled: LocalityAutofillFlags;
  onAutofilledChange: (next: LocalityAutofillFlags) => void;
  disabled?: boolean;
  fetchImpl?: typeof fetch;
  legacyLogradouroBlob?: boolean;
  deferLookupCepDigits?: string | null;
  onObservationsAppend?: (fragment: string) => void;
};

export function useAddressCepLookup({
  fields,
  onFieldsChange,
  autofilled,
  onAutofilledChange,
  disabled = false,
  fetchImpl,
  legacyLogradouroBlob = false,
  deferLookupCepDigits = null,
  onObservationsAppend,
}: Options): AddressCepLookupState {
  const [loading, setLoading] = useState(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [focusNumeroAfterLookup, setFocusNumeroAfterLookup] = useState(false);
  const [deferLookupActive, setDeferLookupActive] = useState<string | null>(deferLookupCepDigits);

  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const autofilledRef = useRef(autofilled);
  autofilledRef.current = autofilled;
  const legacyBlobRef = useRef(legacyLogradouroBlob);
  legacyBlobRef.current = legacyLogradouroBlob;
  const lookupOutcomesRef = useRef<CepLookupOutcomeMap>(new Map());
  const onObservationsAppendRef = useRef(onObservationsAppend);
  onObservationsAppendRef.current = onObservationsAppend;

  useEffect(() => {
    setDeferLookupActive(deferLookupCepDigits);
  }, [deferLookupCepDigits]);

  const getPersistedCep = useCallback((): string | null | undefined => {
    return resolvePersistedCep(fieldsRef.current.cep, lookupOutcomesRef.current);
  }, []);

  const notifyCepEditedByUser = useCallback(() => {
    setDeferLookupActive(null);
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

    if (digits.length === 8 && deferLookupActive === digits) {
      lookupOutcomesRef.current.set(digits, 'success');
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

          if (isViaCepLocalityPartial(result.data) && result.data.localidade.trim()) {
            const applied = applyViaCepCityWide(current, currentAutofilled, result.data);
            onFieldsChange(applied.fields);
            onAutofilledChange(applied.autofilled);
            setStatusHint(VIACEP_CITY_WIDE_COPY);
            return;
          }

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

          const appendFragment = applied.legacyMeta?.observationsAppend;
          if (appendFragment) {
            onObservationsAppendRef.current?.(appendFragment);
          }

          if (applied.legacyMeta?.showNumeroUncertainHint) {
            setStatusHint(LEGACY_NUMERO_UNCERTAIN_COPY);
          } else {
            setStatusHint(null);
          }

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
  }, [fields.cep, disabled, fetchImpl, onAutofilledChange, onFieldsChange, deferLookupActive]);

  return { loading, statusHint, focusNumeroAfterLookup, getPersistedCep, notifyCepEditedByUser };
}