import type { AddressFieldValues } from './types';
import { formatCepMask, normalizeCepDigits } from './cep';

export function composeAddress(fields: AddressFieldValues): string {
  const logradouro = fields.logradouro.trim();
  const numero = fields.numero.trim();
  const complemento = fields.complemento.trim();
  const bairro = fields.bairro.trim();
  const cidade = fields.cidade.trim();
  const uf = fields.uf.trim().toUpperCase();
  const cepDigits = normalizeCepDigits(fields.cep);
  const cepMasked = cepDigits.length === 8 ? formatCepMask(cepDigits) : '';

  const streetLine: string[] = [];
  if (logradouro) streetLine.push(logradouro);
  if (numero) streetLine.push(numero);
  if (complemento) streetLine.push(complemento);
  const streetPart = streetLine.join(', ');

  const cityLine: string[] = [];
  if (bairro) cityLine.push(bairro);
  if (cidade) cityLine.push(cidade);
  let cityPart = cityLine.join(', ');
  if (uf) {
    cityPart = cityPart ? `${cityPart} - ${uf}` : uf;
  }

  let result = '';
  if (streetPart && cityPart) {
    result = `${streetPart} - ${cityPart}`;
  } else if (streetPart) {
    result = streetPart;
  } else if (cityPart) {
    result = cityPart;
  }

  if (cepMasked) {
    result = result ? `${result}, ${cepMasked}` : cepMasked;
  }

  return result;
}