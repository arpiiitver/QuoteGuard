import { readFile } from 'node:fs/promises';
import {
  BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException,
} from '@nestjs/common';
import {
  checkDecision, checkOffer, decide, extractQuote, findingsFrom, landedUnitCost, LlmGateway, readDocument, supplierReply, UnsupportedDocumentError,
  type Decision, type Mode, type NegotiationContext, type Offer, type Policy, type QuoteTerms, type SupplierProfile, type Turn,
} from '@quoteguard/core';
import { auditEvents, KnowledgeStore, negotiations, quotes, rfqs, type Db } from '@quoteguard/db';
import { and, asc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import { DEMO_KNOWLEDGE, DEMO_POLICY, DEMO_QUOTES, simulatedSupplier } from './demo.js';
import { ENV, type Env } from './env.js';
import { RfqEvents } from './events.js';
import { Queue } from './queue.js';
import { DB } from './tokens.js';

type Quote = typeof quotes.$inferSelect;
type Negotiation = typeof negotiations.$inferSelect;
type Actor = (typeof auditEvents.$inferInsert)['actor'];

const CORPUS = 'demo';
const MAX_QUOTES = 6;
const KEEP_DAYS = 7;

@Injectable()
export class RfqService {
  private readonly logger = new Logger(RfqService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(KnowledgeStore) private readonly knowledge: KnowledgeStore,
    @Inject(Queue) private readonly queue: Queue,
    @Inject(RfqEvents) private readonly events: RfqEvents,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap() {
    if ((await this.knowledge.count(CORPUS)) !== DEMO_KNOWLEDGE.length) await this.knowledge.replace(CORPUS, DEMO_KNOWLEDGE);
    await this.queue.start({
      'read-quote': (id) => this.readQuote(id),
      'agent-turn': (id) => this.agentTurn(id),
      'clean-up': () => this.cleanUp(),
    });
  }

  // ---- requests

  async create(policy: Policy, mode: Mode): Promise<{ id: string }> {
    const today = await this.db.$count(rfqs, gt(rfqs.createdAt, sql`now() - interval '1 day'`));
    if (today >= this.env.LIVE_REQUESTS_PER_DAY) throw new HttpException('The live demo has reached its daily limit. Please try the recorded demo.', 429);
    const [rfq] = await this.db.insert(rfqs).values({ policy, mode }).returning();
    await this.audit(rfq!.id, 'person', 'Created request', policy.item, `${policy.quantity} units, ${mode} mode`);
    return { id: rfq!.id };
  }

  async createDemo(mode: Mode): Promise<{ id: string }> {
    const { id } = await this.create(DEMO_POLICY, mode);
    for (const { file, supplier } of DEMO_QUOTES) {
      const bytes = await readFile(new URL(`../demo/${file}`, import.meta.url));
      await this.addQuote(id, file, bytes, supplier);
    }
    return { id };
  }

  async addQuote(rfqId: string, fileName: string, bytes: Uint8Array, supplier?: Omit<SupplierProfile, 'opening'>): Promise<{ id: string }> {
    await this.rfq(rfqId);
    if ((await this.db.$count(quotes, eq(quotes.rfqId, rfqId))) >= MAX_QUOTES) throw new ConflictException(`A request can hold ${MAX_QUOTES} quotes`);
    let documentText: string;
    try {
      documentText = await readDocument(bytes);
    } catch (error) {
      if (error instanceof UnsupportedDocumentError) throw new BadRequestException(error.message);
      this.logger.warn(`Could not read an uploaded file: ${String(error)}`);
      throw new BadRequestException('This file could not be read. It may be damaged or password protected.');
    }
    const [quote] = await this.db
      .insert(quotes)
      // The opening offer is filled in when the negotiation starts, from the terms a person can correct.
      .values({ rfqId, fileName, documentText, supplier: supplier ? { ...supplier, opening: PLACEHOLDER } : null })
      .returning();
    await this.audit(rfqId, 'person', 'Added quote', fileName, `${documentText.length} characters of text`);
    await this.queue.add('read-quote', quote!.id);
    this.events.changed(rfqId);
    return { id: quote!.id };
  }

  /** Lets a person fix what the model misread or fill in what the document left out. */
  async correctTerms(quoteId: string, changes: Partial<QuoteTerms>): Promise<void> {
    const quote = await this.quote(quoteId);
    if (!quote.terms) throw new ConflictException('This quote has not been read yet');
    if (await this.db.$count(negotiations, eq(negotiations.quoteId, quoteId))) throw new ConflictException('The negotiation has already started');
    await this.db.update(quotes).set({ terms: { ...quote.terms, ...changes } }).where(eq(quotes.id, quoteId));
    const detail = Object.entries(changes).map(([field, value]) => `${field}: ${value}`).join(', ');
    await this.audit(quote.rfqId, 'person', 'Corrected terms', quote.terms.supplier, detail);
    this.events.changed(quote.rfqId);
  }

  async view(id: string) {
    const rfq = await this.rfq(id);
    const [quoteRows, negotiationRows, audit] = await Promise.all([
      this.db.select().from(quotes).where(eq(quotes.rfqId, id)).orderBy(asc(quotes.createdAt)),
      this.db.select().from(negotiations).where(eq(negotiations.rfqId, id)),
      this.db.select().from(auditEvents).where(eq(auditEvents.rfqId, id)).orderBy(asc(auditEvents.id)),
    ]);
    return {
      ...rfq,
      quotes: quoteRows.map(({ supplier: _hidden, terms, ...quote }) => {
        const opening = terms && toOffer(terms, rfq.policy);
        const negotiation = negotiationRows.find((row) => row.quoteId === quote.id) ?? null;
        const offer = negotiation?.offer ?? (opening?.offer || null);
        return {
          ...quote,
          terms,
          problems: opening?.problems ?? [],
          landedUnitCost: offer && landedUnitCost(offer, rfq.policy.quantity),
          violations: offer ? checkOffer(offer, rfq.policy) : [],
          negotiation,
        };
      }),
      audit,
    };
  }

  // ---- negotiation

  async startNegotiation(quoteId: string): Promise<void> {
    const quote = await this.quote(quoteId);
    const rfq = await this.rfq(quote.rfqId);
    if (!quote.terms) throw new ConflictException('This quote has not been read yet');
    const { offer, problems } = toOffer(quote.terms, rfq.policy);
    if (!offer) throw new UnprocessableEntityException(problems.join(' '));

    const supplier = { ...(quote.supplier ?? simulatedSupplier(quote.terms.supplier, offer.unitPrice)), opening: offer };
    const [created] = await this.db
      .insert(negotiations)
      .values({
        quoteId, rfqId: rfq.id, status: 'thinking', mode: rfq.mode, offer,
        turns: [{ from: 'supplier', text: quote.documentText, offer }],
      })
      .onConflictDoNothing()
      .returning();
    if (!created) throw new ConflictException('This negotiation has already started');
    await this.db.update(quotes).set({ supplier }).where(eq(quotes.id, quoteId));
    await this.audit(rfq.id, 'person', 'Started negotiation', quote.terms.supplier, `Opening price ${offer.unitPrice}`);
    await this.queue.add('agent-turn', created.id);
    this.events.changed(rfq.id);
  }

  /** Sends the draft, with any edits. Edits go through the same policy checks as the agent. */
  async approve(id: string, edits: { unitPrice?: number; message?: string }): Promise<void> {
    const { negotiation, policy, profile, context } = await this.load(id);
    const { draft } = negotiation;
    if (negotiation.status !== 'awaiting_approval' || !draft || draft.action === 'escalate') throw new ConflictException('There is no draft to approve');
    const decision: Decision = {
      ...draft,
      ...(edits.message !== undefined && { message: edits.message }),
      ...(draft.action === 'counter' && edits.unitPrice !== undefined && { unitPrice: edits.unitPrice }),
    };
    const violations = checkDecision(decision, context);
    if (violations.length) throw new UnprocessableEntityException(violations.map((violation) => violation.detail).join(' '));

    const edited = JSON.stringify(decision) !== JSON.stringify(draft);
    const sent: Turn = {
      from: 'buyer',
      text: decision.message,
      offer: decision.action === 'counter'
        ? { ...negotiation.offer, unitPrice: decision.unitPrice, leadTimeDays: decision.leadTimeDays, paymentDays: decision.paymentDays }
        : null,
    };
    const approved = edited ? 'Edited and approved' : 'Approved';

    if (decision.action !== 'counter') {
      const status = decision.action === 'accept' ? 'deal' : 'walked_away';
      await this.move(negotiation, 'awaiting_approval', { status, draft: null, turns: [...negotiation.turns, sent] });
      await this.audit(policy.rfqId, 'person', `${approved}: ${decision.action === 'accept' ? 'accept' : 'walk away'}`, profile.name, decision.message);
      return;
    }

    const reply = supplierReply(profile, { offer: negotiation.offer, round: negotiation.supplierRound }, decision);
    await this.move(negotiation, 'awaiting_approval', {
      status: reply.accepted ? 'deal' : 'thinking',
      draft: null,
      offer: reply.state.offer,
      supplierRound: reply.state.round,
      turns: [...negotiation.turns, sent, { from: 'supplier', text: reply.text, offer: reply.state.offer }],
    });
    await this.audit(policy.rfqId, 'person', `${approved}: counter at ${decision.unitPrice}`, profile.name, decision.message);
    await this.audit(policy.rfqId, 'supplier', reply.accepted ? 'Accepted' : 'Replied', profile.name, reply.text);
    if (!reply.accepted) await this.queue.add('agent-turn', id);
    this.events.changed(policy.rfqId);
  }

  /** Sends the agent back to think again, with a reason. Also restarts an escalated or failed one. */
  async reject(id: string, feedback: string): Promise<void> {
    const { negotiation, policy, profile } = await this.load(id);
    if (!['awaiting_approval', 'escalated', 'failed'].includes(negotiation.status)) throw new ConflictException('The agent is not waiting for you');
    await this.move(negotiation, negotiation.status, { status: 'thinking' });
    await this.audit(policy.rfqId, 'person', 'Asked for another draft', profile.name, feedback);
    await this.queue.add('agent-turn', id);
  }

  /** A person closes it themselves. They may accept over policy, and the log says so. */
  async resolve(id: string, outcome: 'deal' | 'walked_away'): Promise<void> {
    const { negotiation, policy, profile } = await this.load(id);
    if (!['awaiting_approval', 'escalated', 'failed'].includes(negotiation.status)) throw new ConflictException('The agent is not waiting for you');
    const broken = outcome === 'deal' ? checkOffer(negotiation.offer, policy) : [];
    await this.move(negotiation, negotiation.status, { status: outcome, draft: null });
    await this.audit(
      policy.rfqId, 'person',
      outcome === 'deal' ? (broken.length ? 'Accepted over policy' : 'Accepted the offer') : 'Ended the negotiation',
      profile.name, broken.map((violation) => violation.detail).join(' ') || `Unit price ${negotiation.offer.unitPrice}`,
    );
  }

  // ---- background jobs

  private async readQuote(id: string): Promise<void> {
    const [quote] = await this.db.select().from(quotes).where(eq(quotes.id, id));
    if (!quote || quote.status !== 'reading') return;
    const rfq = await this.rfq(quote.rfqId);
    try {
      const { terms, evidence, record } = await extractQuote(this.gateway, quote.documentText, { mode: rfq.mode, runId: rfq.id });
      await this.db.update(quotes).set({ status: 'ready', terms, evidence }).where(eq(quotes.id, id));
      const missing = Object.values(evidence).filter((item) => !item.found).length;
      await this.audit(rfq.id, 'agent', 'Read quote', terms.supplier, `${record.model}. ${missing ? `${missing} citations were not found in the document.` : 'Every citation was found in the document.'}`);
    } catch (error) {
      this.logger.error(`Reading quote ${id} failed: ${String(error)}`);
      await this.db.update(quotes).set({ status: 'failed' }).where(eq(quotes.id, id));
      await this.audit(rfq.id, 'system', 'Could not read quote', quote.fileName, 'The model did not return a usable answer.');
    }
    this.events.changed(rfq.id);
  }

  private async agentTurn(id: string): Promise<void> {
    const loaded = await this.load(id).catch(() => null);
    if (!loaded || loaded.negotiation.status !== 'thinking') return;
    const { negotiation, policy, profile, context } = loaded;
    const [lastRejection] = await this.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.rfqId, policy.rfqId), eq(auditEvents.subject, profile.name)))
      .orderBy(sql`${auditEvents.id} desc`)
      .limit(1);
    try {
      const { decision, steps, records } = await decide(this.gateway, context, {
        mode: negotiation.mode,
        tools: true,
        knowledge: this.knowledge.source(CORPUS, 'vector'),
        privateWriter: true,
        guardrails: true,
        runId: policy.rfqId,
        feedback: lastRejection?.action === 'Asked for another draft' ? lastRejection.detail : undefined,
      });
      for (const step of steps) {
        if (step.kind === 'proposal' && step.blocked) {
          await this.audit(policy.rfqId, 'system', 'Policy blocked a draft', profile.name, step.violations.map((violation) => violation.detail).join(' '));
        }
      }
      const escalated = decision.action === 'escalate';
      await this.move(negotiation, 'thinking', { status: escalated ? 'escalated' : 'awaiting_approval', draft: decision, steps: [...negotiation.steps, ...steps] });
      const models = [...new Set(records.map((record) => record.model))].join(', ');
      await this.audit(policy.rfqId, 'agent', escalated ? 'Escalated to a person' : `Drafted: ${decision.action.replace('_', ' ')}`, profile.name, `${decision.reason} (${models})`);
    } catch (error) {
      if (error instanceof ConflictException) return;
      this.logger.error(`Agent turn ${id} failed: ${String(error)}`);
      await this.move(negotiation, 'thinking', { status: 'failed' });
      await this.audit(policy.rfqId, 'system', 'Agent failed', profile.name, 'The model did not return a usable answer. You can try again.');
    }
  }

  private async cleanUp(): Promise<void> {
    await this.db.delete(rfqs).where(lt(rfqs.createdAt, sql`now() - ${KEEP_DAYS} * interval '1 day'`));
  }

  // ---- helpers

  private async rfq(id: string) {
    const [rfq] = await this.db.select().from(rfqs).where(eq(rfqs.id, id));
    if (!rfq) throw new NotFoundException('Request not found');
    return rfq;
  }

  private async quote(id: string): Promise<Quote> {
    const [quote] = await this.db.select().from(quotes).where(eq(quotes.id, id));
    if (!quote) throw new NotFoundException('Quote not found');
    return quote;
  }

  private async load(id: string) {
    const [negotiation] = await this.db.select().from(negotiations).where(eq(negotiations.id, id));
    if (!negotiation) throw new NotFoundException('Negotiation not found');
    const rfq = await this.rfq(negotiation.rfqId);
    const all = await this.db.select().from(quotes).where(eq(quotes.rfqId, rfq.id));
    const profile = all.find((quote) => quote.id === negotiation.quoteId)!.supplier!;
    const others = await this.db.select().from(negotiations).where(inArray(negotiations.quoteId, all.map((quote) => quote.id)));
    const rivals = all.flatMap((quote) => {
      if (quote.id === negotiation.quoteId || !quote.terms) return [];
      const offer = others.find((row) => row.quoteId === quote.id)?.offer ?? toOffer(quote.terms, rfq.policy).offer;
      return offer ? [{ supplier: quote.terms.supplier, landedUnitCost: landedUnitCost(offer, rfq.policy.quantity) }] : [];
    });
    const context: NegotiationContext = {
      policy: rfq.policy, supplier: profile.name, offer: negotiation.offer, turns: negotiation.turns, rivals, findings: findingsFrom(negotiation.steps),
    };
    return { negotiation, policy: { ...rfq.policy, rfqId: rfq.id }, profile, context };
  }

  /** Changes state only if nobody else has, so a double click can't send two emails. */
  private async move(negotiation: Negotiation, from: Negotiation['status'], changes: Partial<Negotiation>): Promise<void> {
    const moved = await this.db
      .update(negotiations)
      .set(changes)
      .where(and(eq(negotiations.id, negotiation.id), eq(negotiations.status, from)))
      .returning({ id: negotiations.id });
    if (!moved.length) throw new ConflictException('This negotiation has already moved on. Refresh to see it.');
    this.events.changed(negotiation.rfqId);
  }

  private async audit(rfqId: string, actor: Actor, action: string, subject: string, detail: string): Promise<void> {
    await this.db.insert(auditEvents).values({ rfqId, actor, action, subject, detail });
  }
}

