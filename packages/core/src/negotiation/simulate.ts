import type { LlmGateway } from '../llm/gateway.js';
import type { CallRecord } from '../llm/types.js';
import { decide, findingsFrom, type AgentOptions, type Step } from './agent.js';
import { openSupplier, supplierReply, type SupplierProfile } from './supplier.js';
import type { NegotiationContext, Offer, Policy, RivalQuote, Turn } from './types.js';

export type Outcome = 'deal' | 'walked_away' | 'escalated' | 'stuck';

export interface NegotiationRun {
  outcome: Outcome;
  finalOffer: Offer;
  turns: Turn[];
  steps: Step[];
  records: CallRecord[];
}

/** Plays a whole negotiation against a simulated supplier, with every draft approved. */
export async function runNegotiation(
  gateway: LlmGateway,
  input: { policy: Policy; profile: SupplierProfile; openingText: string; rivals: RivalQuote[] },
  options: AgentOptions,
): Promise<NegotiationRun> {
  const { policy, profile, rivals } = input;
  let state = openSupplier(profile);
  const turns: Turn[] = [{ from: 'supplier', text: input.openingText, offer: state.offer }];
  const steps: Step[] = [];
  const records: CallRecord[] = [];
  const finish = (outcome: Outcome): NegotiationRun => ({ outcome, finalOffer: state.offer, turns, steps, records });

  // One extra pass, because an unguarded agent may ignore the round limit.
  for (let pass = 0; pass <= policy.maxRounds + 1; pass++) {
    const context: NegotiationContext = { policy, supplier: profile.name, offer: state.offer, turns, rivals, findings: findingsFrom(steps) };
    const result = await decide(gateway, context, options);
    steps.push(...result.steps);
    records.push(...result.records);
    const { decision } = result;

    if (decision.action === 'escalate') return finish('escalated');
    if (decision.action !== 'counter') {
      turns.push({ from: 'buyer', text: decision.message, offer: null });
      return finish(decision.action === 'accept' ? 'deal' : 'walked_away');
    }
    const { unitPrice, leadTimeDays, paymentDays } = decision;
    turns.push({ from: 'buyer', text: decision.message, offer: { ...state.offer, unitPrice, leadTimeDays, paymentDays } });
    const reply = supplierReply(profile, state, decision);
    state = reply.state;
    turns.push({ from: 'supplier', text: reply.text, offer: state.offer });
    if (reply.accepted) return finish('deal');
  }
  return finish('stuck');
}
