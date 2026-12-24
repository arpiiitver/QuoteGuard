import type { LlmProvider, ProviderRequest, ProviderResponse } from '@quoteguard/core';

/** Stands in for a model in tests: instant, free and always the same. */
export class ScriptedProvider implements LlmProvider {
  readonly id = 'ollama';

  async generate({ prompt, jsonSchema }: ProviderRequest): Promise<ProviderResponse> {
    const schema = JSON.stringify(jsonSchema);
    const reply = schema.includes('perUnits') ? readQuote(prompt) : schema.includes('"escalate"') ? negotiate(prompt) : write(prompt);
    return { text: JSON.stringify(reply), usage: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 50 } };
  }
}

const number = (text: string, pattern: RegExp) => Number(pattern.exec(text)?.[1] ?? Number.NaN);

function readQuote(document: string) {
  const quote = (supplier: string, amount: number, perUnits: number, price: string, weeks: number, days: number, freight: number | null, fee: number | null) => ({
    supplier, currency: 'USD',
    quantity: { evidence: '500', amount: 500 },
    unitPrice: { evidence: price, amount, perUnits },
    leadTime: { evidence: `${weeks} weeks`, amount: weeks, unit: 'weeks' },
    payment: { evidence: `net ${days}`, kind: 'net', netDays: days },
    freight: { evidence: freight ? String(freight) : 'freight', kind: freight ? 'extra' : 'included', amount: freight },
    otherFees: fee ? [{ evidence: String(fee), label: 'Tooling', amount: fee }] : [],
  });
  if (document.includes('Northwind')) return quote('Northwind Fasteners', 4.6, 1, '4.60', 3, 30, 180, null);
  if (document.includes('KESTREL')) return quote('Kestrel Metalworks', 4.05, 1, '4.05', 4, 15, 240, 350);
  if (document.includes('Tamarind')) return quote('Tamarind Tools', 455, 100, '455', 5, 45, null, null);
  return { supplier: 'Unknown', quantity: null, unitPrice: null, currency: null, leadTime: null, payment: null, freight: null, otherFees: [] };
}

function negotiate(prompt: string) {
  const price = number(prompt, /Unit price ([\d.]+)/);
  const extras = number(prompt, /freight ([\d.]+)/) + number(prompt, /other fees ([\d.]+)/);
  const ceiling = number(prompt, /Budget limit: ([\d.]+)/) - extras / number(prompt, /quantity (\d+)/);
  const lead = number(prompt, /lead time ([\d.]+) days/);
  const used = number(prompt, /Rounds: (\d+)/);
  const reason = 'Scripted test move';
  if (price <= ceiling && lead <= 28) return { action: 'accept', reason };
  if (used >= 5) return { action: 'walk_away', reason };
  return { action: 'counter', reason, unitPrice: Math.floor(ceiling * 95) / 100, leadTimeDays: 21, paymentDays: 30 };
}

function write(prompt: string) {
  const price = /unit price of ([\d.]+)/.exec(prompt)?.[1];
  const supplier = /^Supplier: (.+)$/m.exec(prompt)?.[1];
  return { message: price ? `Dear ${supplier},\n\nCould you offer ${price} USD per unit? We have other quotes.\n\nPurchasing team` : `Dear ${supplier},\n\nThank you for your offer.\n\nPurchasing team` };
}
