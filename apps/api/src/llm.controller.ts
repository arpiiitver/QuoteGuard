import { Controller, Get, HttpCode, Inject, Post, ServiceUnavailableException } from '@nestjs/common';
import { LlmError, LlmGateway } from '@quoteguard/core';
import { desc, sql } from 'drizzle-orm';
import { DB, type Db } from './db.js';
import { SAMPLE_EMAIL, SAMPLE_SYSTEM, sampleQuoteSchema } from './sample.js';
import { llmCalls } from './schema.js';

// Dependencies use explicit @Inject because tsx does not emit decorator metadata.
@Controller()
export class LlmController {
  constructor(
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get('health')
  async health() {
    await this.db.execute(sql`select 1`);
    return { status: 'ok' };
  }

  @Get('llm/profile')
  profile() {
    return {
      mode: 'free',
      jobs: {
        negotiate: this.gateway.targets('free', 'negotiate'),
        extract: this.gateway.targets('free', 'extract'),
        simulate: this.gateway.targets('free', 'simulate'),
      },
    };
  }

  @Get('llm/usage')
  async usage() {
    const [totals] = await this.db
      .select({
        attempts: sql<number>`count(*)::int`,
        failed: sql<number>`(count(*) filter (where ${llmCalls.status} <> 'ok'))::int`,
        inputTokens: sql<number>`coalesce(sum(${llmCalls.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${llmCalls.outputTokens}), 0)::int`,
        billedUsd: sql<number>`coalesce(sum(${llmCalls.billedUsd}), 0)`,
        listPriceUsd: sql<number>`coalesce(sum(${llmCalls.listPriceUsd}), 0)`,
      })
      .from(llmCalls);
    const recent = await this.db.select().from(llmCalls).orderBy(desc(llmCalls.createdAt)).limit(20);
    return { totals, recent };
  }

  @Post('llm/sample')
  @HttpCode(200)
  async sample() {
    try {
      const { data, record } = await this.gateway.generate({
        mode: 'free',
        job: 'extract',
        system: SAMPLE_SYSTEM,
        prompt: SAMPLE_EMAIL,
        schema: sampleQuoteSchema,
      });
      return { email: SAMPLE_EMAIL, quote: data, call: record };
    } catch (error) {
      // The full provider error is in llm_calls. Clients only get the category.
      if (error instanceof LlmError) throw new ServiceUnavailableException(`LLM call failed: ${error.kind}`);
      throw error;
    }
  }
}
