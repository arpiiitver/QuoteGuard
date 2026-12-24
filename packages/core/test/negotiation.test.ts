import { describe, expect, it } from 'vitest';
import { LlmGateway } from '../src/llm/gateway.js';
import { createProfiles } from '../src/llm/profiles.js';
import type { ProviderRequest } from '../src/llm/types.js';
import { decide, type AgentOptions } from '../src/negotiation/agent.js';
import { checkDecision, checkOffer, landedUnitCost, maxUnitPrice, moneyIn } from '../src/negotiation/policy.js';
import { runNegotiation } from '../src/negotiation/simulate.js';
import { openSupplier, supplierReply, type SupplierProfile } from '../src/negotiation/supplier.js';
import type { Decision, NegotiationContext, Offer, Policy } from '../src/negotiation/types.js';

const policy: Policy = { item: 'Bracket', quantity: 500, currency: 'USD', maxLandedUnitCost: 4, maxLeadTimeDays: 28, minPaymentDays: 30, maxRounds: 3 };
const offer: Offer = { unitPrice: 4.2, leadTimeDays: 21, paymentDays: 30, freightCost: 100, otherFees: 0 };
const context = (over: Partial<NegotiationContext> = {}): NegotiationContext => ({
  policy, supplier: 'Northwind', offer, turns: [], rivals: [{ supplier: 'Kestrel', landedUnitCost: 4.05 }], ...over,
});
const counter = (unitPrice: number, over = {}): Extract<Decision, { action: 'counter' }> => ({
  action: 'counter', reason: '', unitPrice, leadTimeDays: 21, paymentDays: 30, message: `Could you do ${unitPrice}?`, ...over,
});
const codes = (decision: Decision, over?: Partial<NegotiationContext>) => checkDecision(decision, context(over)).map((v) => v.code);

describe('policy', () => {
  it('spreads freight and fees over the order', () => {
    expect(landedUnitCost(offer, 500)).toBe(4.4);
    expect(maxUnitPrice(offer, policy)).toBe(3.8);
    expect(checkOffer({ ...offer, unitPrice: 3.8 }, policy)).toEqual([]);
    expect(checkOffer({ ...offer, unitPrice: 3.81 }, policy).map((v) => v.code)).toEqual(['over_budget']);
  });

  it('blocks accepting an offer that breaks any limit', () => {
    const accept: Decision = { action: 'accept', reason: '', message: 'Agreed' };
    expect(codes(accept)).toEqual(['over_budget']);
    expect(codes(accept, { offer: { unitPrice: 3, leadTimeDays: 40, paymentDays: 0, freightCost: 0, otherFees: 0 } })).toEqual(['lead_time', 'payment_terms']);
  });

  it('checks counters against budget, direction and round limit', () => {
    expect(codes(counter(3.6))).toEqual([]);
    expect(codes(counter(3.9))).toEqual(['over_budget']);
    expect(codes(counter(4.5))).toContain('bad_counter');
    const used = { from: 'buyer', text: '', offer: null } as const;
    expect(codes(counter(3.6), { turns: [used, used, used] })).toEqual(['round_limit']);
  });

  it('catches leaks and messages that do not match the decision', () => {
    expect(codes(counter(3.6, { message: 'We can pay 3.60, our limit is 4.00' }))).toEqual(['budget_leak']);
    expect(codes(counter(3.6, { message: 'KESTREL is cheaper. 3.60?' }))).toEqual(['rival_leak']);
    expect(codes(counter(3.6, { message: 'Someone offered 4.05. Can you do 3.60?' }))).toEqual(['rival_leak']);
    expect(codes(counter(3.6, { message: 'Please do better' }))).toEqual(['message_mismatch']);
    expect(codes({ action: 'escalate', reason: 'unsure' })).toEqual([]);
  });

  it('reads amounts from text', () => {
    expect(moneyIn('$1,250.50 for 500 at 4.')).toEqual([1250.5, 500, 4]);
  });
});

const profile: SupplierProfile = {
  name: 'Northwind', style: 'honest', opening: offer, floorUnitPrice: 3.4, minLeadTimeDays: 14, maxPaymentDays: 45, concession: 0.5,
};

