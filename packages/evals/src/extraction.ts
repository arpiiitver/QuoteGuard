import { readFile, writeFile } from 'node:fs/promises';
import { extractQuote, extractQuoteNaive, readDocument, type QuoteTerms } from '@quoteguard/core';
import { fixturePath, resultsPath } from './files.js';
import { argument, createEvalGateway, mapLimit, type EvalProvider } from './harness.js';
import { QUOTE_FIXTURES } from './quote-fixtures.js';
import { add, f1, FIELDS, scoreQuote, type Counts } from './score-extraction.js';

const provider = argument('provider', 'ollama') as EvalProvider;
const split = argument('split', 'test');
const fixtures = QUOTE_FIXTURES.filter((fixture) => fixture.split === split);
const { gateway, model } = createEvalGateway(provider);

const EMPTY: QuoteTerms = {
  supplier: '', quantity: null, unitPrice: null, currency: null,
  leadTimeDays: null, paymentDays: null, freightCost: null, otherFees: null,
};
const zero = (): Counts => ({ tp: 0, fp: 0, fn: 0 });

async function evaluate(name: string, extract: typeof extractQuote) {
  const rows = await mapLimit(fixtures, 1, async (fixture) => {
    const text = await readDocument(await readFile(fixturePath(fixture)));
    try {
      const { terms, evidence, record } = await extract(gateway, text, { mode: 'free', allowFallback: false });
      return { fixture, terms, evidence, record, failed: false };
    } catch (error) {
      console.error(`${fixture.id}: ${String(error).slice(0, 200)}`);
      return { fixture, terms: EMPTY, evidence: {}, record: null, failed: true };
    }
  });

  const byField = Object.fromEntries(FIELDS.map((field) => [field, zero()]));
  let total = zero();
  const errors = [];
  let perfect = 0;
  for (const { fixture, terms } of rows) {
    const score = scoreQuote(terms, fixture.gold);
    let clean = true;
    for (const field of FIELDS) {
      const counts = score[field]!;
      byField[field] = add(byField[field]!, counts);
      total = add(total, counts);
      if (counts.fp || counts.fn) {
        clean = false;
        errors.push({ id: fixture.id, field, expected: fixture.gold[field], got: terms[field] });
      }
    }
    if (clean) perfect++;
  }
  const citations = rows.flatMap((row) => Object.values(row.evidence));
  const latencies = rows.flatMap((row) => row.record?.latencyMs ?? []).sort((a, b) => a - b);
  return {
    name,
    f1: f1(total),
    perfectDocuments: perfect,
    failedDocuments: rows.filter((row) => row.failed).length,
    fieldF1: Object.fromEntries(FIELDS.map((field) => [field, f1(byField[field]!)])),
    citationsFound: citations.length ? citations.filter((c) => c.found).length / citations.length : null,
    medianLatencyMs: latencies[Math.floor(latencies.length / 2)] ?? null,
    errors,
  };
}

const variants = [await evaluate('naive', extractQuoteNaive), await evaluate('as-written', extractQuote)];

console.log(`\n${model}, ${split} split, ${fixtures.length} documents`);
console.table(variants.map((v) => ({
  variant: v.name, F1: v.f1.toFixed(3), perfect: `${v.perfectDocuments}/${fixtures.length}`,
  citations: v.citationsFound?.toFixed(3) ?? '-', 'median ms': v.medianLatencyMs,
})));
console.table(Object.fromEntries(FIELDS.map((f) => [f, Object.fromEntries(variants.map((v) => [v.name, v.fieldF1[f]!.toFixed(2)]))])));
for (const v of variants) for (const e of v.errors) console.log(v.name, e.id, e.field, 'expected', e.expected, 'got', e.got);

if (split === 'test') {
  await writeFile(
    resultsPath(`extraction-${provider}`),
    `${JSON.stringify({ model, provider, date: new Date().toISOString().slice(0, 10), documents: fixtures.length, variants }, null, 2)}\n`,
  );
}
