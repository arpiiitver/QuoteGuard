import type { CallRecord } from '@quoteguard/core';
import { doublePrecision, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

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
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('llm_calls_run_id_idx').on(table.runId), index('llm_calls_created_at_idx').on(table.createdAt)],
);
