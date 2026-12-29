import type { AddressFieldValues } from './types';

/** `{logradouro}, {numero} - {bairro}, {cidade}` — no CEP, UF, or complement. */
export function composeAddress(fields: AddressFieldValues): string {
  const logradouro = fields.logradouro.trim();
  const numero = fields.numero.trim();
  const bairro = fields.bairro.trim();
  const cidade = fields.cidade.trim();

  let streetPart = logradouro;
  if (logradouro && numero) {
    streetPart = `${logradouro}, ${numero}`;
  } else if (!logradouro && numero) {
    streetPart = numero;
  }

  const localityParts: string[] = [];
  if (bairro) localityParts.push(bairro);
  if (cidade) localityParts.push(cidade);
  const localityPart = localityParts.join(', ');

  if (streetPart && localityPart) return `${streetPart} - ${localityPart}`;
  if (streetPart) return streetPart;
  return localityPart;
}