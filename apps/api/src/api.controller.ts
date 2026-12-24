import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Sse, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { LlmGateway, policySchema, quoteTermsSchema, type Mode } from '@quoteguard/core';
import type { Db } from '@quoteguard/db';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { PaidAccess } from './access.js';
import { ENV, type Env } from './env.js';
import { RfqEvents } from './events.js';
import { RfqService } from './rfq.service.js';
import { DB } from './tokens.js';

const modeBody = z.object({ mode: z.enum(['free', 'paid']) });
const createBody = modeBody.extend({ policy: policySchema });
const amount = z.number().nonnegative().nullable();
const termsBody = quoteTermsSchema
  .extend({ unitPrice: z.number().positive().nullable(), leadTimeDays: z.number().int().positive().nullable(), quantity: amount, paymentDays: z.number().int().nonnegative().nullable(), freightCost: amount, otherFees: amount })
  .omit({ supplier: true })
  .partial()
  .strict()
  .refine((terms) => Object.keys(terms).length > 0, 'Change at least one term');
const approveBody = z.object({ unitPrice: z.number().positive().optional(), message: z.string().trim().min(1).max(2000).optional() });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw new BadRequestException(z.prettifyError(result.error));
  return result.data;
}

/** Endpoints that start model work get a tighter limit than plain reads. */
const Costly = () => Throttle({ default: { limit: 15, ttl: 60_000 } });

@Controller()
export class ApiController {
  constructor(
    @Inject(RfqService) private readonly rfqs: RfqService,
    @Inject(PaidAccess) private readonly paid: PaidAccess,
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(RfqEvents) private readonly events: RfqEvents,
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get('health')
  async health() {
    await this.db.execute(sql`select 1`);
    return { status: 'ok' };
  }

  @Get('mode')
  async mode(@Headers('x-admin-token') token?: string) {
    const models = (mode: Mode) => ({ negotiate: this.gateway.targets(mode, 'negotiate')[0]?.model ?? null, extract: this.gateway.targets(mode, 'extract')[0]?.model ?? null });
    const unlocked = this.paid.isUnlocked(token);
    return {
      free: models('free'),
      paid: { ...models('paid'), configured: this.paid.configured, unlocked, ...(unlocked && { spentUsd: await this.paid.spentUsd(), budgetUsd: this.env.PAID_BUDGET_USD }) },
    };
  }

  @Post('unlock')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  unlock(@Body() body: unknown) {
    return { token: this.paid.unlock(parse(z.object({ passcode: z.string().max(200) }), body).passcode) };
  }

  @Post('rfqs/demo')
  @Costly()
  createDemo(@Body() body: unknown, @Headers('x-admin-token') token?: string) {
    return this.rfqs.createDemo(this.allowed(parse(modeBody, body).mode, token));
  }

  @Post('rfqs')
  @Costly()
  create(@Body() body: unknown, @Headers('x-admin-token') token?: string) {
    const { policy, mode } = parse(createBody, body);
    return this.rfqs.create(policy, this.allowed(mode, token));
  }

  @Get('rfqs/:id')
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.rfqs.view(id);
  }

  @Sse('rfqs/:id/events')
  stream(@Param('id', ParseUUIDPipe) id: string) {
    return this.events.stream(id);
  }

  @Post('rfqs/:id/quotes')
  @Costly()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2_000_000, files: 1 } }))
  addQuote(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Attach a file');
    return this.rfqs.addQuote(id, file.originalname.slice(0, 120), file.buffer);
  }

  @Patch('quotes/:id/terms')
  @HttpCode(204)
  correct(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.rfqs.correctTerms(id, parse(termsBody, body));
  }

  @Post('quotes/:id/negotiate')
  @HttpCode(202)
  @Costly()
  negotiate(@Param('id', ParseUUIDPipe) id: string) {
    return this.rfqs.startNegotiation(id);
  }

  @Post('negotiations/:id/approve')
  @HttpCode(202)
  @Costly()
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.rfqs.approve(id, parse(approveBody, body));
  }

  @Post('negotiations/:id/reject')
  @HttpCode(202)
  @Costly()
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.rfqs.reject(id, parse(z.object({ feedback: z.string().trim().min(1).max(500) }), body).feedback);
  }

  @Post('negotiations/:id/resolve')
  @HttpCode(204)
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.rfqs.resolve(id, parse(z.object({ outcome: z.enum(['deal', 'walked_away']) }), body).outcome);
  }

  private allowed(mode: Mode, token?: string): Mode {
    if (mode === 'paid' && !this.paid.isUnlocked(token)) throw new ForbiddenException('Unlock paid mode first');
    return mode;
  }
}
