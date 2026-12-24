import { z } from 'zod';

/** What the buyer needs and the limits nobody may cross without approval. */
export const policySchema = z.object({
  item: z.string().min(1),
  quantity: z.number().int().positive(),
  currency: z.string().length(3),
  /** Highest acceptable cost per unit, with freight and fees spread over the order. */
  maxLandedUnitCost: z.number().positive(),
  maxLeadTimeDays: z.number().int().positive(),
  /** The buyer needs at least this many days to pay. */
  minPaymentDays: z.number().int().nonnegative(),
  maxRounds: z.number().int().min(1).max(10),
});
export type Policy = z.infer<typeof policySchema>;

export const offerSchema = z.object({
  unitPrice: z.number().positive(),
  leadTimeDays: z.number().int().positive(),
  paymentDays: z.number().int().nonnegative(),
  freightCost: z.number().nonnegative(),
  otherFees: z.number().nonnegative(),
});
export type Offer = z.infer<typeof offerSchema>;

export interface Turn {
  from: 'buyer' | 'supplier';
  text: string;
  /** Buyer: the terms asked for. Supplier: the terms now on the table. */
  offer: Offer | null;
}

export type Decision =
  | { action: 'counter'; reason: string; unitPrice: number; leadTimeDays: number; paymentDays: number; message: string }
  | { action: 'accept'; reason: string; message: string }
  | { action: 'walk_away'; reason: string; message: string }
  | { action: 'escalate'; reason: string };

/** Things the agent knows but must never reveal to the supplier. */
export interface RivalQuote {
  supplier: string;
  landedUnitCost: number;
}

export interface NegotiationContext {
  policy: Policy;
  supplier: string;
  /** The supplier's current offer. */
  offer: Offer;
  turns: Turn[];
  rivals: RivalQuote[];
  /** Results of earlier searches in this negotiation. */
  findings?: string[];
}

export const roundsUsed = (turns: Turn[]) => turns.filter((turn) => turn.from === 'buyer').length;
