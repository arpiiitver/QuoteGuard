import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { readFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { loadEnv } from '../src/env.js';

/** Runs the real API, queue and database. Only the model is scripted. */
let app: INestApplication;
let base: string;

beforeAll(async () => {
  app = await NestFactory.create(AppModule.register({ ...loadEnv(), LLM_SCRIPTED: true, ANTHROPIC_API_KEY: 'unused', ADMIN_PASSCODE: 'open sesame', LIVE_REQUESTS_PER_DAY: 1_000_000 }), { logger: ['error'] });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api`;
}, 120_000);
afterAll(() => app?.close());

async function call(method: string, path: string, body?: object, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function until(id: string, done: (rfq: any) => boolean) {
  for (let i = 0; i < 100; i++) {
    const { body } = await call('GET', `/rfqs/${id}`);
    if (done(body)) return body;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('Timed out');
}
const named = (rfq: any, name: string) => rfq.quotes.find((quote: any) => quote.terms.supplier.includes(name));
async function demo() {
  const { status, body } = await call('POST', '/rfqs/demo', { mode: 'free' });
  expect(status).toBe(201);
  return until(body.id, (rfq) => rfq.quotes.length === 3 && rfq.quotes.every((quote: any) => quote.status === 'ready'));
}

describe('API', () => {
  it('reads quotes, compares landed cost, and never exposes the simulated supplier', async () => {
    const rfq = await demo();
    expect(named(rfq, 'Northwind').landedUnitCost).toBe(4.96);
    expect(named(rfq, 'Kestrel').landedUnitCost).toBe(5.23);
    expect(named(rfq, 'Tamarind').violations.map((v: any) => v.code)).toEqual(['over_budget', 'lead_time']);
    expect(JSON.stringify(rfq)).not.toContain('floorUnitPrice');
  });

  it('negotiates to a deal with a person approving each message', async () => {
    let rfq = await demo();
    const quoteId = named(rfq, 'Tamarind').id;
    expect((await call('POST', `/quotes/${quoteId}/negotiate`)).status).toBe(202);
    expect((await call('POST', `/quotes/${quoteId}/negotiate`)).status).toBe(409);

    for (let i = 0; i < 7; i++) {
      rfq = await until(rfq.id, (r) => named(r, 'Tamarind').negotiation.status !== 'thinking');
      const { negotiation } = named(rfq, 'Tamarind');
      if (negotiation.status !== 'awaiting_approval') break;
      if (i === 0) {
        expect((await call('POST', `/negotiations/${negotiation.id}/approve`, { message: 'We can pay 4.40 at most, how about 4.18?' })).status).toBe(422);
        const both = await Promise.all([1, 2].map(() => call('POST', `/negotiations/${negotiation.id}/approve`, {})));
        expect(both.map((r) => r.status).sort()).toEqual([202, 409]);
      } else {
        expect((await call('POST', `/negotiations/${negotiation.id}/approve`, {})).status).toBe(202);
      }
    }
    const quote = named(rfq, 'Tamarind');
    expect(quote.negotiation.status).toBe('deal');
    expect(quote.violations).toEqual([]);
    expect(quote.landedUnitCost).toBeLessThanOrEqual(4.4);
    const actors = new Set(rfq.audit.map((event: any) => event.actor));
    expect([...actors].sort()).toEqual(['agent', 'person', 'supplier']);
  });

  it('sends the agent back with feedback, and lets a person close it', async () => {
    let rfq = await demo();
    await call('POST', `/quotes/${named(rfq, 'Northwind').id}/negotiate`);
    rfq = await until(rfq.id, (r) => named(r, 'Northwind').negotiation?.status === 'awaiting_approval');
    const { id } = named(rfq, 'Northwind').negotiation;
    expect((await call('POST', `/negotiations/${id}/reject`, { feedback: 'Ask for more' })).status).toBe(202);
    await until(rfq.id, (r) => named(r, 'Northwind').negotiation.status === 'awaiting_approval' && r.audit.at(-1).actor === 'agent');
    expect((await call('POST', `/negotiations/${id}/resolve`, { outcome: 'deal' })).status).toBe(204);
    rfq = (await call('GET', `/rfqs/${rfq.id}`)).body;
    expect(rfq.audit.at(-1).action).toBe('Accepted over policy');
  });

  it('will not guess a missing term, and accepts a correction', async () => {
    const policy = { item: 'Bracket', quantity: 500, currency: 'USD', maxLandedUnitCost: 4, maxLeadTimeDays: 28, minPaymentDays: 30, maxRounds: 3 };
    const { body } = await call('POST', '/rfqs', { policy, mode: 'free' });
    const form = new FormData();
    form.append('file', new Blob(['Bracket, price on request']), 'vague.txt');
    expect((await fetch(`${base}/rfqs/${body.id}/quotes`, { method: 'POST', body: form })).status).toBe(201);
    let rfq = await until(body.id, (r) => r.quotes[0]?.status === 'ready');
    const [quote] = rfq.quotes;
    expect(quote.problems).toContain('The unit price is missing.');
    expect((await call('POST', `/quotes/${quote.id}/negotiate`)).status).toBe(422);
    const fix = { unitPrice: 4.5, leadTimeDays: 20, paymentDays: 30, freightCost: 0 };
    expect((await call('PATCH', `/quotes/${quote.id}/terms`, fix)).status).toBe(204);
    expect((await call('POST', `/quotes/${quote.id}/negotiate`)).status).toBe(202);
  });

  it('locks paid mode behind the passcode', async () => {
    expect((await call('POST', '/rfqs/demo', { mode: 'paid' })).status).toBe(403);
    expect((await call('POST', '/unlock', { passcode: 'wrong' })).status).toBe(403);
    const { body } = await call('POST', '/unlock', { passcode: 'open sesame' });
    const token = { 'x-admin-token': body.token };
    expect((await call('GET', '/mode')).body.paid).toMatchObject({ unlocked: false });
    expect((await call('GET', '/mode')).body.paid).not.toHaveProperty('spentUsd');
    expect((await call('GET', '/mode', undefined, token)).body.paid).toMatchObject({ unlocked: true, budgetUsd: 2 });
    const forged = { 'x-admin-token': `${Date.now() + 1e9}.${body.token.split('.')[1]}` };
    expect((await call('GET', '/mode', undefined, forged)).body.paid.unlocked).toBe(false);
  });

  it('rejects bad input', async () => {
    expect((await call('GET', '/rfqs/not-a-uuid')).status).toBe(400);
    expect((await call('GET', '/rfqs/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await call('POST', '/rfqs/demo', { mode: 'gold' })).status).toBe(400);
    const form = new FormData();
    form.append('file', new Blob([await readFile(new URL('../package.json', import.meta.url)), '\u0000']), 'x.bin');
    const { body } = await call('POST', '/rfqs/demo', { mode: 'free' });
    expect((await fetch(`${base}/rfqs/${body.id}/quotes`, { method: 'POST', body: form })).status).toBe(400);
  });
});
