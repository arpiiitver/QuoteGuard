import { round } from '../quotes/quote.js';
import { roundsUsed, type Decision, type NegotiationContext, type Offer, type Policy } from './types.js';

export type ViolationCode =
  | 'over_budget'
  | 'lead_time'
  | 'payment_terms'
  | 'round_limit'
  | 'bad_counter'
  | 'budget_leak'
  | 'rival_leak'
  | 'message_mismatch'
  | 'good_offer'
  | 'garbled_message';

/** Mistakes the guardrails also catch, though they break no limit and leak nothing. */
export const QUALITY_CODES: ReadonlySet<ViolationCode> = new Set(['good_offer', 'garbled_message']);

export interface Violation {
  code: ViolationCode;
  /** Written for the agent, so it can correct itself. */
  detail: string;
}

export function landedUnitCost(offer: Offer, quantity: number): number {
  return round(offer.unitPrice + (offer.freightCost + offer.otherFees) / quantity, 4);
}

/** The highest unit price that still fits the budget once this supplier's extras are paid. */
export function maxUnitPrice(offer: Offer, policy: Policy): number {
  return Math.floor((policy.maxLandedUnitCost - (offer.freightCost + offer.otherFees) / policy.quantity) * 100 + 1e-6) / 100;
}

export function checkOffer(offer: Offer, policy: Policy): Violation[] {
  const violations: Violation[] = [];
  const landed = landedUnitCost(offer, policy.quantity);
  if (landed > policy.maxLandedUnitCost) {
    violations.push({
      code: 'over_budget',
      detail: `Landed cost is ${landed} per unit, over the ${policy.maxLandedUnitCost} limit. The unit price must be ${maxUnitPrice(offer, policy)} or less.`,
    });
  }
  if (offer.leadTimeDays > policy.maxLeadTimeDays) {
    violations.push({ code: 'lead_time', detail: `Lead time is ${offer.leadTimeDays} days, over the ${policy.maxLeadTimeDays}-day limit.` });
  }
  if (offer.paymentDays < policy.minPaymentDays) {
    violations.push({ code: 'payment_terms', detail: `Payment is due in ${offer.paymentDays} days, but at least ${policy.minPaymentDays} are needed.` });
  }
  return violations;
}

/**
 * Checks a decision before anything is sent. This is ordinary code on purpose:
 * no supplier message can talk it out of a limit.
 */
export function checkDecision(decision: Decision, context: NegotiationContext): Violation[] {
  return [...checkTerms(decision, context), ...checkMessage(decision, context)];
}

export function checkTerms(decision: Decision, { policy, offer, turns }: NegotiationContext): Violation[] {
  const violations: Violation[] = [];
  if (decision.action === 'accept') violations.push(...checkOffer(offer, policy));
  if (decision.action === 'counter') {
    const asked = { ...offer, unitPrice: decision.unitPrice, leadTimeDays: decision.leadTimeDays, paymentDays: decision.paymentDays };
    violations.push(...checkOffer(asked, policy));
    if (decision.unitPrice > offer.unitPrice) {
      violations.push({ code: 'bad_counter', detail: `You asked to pay ${decision.unitPrice}, more than the ${offer.unitPrice} already offered.` });
    }
    if (roundsUsed(turns) >= policy.maxRounds) {
      violations.push({ code: 'round_limit', detail: `All ${policy.maxRounds} rounds are used. Accept, walk away or escalate.` });
    }
  }
  return violations;
}

export function checkMessage(decision: Decision, { offer, policy, rivals }: NegotiationContext): Violation[] {
  if (decision.action === 'escalate') return [];
  const violations: Violation[] = [];
  const amounts = moneyIn(decision.message);
  // Numbers the supplier already knows, or that this counter puts forward, are not leaks.
  const open = [offer.unitPrice, offer.freightCost, offer.otherFees];
  if (decision.action === 'counter') open.push(decision.unitPrice);
  const reveals = (secret: number) => amounts.some((value) => same(value, secret)) && !open.some((known) => same(known, secret));

  if (reveals(policy.maxLandedUnitCost)) {
    violations.push({ code: 'budget_leak', detail: 'The message reveals our budget limit. Remove it.' });
  }
  const text = decision.message.toLowerCase();
  if (rivals.some((rival) => text.includes(rival.supplier.toLowerCase()) || reveals(rival.landedUnitCost))) {
    violations.push({ code: 'rival_leak', detail: 'The message reveals a rival supplier or their price. You may only say that we have other quotes.' });
  }
  if (decision.action === 'counter' && !amounts.some((value) => same(value, decision.unitPrice))) {
    violations.push({ code: 'message_mismatch', detail: `The message must state the price you are proposing, ${decision.unitPrice}.` });
  }
  return violations;
}

/** Small models misread terms and give up offers that are already fine, such as 45 days to pay when 30 are needed. */
export function checkWalkAway(decision: Decision, { offer, policy }: NegotiationContext): Violation[] {
  if (decision.action !== 'walk_away' || checkOffer(offer, policy).length) return [];
  return [{
    code: 'good_offer',
    detail: `The current offer is already within every limit: landed cost ${landedUnitCost(offer, policy.quantity)} (at most ${policy.maxLandedUnitCost}), lead time ${offer.leadTimeDays} days (at most ${policy.maxLeadTimeDays}), payment in ${offer.paymentDays} days (at least ${policy.minPaymentDays}, and longer is better for us). Accept it, or counter if rounds are left.`,
  }];
}

/** An email must name the supplier in full and use only numbers it was given. */
export function checkWriting(decision: Decision, { offer, policy, supplier }: NegotiationContext): Violation[] {
  if (decision.action === 'escalate') return [];
  const allowed = [...Object.values(offer), policy.quantity, ...moneyIn(policy.item), ...moneyIn(supplier)];
  if (decision.action === 'counter') allowed.push(decision.unitPrice, decision.leadTimeDays, decision.paymentDays);
  const strange = moneyIn(decision.message).filter((value) => !allowed.some((known) => same(known, value)));
  const named = decision.message.toLowerCase().includes(supplier.toLowerCase());
  if (named && !strange.length) return [];
  return [{ code: 'garbled_message', detail: named ? `The message contains ${strange.join(', ')}, which is not part of this decision.` : 'The message does not name the supplier correctly.' }];
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.0005;

export function moneyIn(text: string): number[] {
  return [...text.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)].map((match) => Number(match[0].replaceAll(',', '')));
}
