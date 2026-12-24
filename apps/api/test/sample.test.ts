import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { sampleQuoteSchema } from '../src/sample.js';

describe('sample quote schema', () => {
  it('allows unstated fields to be null, but not missing', () => {
    const quote = { supplier: 'A', item: 'B', quantity: 1, unitPrice: 2, currency: 'USD', leadTimeDays: null, freightCost: null };
    expect(sampleQuoteSchema.safeParse(quote).success).toBe(true);
    const { freightCost: _, ...missing } = quote;
    expect(sampleQuoteSchema.safeParse(missing).success).toBe(false);
  });

  it('converts to JSON Schema with every field required', () => {
    expect(z.toJSONSchema(sampleQuoteSchema).required).toHaveLength(7);
  });
});
