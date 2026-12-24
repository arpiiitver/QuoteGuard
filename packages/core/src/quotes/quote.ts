import { z } from 'zod';

const evidence = z.string().describe('Exact words copied from the document that state this');

/**
 * What the model fills in: terms as written, never converted. Small models read
 * "3 weeks" correctly but often return 3 when asked for days, so code converts.
 * Evidence comes first in each object, so the model copies the words before the number.
 */
export const statedQuoteSchema = z.object({
  supplier: z.string().describe('Name of the company sending the quote'),
  quantity: z.object({ evidence, amount: z.number() }).nullable(),
  unitPrice: z
    .object({
      evidence,
      amount: z.number().describe('The price number exactly as written'),
      perUnits: z.number().describe('How many units that price covers: 1 for "each", 100 for "per 100"'),
    })
    .nullable(),
  currency: z.string().nullable().describe('ISO 4217 code, for example USD, EUR, INR'),
  leadTime: z
    .object({
      evidence,
      amount: z.number().describe('For a range, the longer end'),
      unit: z.enum(['days', 'working_days', 'weeks', 'months']),
    })
    .nullable(),
  payment: z
    .object({
      evidence,
      kind: z.enum(['net', 'advance', 'on_delivery']),
      netDays: z.number().nullable().describe('Only for kind "net": the days until payment is due'),
    })
    .nullable(),
  freight: z
    .object({
      evidence,
      kind: z.enum(['included', 'extra']),
      amount: z.number().nullable().describe('The freight charge if a number is stated'),
    })
    .nullable(),
  otherFees: z.array(z.object({ evidence, label: z.string(), amount: z.number() })),
});
export type StatedQuote = z.infer<typeof statedQuoteSchema>;

/** Comparable terms. Null always means "the document does not say". */
export const quoteTermsSchema = z.object({
  supplier: z.string(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  currency: z.string().nullable(),
  leadTimeDays: z.number().nullable(),
  paymentDays: z.number().nullable(),
  freightCost: z.number().nullable(),
  otherFees: z.number().nullable(),
});
export type QuoteTerms = z.infer<typeof quoteTermsSchema>;
export type QuoteField = keyof QuoteTerms;

const DAYS = { days: 1, working_days: 7 / 5, weeks: 7, months: 30 } as const;

export function normalizeQuote(stated: StatedQuote): QuoteTerms {
  const { unitPrice, leadTime, payment, freight, otherFees } = stated;
  return {
    supplier: stated.supplier.trim(),
    quantity: stated.quantity?.amount ?? null,
    unitPrice: unitPrice && unitPrice.perUnits > 0 ? round(unitPrice.amount / unitPrice.perUnits, 6) : null,
    currency: stated.currency?.trim().toUpperCase() ?? null,
    leadTimeDays: leadTime ? Math.ceil(round(leadTime.amount * DAYS[leadTime.unit], 6)) : null,
    paymentDays: payment ? (payment.kind === 'net' ? payment.netDays : 0) : null,
    freightCost: freight ? (freight.kind === 'included' ? 0 : freight.amount) : null,
    otherFees: otherFees.length ? round(otherFees.reduce((sum, fee) => sum + fee.amount, 0), 6) : null,
  };
}

export interface Evidence {
  text: string;
  /** False when the words are not in the document, so a person should check the field. */
  found: boolean;
}

/** Checks every citation against the source, because a model can invent a quote too. */
export function checkEvidence(stated: StatedQuote, source: string): Partial<Record<QuoteField, Evidence>> {
  const haystack = squash(source);
  const check = (text: string): Evidence => ({ text, found: squash(text) !== '' && haystack.includes(squash(text)) });
  const result: Partial<Record<QuoteField, Evidence>> = { supplier: check(stated.supplier) };
  if (stated.quantity) result.quantity = check(stated.quantity.evidence);
  if (stated.unitPrice) result.unitPrice = check(stated.unitPrice.evidence);
  if (stated.leadTime) result.leadTimeDays = check(stated.leadTime.evidence);
  if (stated.payment) result.paymentDays = check(stated.payment.evidence);
  if (stated.freight) result.freightCost = check(stated.freight.evidence);
  if (stated.otherFees.length) {
    const checks = stated.otherFees.map((fee) => check(fee.evidence));
    result.otherFees = { text: checks.map((c) => c.text).join('; '), found: checks.every((c) => c.found) };
  }
  return result;
}

const squash = (text: string) => text.toLowerCase().replace(/[\s|]+/g, '');

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}