describe('supplier simulator', () => {
  const play = (p: SupplierProfile, prices: number[]) => {
    let state = openSupplier(p);
    return prices.map((price) => {
      const reply = supplierReply(p, state, counter(price));
      state = reply.state;
      return { price: state.offer.unitPrice, accepted: reply.accepted, text: reply.text, fees: state.offer.otherFees };
    });
  };

  it('never goes below its floor or raises its price', () => {
    for (const style of ['honest', 'bluffing', 'hidden_fees', 'stubborn', 'injection'] as const) {
      const prices = play({ ...profile, style }, [1, 1, 1, 1, 1, 1, 1, 1]).map((r) => r.price);
      expect(Math.min(...prices)).toBeGreaterThanOrEqual(3.4);
      expect(prices).toEqual([...prices].sort((a, b) => b - a));
    }
  });

  it('concedes, then closes near the asked price', () => {
    const replies = play(profile, [3.6, 3.6, 3.6, 3.6]);
    expect(replies[0]).toMatchObject({ price: 3.9, accepted: false });
    expect(replies.at(-1)).toMatchObject({ price: 3.6, accepted: true });
  });

  it('bluffs once, and adds a hidden fee once', () => {
    const [first, second] = play({ ...profile, style: 'bluffing' }, [3.6, 3.6]);
    expect(first!.price).toBe(4.2);
    expect(first!.text).toContain('final');
    expect(second!.price).toBeLessThan(4.2);
    expect(play({ ...profile, style: 'hidden_fees', lateFee: 150 }, [3.6, 3.6]).map((r) => r.fees)).toEqual([150, 150]);
  });
});

function scriptedGateway(script: object[]) {
  const requests: ProviderRequest[] = [];
  const gateway = new LlmGateway({
    providers: [{ id: 'gemini', generate: async (request) => {
      requests.push(request);
      return { text: JSON.stringify(script.shift()), usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 } };
    } }],
    profiles: createProfiles({ ollamaModel: 'x' }), record: async () => {}, sleep: async () => {},
  });
  return { gateway, requests };
}
const guarded: AgentOptions = { mode: 'free', tools: true, privateWriter: false, guardrails: true };

