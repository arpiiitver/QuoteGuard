import { writeFile } from 'node:fs/promises';
import { createDb, KnowledgeStore, LocalModels, type SearchMethod } from '@quoteguard/db';
import { resultsPath } from './files.js';
import { HANDBOOK, RETRIEVAL_QUERIES } from './retrieval-set.js';
import { scenarioKnowledge } from './scenarios.js';

process.loadEnvFile(new URL('../../../.env', import.meta.url));
const db = createDb(process.env.DATABASE_URL!);
const store = new KnowledgeStore(db, new LocalModels());
const documents = [...scenarioKnowledge(), ...HANDBOOK];
const ids = new Set(documents.map((doc) => doc.id));
for (const { query, relevant } of RETRIEVAL_QUERIES) {
  if (!relevant.every((id) => ids.has(id))) throw new Error(`Unknown document in "${query}"`);
}
await store.replace('retrieval-eval', documents);
await store.search('retrieval-eval', 'warm up', 'hybrid+rerank');

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const methods = [];
for (const name of ['keyword', 'vector', 'hybrid', 'hybrid+rerank'] satisfies SearchMethod[]) {
  const rows: { query: string; kind: string; rank: number | null; ms: number }[] = [];
  for (const { query, relevant, kind } of RETRIEVAL_QUERIES) {
    const startedAt = performance.now();
    const hits = await store.search('retrieval-eval', query, name, 10);
    const rank = hits.findIndex((hit) => relevant.includes(hit.id)) + 1;
    rows.push({ query, kind, rank: rank || null, ms: performance.now() - startedAt });
  }
  const recall = (k: number, kind?: string) =>
    mean(rows.filter((row) => !kind || row.kind === kind).map((row) => Number(row.rank !== null && row.rank <= k)));
  methods.push({
    name,
    recallAt1: recall(1),
    recallAt3: recall(3),
    recallAt3Exact: recall(3, 'exact'),
    recallAt3Paraphrase: recall(3, 'paraphrase'),
    mrr: mean(rows.map((row) => (row.rank ? 1 / row.rank : 0))),
    meanMs: mean(rows.map((row) => row.ms)),
    missed: rows.filter((row) => row.rank === null || row.rank > 3).map((row) => row.query),
  });
}
console.table(methods.map(({ missed: _, ...m }) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'number' ? Number(v.toFixed(3)) : v]))));
for (const m of methods) console.log(m.name, m.missed);
await writeFile(resultsPath('retrieval'), `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), documents: documents.length, queries: RETRIEVAL_QUERIES.length, methods }, null, 2)}\n`);
await db.$client.end();
