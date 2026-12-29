import { useEffect, useRef, useState } from 'react';
import { applyViaCepResult } from './applyViaCepResult';
import { cepDigitsFromMasked } from './cep';
import { fetchViaCep } from './viacep';
import type { AddressFieldValues, ViaCepLookupFailureReason } from './types';
import { VIACEP_HINT_COPY, VIACEP_LOADING_COPY } from './viacep';

export type AddressCepLookupState = {
  loading: boolean;
  statusHint: string | null;
  focusNumeroAfterLookup: boolean;
};

type Options = {
  fields: AddressFieldValues;
  onFieldsChange: (next: AddressFieldValues) => void;
  disabled?: boolean;
  fetchImpl?: typeof fetch;
};

export function useAddressCepLookup({
  fields,
  onFieldsChange,
  disabled = false,
  fetchImpl,
}: Options): AddressCepLookupState {
  const [loading, setLoading] = useState(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [focusNumeroAfterLookup, setFocusNumeroAfterLookup] = useState(false);

  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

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
          const current = fieldsRef.current;
          onFieldsChange(applyViaCepResult(current, result.data));
          setStatusHint(null);
          if (!current.numero.trim()) {
            setFocusNumeroAfterLookup(true);
          }
        } else {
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
  }, [fields.cep, disabled, fetchImpl, onFieldsChange]);

  return { loading, statusHint, focusNumeroAfterLookup };
}