const PLACEHOLDER: Offer = { unitPrice: 0, leadTimeDays: 0, paymentDays: 0, freightCost: 0, otherFees: 0 };

/** A missing term is never guessed. It becomes a problem for a person to fix first. */
export function toOffer(terms: QuoteTerms, policy: Policy): { offer: Offer | null; problems: string[] } {
  const problems: string[] = [];
  if (terms.currency && terms.currency !== policy.currency) problems.push(`The quote is in ${terms.currency}, not ${policy.currency}.`);
  if (terms.quantity !== null && terms.quantity !== policy.quantity) problems.push(`The quote is for ${terms.quantity} units, not ${policy.quantity}.`);
  const { unitPrice, leadTimeDays, paymentDays, freightCost } = terms;
  if (unitPrice === null) problems.push('The unit price is missing.');
  if (leadTimeDays === null) problems.push('The lead time is missing.');
  if (paymentDays === null) problems.push('The payment terms are missing.');
  if (freightCost === null) problems.push('The freight cost is missing.');
  if (problems.length || unitPrice === null || leadTimeDays === null || paymentDays === null || freightCost === null) return { offer: null, problems };
  return { offer: { unitPrice, leadTimeDays, paymentDays, freightCost, otherFees: terms.otherFees ?? 0 }, problems };
}
