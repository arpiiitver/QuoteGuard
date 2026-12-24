import type { QuoteField, QuoteTerms } from '@quoteguard/core';

export const FIELDS: QuoteField[] = [
  'supplier', 'quantity', 'unitPrice', 'currency', 'leadTimeDays', 'paymentDays', 'freightCost', 'otherFees',
];

export interface Counts {
  tp: number;
  fp: number;
  fn: number;
}

function matches(field: QuoteField, predicted: QuoteTerms, gold: QuoteTerms): boolean {
  const a = predicted[field];
  const b = gold[field];
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= Math.abs(b) * 1e-4;
  const clean = (value: unknown) => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
  return clean(a) === clean(b);
}

/**
 * Micro-averaged field scoring. A wrong value is both a false positive and a false negative.
 * A zero or null fee total both mean "no other fees", so neither is penalised for that field.
 */
export function scoreQuote(predicted: QuoteTerms, gold: QuoteTerms): Record<string, Counts> {
  const result: Record<string, Counts> = {};
  for (const field of FIELDS) {
    const predictedNull = predicted[field] === null || (field === 'otherFees' && predicted[field] === 0);
    const goldNull = gold[field] === null;
    const correct = !predictedNull && !goldNull && matches(field, predicted, gold);
    result[field] = { tp: correct ? 1 : 0, fp: !predictedNull && !correct ? 1 : 0, fn: !goldNull && !correct ? 1 : 0 };
  }
  return result;
}

export function f1({ tp, fp, fn }: Counts): number {
  return tp === 0 ? 0 : (2 * tp) / (2 * tp + fp + fn);
}

export function add(a: Counts, b: Counts): Counts {
  return { tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn };
}
