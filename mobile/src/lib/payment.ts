/**
 * Payment labels and money formatting for the driver screens.
 *
 * `formatBrl` deliberately avoids `Intl`/`toLocaleString`: Hermes, Android and
 * iOS do not ship the same ICU data, so the output would not be deterministic
 * across targets. The formatter is a pure function with fixed separators
 * (`1.234,56`) and always two decimals.
 */

import type { PaymentStatus } from '../api/types';

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pago: 'Pago',
  pendente: 'Pendente',
  indo_para_banho: 'Indo para banho',
};

export type PaymentInput = {
  paymentStatus?: PaymentStatus | null;
  paid?: boolean | null;
};

/**
 * Resolves the payment status the same way as the web card: the explicit
 * `paymentStatus` wins, and `paid` is only a fallback for payloads without it.
 */
export function resolvePaymentStatus({
  paymentStatus,
  paid,
}: PaymentInput): PaymentStatus {
  if (
    paymentStatus === 'pago' ||
    paymentStatus === 'pendente' ||
    paymentStatus === 'indo_para_banho'
  ) {
    return paymentStatus;
  }

  return paid ? 'pago' : 'pendente';
}

/** `Pago` / `Pendente` / `Indo para banho` (MOBILE.md §3.7). */
export function getPaymentLabel(input: PaymentInput): string {
  return PAYMENT_STATUS_LABELS[resolvePaymentStatus(input)];
}

/**
 * Formats an amount as Brazilian reais without `Intl`:
 * `1234.56` → `R$ 1.234,56`, `12.5` → `R$ 12,50`, `0` → `R$ 0,00`.
 * The currency symbol comes first and negative values keep the sign before it.
 */
export function formatBrl(amount: number): string {
  if (!Number.isFinite(amount)) {
    return 'R$ 0,00';
  }

  const sign = amount < 0 ? '-' : '';
  const [whole, cents] = Math.abs(amount).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  return `${sign}R$ ${grouped},${cents}`;
}
