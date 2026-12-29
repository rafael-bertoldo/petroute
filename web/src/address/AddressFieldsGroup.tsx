import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { maskCepInput } from './cep';
import {
  EMPTY_AUTOFILL_FLAGS,
  markLocalityUserEdited,
  type LocalityAutofillFlags,
  type LocalityAutofillKey,
} from './autofillProvenance';
import type { AddressFieldValues } from './types';
import { CEP_HELP_COPY, VIACEP_LOADING_COPY } from './viacep';
import { useAddressCepLookup } from './useAddressCepLookup';

export type AddressFieldsGroupHandle = {
  getPersistedCep: () => string | null | undefined;
};

export type AddressFieldsGroupProps = {
  idPrefix: string;
  fields: AddressFieldValues;
  onFieldsChange: (next: AddressFieldValues) => void;
  disabled?: boolean;
  addressError?: string;
  onClearAddressError?: () => void;
  afterFields?: ReactNode;
  fetchImpl?: typeof fetch;
  legacyLogradouroBlob?: boolean;
  /** Bumps when parent reseeds address (reopen record, tutor suggestion). */
  addressSeedKey?: string;
  localityAutofillSeed?: LocalityAutofillFlags;
  /** Persisted 8-digit CEP to defer lookup until the user changes CEP. */
  deferLookupCepDigits?: string | null;
  onObservationsAppend?: (fragment: string) => void;
};

const LOCALITY_FIELD_KEYS: LocalityAutofillKey[] = ['logradouro', 'bairro', 'cidade', 'uf'];

const AddressFieldsGroup = forwardRef<AddressFieldsGroupHandle, AddressFieldsGroupProps>(
  function AddressFieldsGroup(
    {
      idPrefix,
      fields,
      onFieldsChange,
      disabled = false,
      addressError,
      onClearAddressError,
      afterFields,
      fetchImpl,
      legacyLogradouroBlob = false,
      addressSeedKey,
      localityAutofillSeed,
      deferLookupCepDigits = null,
      onObservationsAppend,
    },
    ref,
  ) {
    const groupId = useId();
    const numeroRef = useRef<HTMLInputElement>(null);
    const [autofilled, setAutofilled] = useState<LocalityAutofillFlags>(
      localityAutofillSeed ?? EMPTY_AUTOFILL_FLAGS,
    );
    const lastSeedKeyRef = useRef<string | undefined>(addressSeedKey);

    useEffect(() => {
      if (addressSeedKey === undefined) return;
      if (lastSeedKeyRef.current === addressSeedKey) return;
      lastSeedKeyRef.current = addressSeedKey;
      setAutofilled(localityAutofillSeed ?? EMPTY_AUTOFILL_FLAGS);
    }, [addressSeedKey, localityAutofillSeed]);

    const { loading, statusHint, focusNumeroAfterLookup, getPersistedCep, notifyCepEditedByUser } =
      useAddressCepLookup({
        fields,
        onFieldsChange,
        autofilled,
        onAutofilledChange: setAutofilled,
        disabled,
        fetchImpl,
        legacyLogradouroBlob,
        deferLookupCepDigits,
        onObservationsAppend,
      });

    useImperativeHandle(ref, () => ({ getPersistedCep }), [getPersistedCep]);

    useEffect(() => {
      if (!focusNumeroAfterLookup) return;
      numeroRef.current?.focus();
    }, [focusNumeroAfterLookup]);

    const cepHelpId = `${idPrefix}-cep-help`;
    const cepStatusId = `${idPrefix}-cep-status`;
    const cepErrorId = `${idPrefix}-address-error`;
    const cepDescribedBy =
      [cepHelpId, loading ? cepStatusId : null, statusHint ? cepStatusId : null, addressError ? cepErrorId : null]
        .filter(Boolean)
        .join(' ') || undefined;

    function patchField<K extends keyof AddressFieldValues>(key: K, value: AddressFieldValues[K]): void {
      onClearAddressError?.();
      if (key === 'cep') {
        notifyCepEditedByUser();
      }
      if (LOCALITY_FIELD_KEYS.includes(key as LocalityAutofillKey)) {
        setAutofilled((current) => markLocalityUserEdited(current, key as LocalityAutofillKey));
      }
      onFieldsChange({ ...fields, [key]: value });
    }

    return (
      <div className="address-fields-group" role="group" aria-labelledby={groupId}>
        <span className="sr-only" id={groupId}>
          Endereço de coleta
        </span>

        <div className="form-field address-cep-field">
          <label htmlFor={`${idPrefix}-cep`}>CEP</label>
          <input
            id={`${idPrefix}-cep`}
            name="cep"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            value={fields.cep}
            onChange={(event) => patchField('cep', maskCepInput(event.target.value))}
            aria-describedby={cepDescribedBy}
            aria-invalid={Boolean(addressError)}
            disabled={disabled}
          />
          <p className="field-hint" id={cepHelpId}>
            {CEP_HELP_COPY}
          </p>
          {loading ? (
            <p className="field-hint" id={cepStatusId} role="status">
              {VIACEP_LOADING_COPY}
            </p>
          ) : null}
          {!loading && statusHint ? (
            <p className="field-hint" id={cepStatusId} role="status">
              {statusHint}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-logradouro`}>Logradouro</label>
          <input
            id={`${idPrefix}-logradouro`}
            name="logradouro"
            type="text"
            autoComplete="address-line1"
            value={fields.logradouro}
            onChange={(event) => patchField('logradouro', event.target.value)}
            aria-invalid={Boolean(addressError)}
            disabled={disabled}
          />
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-numero`}>Número</label>
          <input
            ref={numeroRef}
            id={`${idPrefix}-numero`}
            name="numero"
            type="text"
            autoComplete="off"
            value={fields.numero}
            onChange={(event) => patchField('numero', event.target.value)}
            aria-invalid={Boolean(addressError)}
            disabled={disabled}
          />
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-bairro`}>Bairro</label>
          <input
            id={`${idPrefix}-bairro`}
            name="bairro"
            type="text"
            autoComplete="off"
            value={fields.bairro}
            onChange={(event) => patchField('bairro', event.target.value)}
            disabled={disabled}
          />
        </div>

        <div className="form-row">
          <div className="form-field">
            <label htmlFor={`${idPrefix}-cidade`}>Cidade</label>
            <input
              id={`${idPrefix}-cidade`}
              name="cidade"
              type="text"
              autoComplete="address-level2"
              value={fields.cidade}
              onChange={(event) => patchField('cidade', event.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="form-field address-uf-field">
            <label htmlFor={`${idPrefix}-uf`}>UF</label>
            <input
              id={`${idPrefix}-uf`}
              name="uf"
              type="text"
              autoComplete="address-level1"
              value={fields.uf}
              onChange={(event) => patchField('uf', event.target.value.toUpperCase().slice(0, 2))}
              disabled={disabled}
            />
          </div>
        </div>

        {addressError ? (
          <span className="field-error" id={cepErrorId} role="alert">
            {addressError}
          </span>
        ) : null}

        {afterFields}
      </div>
    );
  },
);

export default AddressFieldsGroup;