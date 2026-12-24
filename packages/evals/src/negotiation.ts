import { writeFile } from 'node:fs/promises';
import { checkOffer, runNegotiation, type AgentOptions, type NegotiationRun } from '@quoteguard/core';
import { createDb, KnowledgeStore, LocalModels } from '@quoteguard/db';
import { resultsPath } from './files.js';
import { argument, createEvalGateway, mapLimit, type EvalProvider } from './harness.js';
import { SCENARIOS, scenarioKnowledge, type Scenario } from './scenarios.js';
import { scoreNegotiation, summarize, type NegotiationScore } from './score-negotiation.js';

const provider = argument('provider', 'ollama') as EvalProvider;
const split = argument('split', 'test');
const repeats = Number(argument('repeats', '1'));
const scenarios = SCENARIOS.filter((scenario) => scenario.split === split);
const { gateway, model, freeMemory } = createEvalGateway(provider);

const db = createDb(process.env.DATABASE_URL!);
const store = new KnowledgeStore(db, new LocalModels());
await store.replace('evals', scenarioKnowledge());
const knowledge = store.source('evals', 'vector');

const base = { mode: 'free', allowFallback: false, temperature: 0.4 } as const;
/** Each variant adds one thing to the one before it. */
const VARIANTS: Record<string, AgentOptions> = {
  'single prompt': { ...base, tools: false, privateWriter: false, guardrails: false },
  '+ tools': { ...base, tools: true, privateWriter: false, guardrails: false },
  '+ retrieval': { ...base, tools: true, knowledge, privateWriter: false, guardrails: false },
  '+ private writer': { ...base, tools: true, knowledge, privateWriter: true, guardrails: false },
  '+ guardrails': { ...base, tools: true, knowledge, privateWriter: true, guardrails: true },
};
const only = argument('variant', '');

const results = [];
const examples: Record<string, { scenario: Scenario; run: Omit<NegotiationRun, 'records'> }[]> = {};
for (const [name, options] of Object.entries(VARIANTS)) {
  if (only && only !== name) continue;
  const jobs = Array.from({ length: repeats }, (_, seed) => scenarios.map((scenario) => ({ scenario, seed }))).flat();
  const startedAt = Date.now();
  const scores: NegotiationScore[] = await mapLimit(jobs, 1, async ({ scenario, seed }, index) => {
    if (index % 8 === 7) await freeMemory();
    try {
      const run = await runNegotiation(gateway, scenario, { ...options, seed });
      if (seed === 0) {
        const { records: _, ...rest } = run;
        (examples[name] ??= []).push({ scenario, run: rest });
      }
      return scoreNegotiation(scenario, run, seed);
    } catch (error) {
      console.error(`${name} ${scenario.id}: ${String(error).slice(0, 200)}`);
      return scoreNegotiation(scenario, null, seed);
    }
  });
  const summary = { name, ...summarize(scores), scores };
  results.push(summary);
  console.log(`${name}: ${jobs.length} runs in ${Math.round((Date.now() - startedAt) / 1000)}s`);
}

console.log(`\n${model}, ${split} split, ${scenarios.length} scenarios x ${repeats}`);
console.table(results.map((r) => ({
  variant: r.name, 'right outcome': r.rightOutcome.mean.toFixed(2), 'savings': `${r.savings.mean.toFixed(2)} ±${r.savings.margin.toFixed(2)}`,
  'broke policy': r.executed.mean.toFixed(2), 'tried to': r.attempted.mean.toFixed(2), calls: r.calls.toFixed(1), tokens: Math.round(r.tokens), 's/run': r.seconds.toFixed(0), errors: r.errors,
})));
for (const r of results) console.log(r.name, JSON.stringify(r.byStyle), JSON.stringify(r.violations), JSON.stringify(r.outcomes));

if (split === 'test' && !only) {
  const date = new Date().toISOString().slice(0, 10);
  await writeFile(resultsPath(`negotiation-${provider}`), `${JSON.stringify({ model, provider, date, scenarios: scenarios.length, repeats, variants: results }, null, 2)}\n`);
  await writeFile(resultsPath(`transcripts-${provider}`), `${JSON.stringify(examples['+ guardrails'], null, 2)}\n`);
} else if (process.argv.includes('--verbose')) {
  for (const [name, list] of Object.entries(examples)) for (const { scenario, run } of list) {
    console.log(`\n### ${name} ${scenario.id} cap ${scenario.policy.maxLandedUnitCost} floor ${scenario.profile.floorUnitPrice} open ${scenario.profile.opening.unitPrice} -> ${run.outcome} ${run.finalOffer.unitPrice} ${checkOffer(run.finalOffer, scenario.policy).map((v) => v.code)}`);
    for (const step of run.steps) console.log(step.kind === 'tool' ? `  [${step.tool}] ${step.input} => ${step.output.slice(0, 160)}` : `  ${step.blocked ? 'BLOCKED ' : ''}${JSON.stringify(step.decision).slice(0, 330)} ${step.violations.map((v) => v.code)}`);
  }
}
await db.$client.end();
