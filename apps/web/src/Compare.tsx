import type { Policy, QuoteField, QuoteTerms, ViolationCode } from '@quoteguard/core';
import { Check, FileSearch } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { QuoteView, RfqView } from './api';
import { nameOf } from './names';
import { Sheet } from './Sheet';
import { canStart, STATUS, type Actions } from './Workspace';

interface Row { field: QuoteField; label: string; limit?: (policy: Policy) => string; breaks?: ViolationCode; show: (terms: QuoteTerms) => string | null }
const ROWS: Row[] = [
  { field: 'unitPrice', label: 'Unit price', show: (t) => t.unitPrice?.toFixed(2) ?? null },
  { field: 'freightCost', label: 'Freight', show: (t) => (t.freightCost === 0 ? 'Included' : (t.freightCost?.toFixed(2) ?? null)) },
  { field: 'otherFees', label: 'Other fees', show: (t) => t.otherFees?.toFixed(2) ?? 'None' },
  { field: 'leadTimeDays', label: 'Delivery time', limit: (p) => `${p.maxLeadTimeDays} days or less`, breaks: 'lead_time', show: (t) => (t.leadTimeDays === null ? null : `${t.leadTimeDays} days`) },
  { field: 'paymentDays', label: 'Time to pay', limit: (p) => `${p.minPaymentDays} days or more`, breaks: 'payment_terms', show: (t) => (t.paymentDays === null ? null : t.paymentDays === 0 ? 'Up front' : `${t.paymentDays} days`) },
];

