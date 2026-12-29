export function normalizeCepDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 8);
}

export function formatCepMask(digits: string): string {
  const normalized = normalizeCepDigits(digits);
  if (normalized.length <= 5) return normalized;
  return `${normalized.slice(0, 5)}-${normalized.slice(5)}`;
}

/** Applies mask while typing or pasting into the CEP input. */
export function maskCepInput(raw: string): string {
  return formatCepMask(raw);
}

export function cepDigitsFromMasked(masked: string): string | null {
  const digits = normalizeCepDigits(masked);
  return digits.length === 8 ? digits : null;
}