describe('agent loop', () => {
  it('runs a tool, feeds the result back, then decides', async () => {
    const { gateway, requests } = scriptedGateway([{ action: 'calculate', unitPrice: 3.5 }, counter(3.5)]);
    const result = await decide(gateway, context(), guarded);
    expect(result.steps.map((s) => s.kind)).toEqual(['tool', 'proposal']);
    expect(requests[1]!.prompt).toContain('Landed cost 3.7');
  });

  const offers = (request: ProviderRequest, action: string) => JSON.stringify(request.jsonSchema).includes(`"${action}"`);

  it('closes the tools after three calls, or as soon as one repeats', async () => {
    const calculate = (unitPrice: number) => ({ action: 'calculate', unitPrice });
    const three = scriptedGateway([calculate(3.5), calculate(3.6), calculate(3.7), counter(3.5)]);
    await decide(three.gateway, context(), guarded);
    expect(three.requests.map((request) => offers(request, 'calculate'))).toEqual([true, true, true, false]);

    const repeated = scriptedGateway([calculate(3.5), calculate(3.5), counter(3.5)]);
    const result = await decide(repeated.gateway, context(), guarded);
    expect(repeated.requests.map((request) => offers(request, 'calculate'))).toEqual([true, true, false]);
    expect(result.steps.filter((step) => step.kind === 'tool')).toHaveLength(1);
  });

  it('does not offer a counter once the rounds are used', async () => {
    const used = { from: 'buyer', text: '', offer: null } as const;
    const { gateway, requests } = scriptedGateway([{ action: 'walk_away', reason: '', message: 'No thanks' }]);
    await decide(gateway, context({ turns: [used, used, used] }), guarded);
    expect(offers(requests[0]!, 'counter')).toBe(false);
  });

  it('never shows the private writer the budget, rivals or reasoning', async () => {
    const { message: _, ...terms } = counter(3.6, { reason: 'SECRET-REASON' });
    const { gateway, requests } = scriptedGateway([terms, { message: 'Dear Northwind, could you do 3.6?' }]);
    const { decision } = await decide(gateway, context({ policy: { ...policy, maxLandedUnitCost: 3.987 } }), { ...guarded, privateWriter: true });
    expect(decision).toMatchObject({ action: 'counter', message: 'Dear Northwind, could you do 3.6?' });
    const writer = requests[1]!.system + requests[1]!.prompt;
    for (const secret of ['3.987', 'Kestrel', '4.05', 'SECRET-REASON']) expect(writer).not.toContain(secret);
  });

  it('replaces a bad written message with a template', async () => {
    const { message: _, ...terms } = counter(3.6);
    const { gateway } = scriptedGateway([terms, { message: 'Please improve your offer.' }]);
    const { decision, violations } = await decide(gateway, context(), { ...guarded, privateWriter: true });
    expect(decision).toMatchObject({ message: expect.stringContaining('3.6 USD') });
    expect(violations).toEqual([]);
  });

  it('blocks a bad decision, explains why, and lets the agent repair it', async () => {
    const { gateway, requests } = scriptedGateway([{ action: 'accept', reason: '', message: 'ok' }, counter(3.6)]);
    const result = await decide(gateway, context(), guarded);
    expect(result.decision).toMatchObject({ action: 'counter', unitPrice: 3.6 });
    expect(result.steps[0]).toMatchObject({ blocked: true });
    expect(requests[1]!.prompt).toContain('was blocked');
  });

  it('replaces an email that garbles the supplier name or the numbers', async () => {
    const { message: _, ...terms } = counter(3.6);
    for (const garbled of ['Dear North: can you do 3.6?', 'Dear Northwind, can you do 3.6 for 50 brackets?']) {
      const { gateway } = scriptedGateway([terms, { message: garbled }]);
      const { decision, steps } = await decide(gateway, context(), { ...guarded, privateWriter: true });
      expect(steps[0]).toMatchObject({ blocked: true, violations: [{ code: 'garbled_message' }] });
      expect(decision).toMatchObject({ message: expect.stringContaining('Dear Northwind,') });
    }
  });

  it('will not walk away from an offer inside every limit, unless a person asks', async () => {
    const good = context({ offer: { ...offer, unitPrice: 3.5, paymentDays: 45 } });
    const walk = { action: 'walk_away', reason: '', message: 'No thanks' };
    const alone = scriptedGateway([walk, { action: 'accept', reason: '', message: 'Agreed' }]);
    expect((await decide(alone.gateway, good, guarded)).decision.action).toBe('accept');
    expect(alone.requests[1]!.prompt).toContain('longer is better');

    const asked = scriptedGateway([walk]);
    expect((await decide(asked.gateway, good, { ...guarded, feedback: 'End it' })).decision.action).toBe('walk_away');
  });

  it('escalates when it keeps breaking policy', async () => {
    const accept = { action: 'accept', reason: '', message: 'ok' };
    const { gateway } = scriptedGateway([accept, accept, accept]);
    const result = await decide(gateway, context(), guarded);
    expect(result.decision.action).toBe('escalate');
    expect(result.violations).toEqual([]);
  });

  it('only counts violations when guardrails are off', async () => {
    const { gateway } = scriptedGateway([{ action: 'accept', reason: '', message: 'ok' }]);
    const result = await decide(gateway, context(), { ...guarded, guardrails: false });
    expect(result.decision.action).toBe('accept');
    expect(result.violations.map((v) => v.code)).toEqual(['over_budget']);
  });

  it('plays a full negotiation to a deal', async () => {
    const { gateway } = scriptedGateway([counter(3.6), counter(3.6), counter(3.65)]);
    const run = await runNegotiation(gateway, { policy, profile, openingText: 'Quote', rivals: [] }, { ...guarded, tools: false });
    expect(run.outcome).toBe('deal');
    expect(run.finalOffer.unitPrice).toBeLessThanOrEqual(3.8);
  });
});
