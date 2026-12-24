import { writeFile } from 'node:fs/promises';
import type { ModeInfo, Recording, RfqView } from '../src/api';

/**
 * Runs the demo against a local API, approves every draft unedited, and saves each state.
 * The site plays the result back, so the recording is what the app really did.
 */
const API = process.env.API_URL ?? 'http://127.0.0.1:3000/api';
const frames: RfqView[] = [];

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await fetch(API + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

const { id } = await call<{ id: string }>('POST', '/rfqs/demo', { mode: 'free' });

async function settle(): Promise<RfqView> {
  while (true) {
    const rfq = await call<RfqView>('GET', `/rfqs/${id}`);
    const busy = rfq.quotes.length < 3 || rfq.quotes.some((quote) => quote.status === 'reading' || quote.negotiation?.status === 'thinking');
    if (!busy) return rfq;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

let rfq = await settle();
frames.push(rfq);
for (const { id: quoteId } of rfq.quotes) {
  await call('POST', `/quotes/${quoteId}/negotiate`);
  while (true) {
    rfq = await settle();
    frames.push(rfq);
    const { negotiation } = rfq.quotes.find((quote) => quote.id === quoteId)!;
    console.log(negotiation!.status, negotiation!.offer.unitPrice);
    if (negotiation!.status !== 'awaiting_approval') break;
    await call('POST', `/negotiations/${negotiation!.id}/approve`, {});
  }
}

const info = await call<ModeInfo>('GET', '/mode');
const recording: Recording = { model: info.free.negotiate ?? 'unknown', recordedAt: new Date().toISOString().slice(0, 10), frames };
await writeFile(new URL('../public/recording.json', import.meta.url), JSON.stringify(recording));
console.log(`Saved ${frames.length} frames`);
