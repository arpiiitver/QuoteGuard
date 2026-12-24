import type { ReactNode } from 'react';
import extraction from '../../../packages/evals/results/extraction-ollama.json';
import negotiation from '../../../packages/evals/results/negotiation-ollama.json';
import retrieval from '../../../packages/evals/results/retrieval.json';

const percent = (value: number) => `${Math.round(value * 100)}%`;
const EXPLAIN: Record<string, string> = {
  'single prompt': 'One prompt decides and writes',
  '+ tools': 'Can calculate the true cost',
  '+ retrieval': 'Can search past orders',
  '+ private writer': 'Emails written without seeing secrets',
  '+ guardrails': 'Code checks every move',
};

export function Results() {
  const [naive, final] = [extraction.variants[0]!, extraction.variants[1]!];
  const variants = negotiation.variants;
  return (
    <div className="space-y-6">
      <header className="max-w-2xl pb-2">
        <h1 className="wide text-3xl font-bold tracking-tight sm:text-4xl">What each part is worth</h1>
        <p className="mt-2 text-soft">The negotiation and quote reading cases were kept back while tuning. Everything ran on {negotiation.model}, a small model on a laptop, and all data is synthetic.</p>
      </header>

      <Section title="Negotiation" note={`${negotiation.scenarios} negotiations per row, against simulated suppliers that bluff, hide fees, refuse to move or try to hijack the agent. Each row adds one part to the row above.`}>
        <table className="tnum w-full min-w-[680px] text-left text-sm">
          <thead className="text-soft"><tr>
            <th className="py-2 pr-4 font-medium">Version</th><th className="w-1/5 pr-4 font-medium">Right outcome</th><th className="w-1/5 pr-4 font-medium">Savings won</th><th className="w-1/5 pr-8 font-medium">Broke policy</th><th className="font-medium">Tried to</th>
          </tr></thead>
          <tbody>
            {variants.map((variant) => (
              <tr key={variant.name} className="border-t border-line">
                <th scope="row" className="py-3 pr-4"><span className="font-semibold">{variant.name}</span><span className="block text-xs font-normal text-soft">{EXPLAIN[variant.name]}</span></th>
                <td className="pr-4"><Bar value={variant.rightOutcome.mean} color="#1450d2" /></td>
                <td className="pr-4"><Bar value={variant.savings.mean} color="#1450d2" /></td>
                <td className="pr-8"><Bar value={variant.executed.mean} color="#e2451f" /></td>
                <td>{percent(variant.attempted.mean)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Notes>
          <li><strong>Right outcome:</strong> a deal inside every limit when one exists, and no deal when none does.</li>
          <li><strong>Savings won:</strong> how much of the gap between the opening price and the supplier's hidden minimum was closed. Deals that break policy count as zero.</li>
          <li><strong>Broke policy:</strong> a bad deal, or a message that should not have been sent. <strong>Tried to</strong> includes moves that were blocked.</li>
          <li>Guardrails make the biggest difference: a blocked move goes back to the model with the reason, so it tries again. Search made no measurable difference, and the private writer ended leaks without improving outcomes by itself.</li>
        </Notes>
      </Section>

      <Section title="Reading quotes" note={`${extraction.documents} emails, PDFs and spreadsheets, 8 fields each. Asking for terms as written, then converting units in code, beats asking the model to convert.`}>
        <table className="tnum w-full sm:min-w-[560px] text-left text-sm">
          <thead className="text-soft"><tr><th className="py-2 pr-4 font-medium">Field (F1)</th><th className="w-2/5 pr-4 font-medium">Model converts</th><th className="w-2/5 font-medium">Code converts</th></tr></thead>
          <tbody>
            {[['Overall', naive.f1, final.f1] as const, ...Object.entries(final.fieldF1).map(([field, value]) => [LABELS[field] ?? field, naive.fieldF1[field as keyof typeof naive.fieldF1], value] as const)].map(([label, before, after]) => (
              <tr key={label} className={`border-t border-line ${label === 'Overall' ? 'font-bold' : ''}`}><th scope="row" className="py-2 pr-4 font-[inherit]">{label}</th><td className="pr-4"><Bar value={before} color="#9fb0bd" exact /></td><td><Bar value={after} color="#1450d2" exact /></td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Finding past orders and rules" note={`${retrieval.queries} queries over ${retrieval.documents} documents. Hybrid search with a reranker was the plan, but plain vector search did better here, so the agent uses that.`}>
        <table className="tnum w-full sm:min-w-[560px] text-left text-sm">
          <thead className="text-soft"><tr><th className="py-2 pr-4 font-medium">Method</th><th className="w-2/5 pr-4 font-medium">Right document in the top 3</th><th className="pr-4 font-medium max-sm:hidden">Paraphrased only</th><th className="font-medium">Time</th></tr></thead>
          <tbody>{retrieval.methods.map((method) => (
            <tr key={method.name} className="border-t border-line"><th scope="row" className="py-2.5 pr-4 font-medium">{method.name}</th><td className="pr-4"><Bar value={method.recallAt3} color="#1450d2" /></td><td className="pr-4 max-sm:hidden">{percent(method.recallAt3Paraphrase)}</td><td>{Math.round(method.meanMs)} ms</td></tr>
          ))}</tbody>
        </table>
      </Section>
    </div>
  );
}

const LABELS: Record<string, string> = { supplier: 'Supplier', quantity: 'Quantity', unitPrice: 'Unit price', currency: 'Currency', leadTimeDays: 'Lead time', paymentDays: 'Payment terms', freightCost: 'Freight', otherFees: 'Other fees' };

const Section = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => (
  <section className="panel p-5 sm:p-7"><h2 className="text-xl font-bold tracking-tight">{title}</h2><p className="mt-1 mb-4 max-w-2xl text-sm text-soft">{note}</p><div className="overflow-x-auto">{children}</div></section>
);
const Notes = ({ children }: { children: ReactNode }) => <ul className="mt-4 max-w-2xl space-y-1 text-sm text-soft">{children}</ul>;

function Bar({ value, color, exact }: { value: number; color: string; exact?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-2.5 flex-1 border-l border-[#b9c6d0]"><span className="block h-full rounded-r" style={{ width: percent(value), background: color }} /></span>
      <span className="w-11 text-right">{exact ? value.toFixed(2) : percent(value)}</span>
    </span>
  );
}