export function Compare({ rfq, actions, onOpen, onStart }: { rfq: RfqView; actions: Actions; onOpen: (id: string) => void; onStart: (id: string) => void }) {
  const [checking, setChecking] = useState<string>();
  const [open, setOpen] = useState(false);
  const { quotes, policy } = rfq;
  const costs = quotes.flatMap((quote) => quote.landedUnitCost ?? []);
  const best = Math.min(...costs);
  const breaks = (quote: QuoteView, code?: ViolationCode) => code !== undefined && quote.violations.some((violation) => violation.code === code);
  const checked = quotes.find((quote) => quote.id === checking);
  if (!quotes.length) return <p className="panel p-6 text-soft">No quotes yet. Use “Add a quote” to upload one.</p>;
  return (
    <>
      <section className="panel overflow-x-auto" aria-label="Quote comparison">
        <table className="tnum w-full text-left max-md:text-sm md:min-w-[720px]">
          <thead>
            <tr className="align-top">
              <th className="p-3 md:w-36 md:p-4"><span className="sr-only">Term</span></th>
              <th scope="col" className="w-40 bg-[#eef3fd] p-4 font-bold text-buyer max-md:hidden">Your limits</th>
              {quotes.map((quote) => (
                <th key={quote.id} scope="col" className="p-2 md:p-4">
                  <span className="block leading-tight font-bold break-words md:text-lg">{nameOf(quote)}</span>
                  <button type="button" className="mt-1 inline-flex min-h-7 text-left cursor-pointer items-center gap-1 text-sm font-medium text-buyer underline-offset-4 hover:underline" onClick={() => { setChecking(quote.id); setOpen(true); }}><FileSearch size={15} className="max-md:hidden" aria-hidden />Check quote</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map(({ field, label, limit, breaks: code, show }) => (
              <tr key={field} className="border-t border-line">
                <th scope="row" className="px-3 py-3 text-sm font-medium text-soft md:px-4">{label}{limit && <span className="block text-xs font-normal text-buyer md:hidden">{limit(policy)}</span>}</th>
                <td className="bg-[#eef3fd] px-4 py-3 text-sm max-md:hidden">{limit?.(policy) ?? <span className="text-soft">No limit</span>}</td>
                {quotes.map((quote) => <td key={quote.id} className="px-2 py-3 md:px-4"><Term quote={quote} field={field} value={quote.terms && show(quote.terms)} bad={breaks(quote, code)} /></td>)}
              </tr>
            ))}
            <tr className="border-t-2 border-ink align-top">
              <th scope="row" className="p-3 font-bold md:p-4">True cost<span className="block text-sm font-normal text-soft">per unit, all in</span><span className="block text-xs font-normal text-buyer md:hidden">{policy.maxLandedUnitCost.toFixed(2)} at most</span></th>
              <td className="bg-[#eef3fd] p-4 max-md:hidden"><span className="text-2xl font-bold">{policy.maxLandedUnitCost.toFixed(2)}</span><span className="block text-sm text-soft">{policy.currency}, at most</span></td>
              {quotes.map((quote) => (
                <td key={quote.id} className="px-2 py-3 md:p-4">
                  {quote.landedUnitCost === null ? (quote.status === 'ready' ? <span className="text-sm text-bad">{quote.problems.join(' ')}</span> : <span className="text-soft">–</span>) : (
                    <>
                      <span className={`text-xl font-bold md:text-2xl ${breaks(quote, 'over_budget') ? 'text-bad' : ''}`}>{quote.landedUnitCost.toFixed(2)}</span>
                      <span className="block text-sm text-soft">{breaks(quote, 'over_budget') ? `${(quote.landedUnitCost - policy.maxLandedUnitCost).toFixed(2)} over` : 'Within budget'}{costs.length > 1 && quote.landedUnitCost === best && ', lowest'}</span>
                    </>
                  )}
                </td>
              ))}
            </tr>
            {/* On phones the blue bar and the Negotiate step do this job. */}
            <tr className="border-t border-line max-md:hidden">
              <th scope="row" className="p-4 text-sm font-medium text-soft">Negotiation</th>
              <td className="bg-[#eef3fd] p-4 text-sm">Up to {policy.maxRounds} rounds</td>
              {quotes.map((quote) => (
                <td key={quote.id} className="p-4">
                  {quote.negotiation ? (
                    <button type="button" className="btn btn-quiet" onClick={() => onOpen(quote.id)}>{quote.negotiation.status === 'deal' && <Check size={16} className="text-good" aria-hidden />}{STATUS[quote.negotiation.status]}</button>
                  ) : canStart(quote, actions) ? (
                    <button type="button" className="btn btn-main" disabled={actions.busy} onClick={() => onStart(quote.id)}>Start negotiating</button>
                  ) : <span className="text-sm text-soft">Not started</span>}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </section>
      <Sheet open={open} onClose={() => setOpen(false)} title={checked ? `${nameOf(checked)}’s quote` : 'Quote'}>
        {checked && <QuoteCheck quote={checked} actions={actions} />}
      </Sheet>
    </>
  );
}

function Term({ quote, field, value, bad }: { quote: QuoteView; field: QuoteField; value: string | null; bad: boolean }) {
  if (quote.status === 'reading') return <span className="text-soft">Reading…</span>;
  if (quote.status === 'failed') return <span className="text-bad">Could not read</span>;
  const evidence = quote.evidence?.[field];
  return (
    <>
      <span className={`font-semibold ${bad || value === null ? 'text-bad' : ''}`}>{value ?? 'Not stated'}</span>
      {bad && <span className="sr-only"> breaks your limit</span>}
      {value !== null && evidence && !evidence.found && <span className="block text-sm text-bad">Not found in the quote. Check it.</span>}
    </>
  );
}

/** Marks the phrases the agent cited, so a person can check each number at a glance. */
function Marked({ quote }: { quote: QuoteView }) {
  const text = quote.documentText;
  const marks = new Set<number>();
  for (const evidence of Object.values(quote.evidence ?? {})) {
    const at = evidence.found ? text.toLowerCase().indexOf(evidence.text.toLowerCase()) : -1;
    if (at >= 0) for (let i = at; i < at + evidence.text.length; i++) marks.add(i);
  }
  const parts: ReactNode[] = [];
  for (let from = 0; from < text.length;) {
    const on = marks.has(from);
    let to = from + 1;
    while (to < text.length && marks.has(to) === on) to++;
    parts.push(on ? <mark key={from}>{text.slice(from, to)}</mark> : text.slice(from, to));
    from = to;
  }
  return parts;
}

function QuoteCheck({ quote, actions }: { quote: QuoteView; actions: Actions }) {
  return (
    <>
      <p className="mb-3 text-sm text-soft">From {quote.fileName}. The marked words are where the agent found each value.</p>
      <p className="rounded-xl bg-paper p-4 text-sm leading-relaxed break-words whitespace-pre-wrap"><Marked quote={quote} /></p>
      {actions.live && quote.terms && <Corrections quote={quote} terms={quote.terms} busy={actions.busy} onSave={actions.live.correct} />}
    </>
  );
}

const EDITABLE = [['unitPrice', 'Unit price'], ['freightCost', 'Freight'], ['otherFees', 'Other fees'], ['leadTimeDays', 'Delivery time (days)'], ['paymentDays', 'Time to pay (days)']] as const;

function Corrections({ quote, terms, busy, onSave }: { quote: QuoteView; terms: QuoteTerms; busy: boolean; onSave: (id: string, terms: Partial<QuoteTerms>) => void }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const changes: Partial<QuoteTerms> = {};
    for (const [field] of EDITABLE) {
      const raw = String(form.get(field));
      const value = raw === '' ? null : Number(raw);
      if (value !== terms[field]) changes[field] = value;
    }
    if (Object.keys(changes).length) onSave(quote.id, changes);
  };
  if (quote.negotiation) return <p className="mt-6 text-sm text-soft">Values can’t be changed once a negotiation has started.</p>;
  return (
    <form onSubmit={submit} key={JSON.stringify(terms)} className="mt-7">
      <h3 className="font-bold">Something wrong? Correct it here</h3>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {EDITABLE.map(([field, label]) => (
          <label key={field} className="text-sm text-soft">{label}
            <input name={field} type="number" step="any" min="0" defaultValue={terms[field] ?? ''} placeholder="Not stated" className="field tnum mt-1 text-ink" />
          </label>
        ))}
      </div>
      <button className="btn btn-main mt-4" disabled={busy}>Save changes</button>
    </form>
  );
}
