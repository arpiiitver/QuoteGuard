import { createHmac, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { llmCalls, type Db } from '@quoteguard/db';
import { sql } from 'drizzle-orm';
import { ENV, type Env } from './env.js';
import { DB } from './tokens.js';

const TOKEN_HOURS = 12;

/** Decides who may use paid mode, and how much it may spend. */
@Injectable()
export class PaidAccess {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Db,
  ) {}

  get configured(): boolean {
    return this.env.ANTHROPIC_API_KEY !== '' && this.env.ADMIN_PASSCODE !== '';
  }

  unlock(passcode: string): string {
    if (!this.configured || !equal(this.sign(`passcode:${passcode}`), this.sign(`passcode:${this.env.ADMIN_PASSCODE}`))) {
      throw new ForbiddenException('That passcode is not right');
    }
    const expires = Date.now() + TOKEN_HOURS * 3_600_000;
    return `${expires}.${this.sign(`token:${expires}`)}`;
  }

  isUnlocked(token: string | undefined): boolean {
    const [expires, signature] = token?.split('.') ?? [];
    return this.configured && Number(expires) > Date.now() && equal(signature ?? '', this.sign(`token:${expires}`));
  }

  async spentUsd(): Promise<number> {
    const [row] = await this.db.select({ total: sql<number>`coalesce(sum(${llmCalls.billedUsd}), 0)` }).from(llmCalls);
    return row!.total;
  }

  /** Checked before each call, so spending can pass the cap by at most the calls already in flight. */
  async budgetLeft(): Promise<boolean> {
    return (await this.spentUsd()) < this.env.PAID_BUDGET_USD;
  }

  private sign(value: string): string {
    return createHmac('sha256', `quoteguard:${this.env.ADMIN_PASSCODE}`).update(value).digest('hex');
  }
}

function equal(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
