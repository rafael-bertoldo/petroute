import {
  applyViaCepWithProvenance,
  EMPTY_AUTOFILL_FLAGS,
  type LocalityAutofillFlags,
} from './autofillProvenance';
import type { AddressFieldValues, ViaCepData } from './types';

/** Fills structured fields from ViaCEP without wiping typed values or applying blanks. */
export function applyViaCepResult(
  fields: AddressFieldValues,
  data: ViaCepData,
  autofilled: LocalityAutofillFlags = EMPTY_AUTOFILL_FLAGS,
): AddressFieldValues {
  return applyViaCepWithProvenance(fields, autofilled, data).fields;
}