import { describe, expect, it } from 'vitest';
import { readDocument, UnsupportedDocumentError } from '../src/quotes/document.js';
import { checkEvidence, normalizeQuote, type StatedQuote } from '../src/quotes/quote.js';

const stated: StatedQuote = {
  supplier: 'Acme', quantity: { amount: 500, evidence: '500 pcs' },
  unitPrice: { amount: 38, perUnits: 100, evidence: '38.00 per 100' }, currency: 'eur',
  leadTime: { amount: 3, unit: 'weeks', evidence: '3 weeks' },
  payment: { kind: 'net', netDays: 30, evidence: 'net 30' },
  freight: { kind: 'extra', amount: null, evidence: 'ex works' }, otherFees: [],
};

describe('normalizeQuote', () => {
  it('converts units in code', () => {
    expect(normalizeQuote(stated)).toEqual({
      supplier: 'Acme', quantity: 500, unitPrice: 0.38, currency: 'EUR', leadTimeDays: 21,
      paymentDays: 30, freightCost: null, otherFees: null,
    });
  });

  it('handles working days, included freight, prepayment and several fees', () => {
    const terms = normalizeQuote({
      ...stated,
      leadTime: { amount: 10, unit: 'working_days', evidence: '' },
      payment: { kind: 'advance', netDays: null, evidence: '' },
      freight: { kind: 'included', amount: null, evidence: '' },
      otherFees: [{ label: 'a', amount: 85, evidence: '' }, { label: 'b', amount: 120, evidence: '' }],
    });
    expect(terms).toMatchObject({ leadTimeDays: 14, paymentDays: 0, freightCost: 0, otherFees: 205 });
  });

  it('does not divide by a zero pack size', () => {
    expect(normalizeQuote({ ...stated, unitPrice: { amount: 3, perUnits: 0, evidence: '' } }).unitPrice).toBeNull();
  });
});

describe('checkEvidence', () => {
  it('ignores spacing and case, and flags invented citations', () => {
    const evidence = checkEvidence(stated, 'ACME offers 500  pcs, 38.00\nper 100, net 30, ex works');
    expect(evidence.quantity?.found).toBe(true);
    expect(evidence.unitPrice?.found).toBe(true);
    expect(evidence.leadTimeDays?.found).toBe(false);
  });
});

describe('readDocument', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  it('reads text and rejects empty, binary and oversized files', async () => {
    expect(await readDocument(bytes('hello\n'))).toBe('hello');
    await expect(readDocument(bytes(' '))).rejects.toThrow(UnsupportedDocumentError);
    await expect(readDocument(bytes('a\u0000b'))).rejects.toThrow(UnsupportedDocumentError);
    await expect(readDocument(bytes('x'.repeat(12_001)))).rejects.toThrow('longer');
  });
});
