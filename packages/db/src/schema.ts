import type { CallRecord, Decision, Evidence, Mode, Offer, Policy, QuoteField, QuoteTerms, Step, SupplierProfile, Turn } from '@quoteguard/core';
import { sql, type SQL } from 'drizzle-orm';
import { bigint, customType, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid, vector } from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

/** One row per attempt at calling a model. */
export const llmCalls = pgTable(
  'llm_calls',
  {
    id: uuid().primaryKey().defaultRandom(),
    callId: uuid('call_id').notNull(),
    runId: uuid('run_id'),
    attempt: integer().notNull(),
    mode: text().$type<CallRecord['mode']>().notNull(),
    job: text().$type<CallRecord['job']>().notNull(),
    provider: text().$type<CallRecord['provider']>().notNull(),
    model: text().notNull(),
    status: text().$type<CallRecord['status']>().notNull(),
    error: text(),
    inputTokens: integer('input_tokens').notNull(),
    cachedInputTokens: integer('cached_input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    latencyMs: integer('latency_ms').notNull(),
    billedUsd: doublePrecision('billed_usd').notNull(),
    listPriceUsd: doublePrecision('list_price_usd'),
    createdAt: createdAt(),
  },
  (table) => [index('llm_calls_run_id_idx').on(table.runId), index('llm_calls_created_at_idx').on(table.createdAt)],
);

/** Contracts, past orders and notes. Small enough that an exact vector scan beats an index. */
export const knowledge = pgTable(
  'knowledge',
  {
    corpus: text().notNull(),
    id: text().notNull(),
    title: text().notNull(),
    text: text().notNull(),
    embedding: vector({ dimensions: 384 }).notNull(),
    search: tsvector()
      .notNull()
      .generatedAlwaysAs((): SQL => sql`to_tsvector('english', ${knowledge.title} || ' ' || ${knowledge.text})`),
  },
  (table) => [primaryKey({ columns: [table.corpus, table.id] }), index('knowledge_search_idx').using('gin', table.search)],
);

export const rfqs = pgTable('rfqs', {
  id: uuid().primaryKey().defaultRandom(),
  policy: jsonb().$type<Policy>().notNull(),
  mode: text().$type<Mode>().notNull(),
  createdAt: createdAt(),
});

export type QuoteStatus = 'reading' | 'ready' | 'failed';

export const quotes = pgTable(
  'quotes',
  {
    id: uuid().primaryKey().defaultRandom(),
    rfqId: uuid('rfq_id').notNull().references(() => rfqs.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    documentText: text('document_text').notNull(),
    status: text().$type<QuoteStatus>().notNull().default('reading'),
    terms: jsonb().$type<QuoteTerms>(),
    evidence: jsonb().$type<Partial<Record<QuoteField, Evidence>>>(),
    /** The simulated supplier behind this quote. Never sent to the browser. */
    supplier: jsonb().$type<SupplierProfile>(),
    createdAt: createdAt(),
  },
  (table) => [index('quotes_rfq_id_idx').on(table.rfqId)],
);

export type NegotiationStatus = 'thinking' | 'awaiting_approval' | 'escalated' | 'deal' | 'walked_away' | 'failed';

export const negotiations = pgTable(
  'negotiations',
  {
    id: uuid().primaryKey().defaultRandom(),
    quoteId: uuid('quote_id').notNull().unique().references(() => quotes.id, { onDelete: 'cascade' }),
    rfqId: uuid('rfq_id').notNull().references(() => rfqs.id, { onDelete: 'cascade' }),
    status: text().$type<NegotiationStatus>().notNull(),
    /** Fixed at the start, so one negotiation never mixes modes. */
    mode: text().$type<Mode>().notNull(),
    offer: jsonb().$type<Offer>().notNull(),
    supplierRound: integer('supplier_round').notNull().default(0),
    turns: jsonb().$type<Turn[]>().notNull(),
    draft: jsonb().$type<Decision>(),
    steps: jsonb().$type<Step[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (table) => [index('negotiations_rfq_id_idx').on(table.rfqId)],
);

/** Append-only. The API never updates or deletes a row here. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    rfqId: uuid('rfq_id').notNull().references(() => rfqs.id, { onDelete: 'cascade' }),
    actor: text().$type<'agent' | 'person' | 'supplier' | 'system'>().notNull(),
    action: text().notNull(),
    subject: text().notNull(),
    detail: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('audit_events_rfq_id_idx').on(table.rfqId)],
);
