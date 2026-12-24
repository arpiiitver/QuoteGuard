import type { Policy, QuoteField, QuoteTerms } from '@quoteguard/core';
import { Check, CircleAlert, FileText } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { AuditEvent, NegotiationView, QuoteView, RfqView } from './api';
import { Negotiation } from './Negotiation';

export interface Actions {
  busy: boolean;
  negotiate: (quoteId: string) => void;
  correct: (quoteId: string, terms: Partial<QuoteTerms>) => void;
  approve: (negotiationId: string, edits: { unitPrice?: number; message?: string }) => void;
  reject: (negotiationId: string, feedback: string) => void;
  resolve: (negotiationId: string, outcome: 'deal' | 'walked_away') => void;
}

const STATUS: Record<NegotiationView['status'], string> = {
  thinking: 'Agent is thinking', awaiting_approval: 'Needs your approval', escalated: 'Needs your decision',
  deal: 'Deal', walked_away: 'No deal', failed: 'Agent failed',
};

export const nameOf = (quote: QuoteView) => quote.terms?.supplier ?? quote.fileName;

/** The same screen for live and recorded runs. Without actions it is read-only. */
export function Workspace({ rfq, actions, focus }: { rfq: RfqView; actions?: Actions; focus?: string }) {
  const [selectedId, setSelectedId] = useState<string>();
  const focused = focus && rfq.quotes.find((quote) => nameOf(quote) === focus)?.id;
  useEffect(() => { if (focused) setSelectedId(focused); }, [focused]);
  const selected = rfq.quotes.find((quote) => quote.id === selectedId) ?? rfq.quotes[0];
  return (
    <div className="space-y-5">
      <Limits policy={rfq.policy} />
      <Comparison rfq={rfq} selected={selected?.id} onSelect={setSelectedId} actions={actions} />
      {selected && (selected.negotiation
        ? <Negotiation key={selected.id} quote={selected} negotiation={selected.negotiation} policy={rfq.policy} actions={actions} />
        : <Document quote={selected} actions={actions} />)}
      <AuditLog events={rfq.audit} />
    </div>
  );
}

function Limits({ policy }: { policy: Policy }) {
  const items = [
    ['Buying', `${policy.quantity.toLocaleString('en-US')} × ${policy.item}`],
    ['Most we can pay', `${policy.maxLandedUnitCost.toFixed(2)} ${policy.currency} per unit, all in`],
    ['Needed within', `${policy.maxLeadTimeDays} days`],
    ['Time to pay', `${policy.minPaymentDays} days or more`],
    ['Rounds', `Up to ${policy.maxRounds}`],
  ];
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3 border-y border-line py-3.5">
      {items.map(([label, value]) => (
        <div key={label}><dt className="text-xs text-soft">{label}</dt><dd className="text-sm font-semibold">{value}</dd></div>
      ))}
    </dl>
  );
}

const ROWS: { field: QuoteField; label: string; show: (terms: QuoteTerms) => string | null }[] = [
  { field: 'unitPrice', label: 'Unit price', show: (t) => t.unitPrice?.toFixed(2) ?? null },
  { field: 'freightCost', label: 'Freight', show: (t) => (t.freightCost === 0 ? 'Included' : (t.freightCost?.toFixed(2) ?? null)) },
  { field: 'otherFees', label: 'Other fees', show: (t) => t.otherFees?.toFixed(2) ?? 'None stated' },
  { field: 'leadTimeDays', label: 'Lead time', show: (t) => (t.leadTimeDays === null ? null : `${t.leadTimeDays} days`) },
  { field: 'paymentDays', label: 'Time to pay', show: (t) => (t.paymentDays === null ? null : t.paymentDays === 0 ? 'Up front' : `${t.paymentDays} days`) },
];

function Comparison({ rfq, selected, onSelect, actions }: { rfq: RfqView; selected?: string; onSelect: (id: string) => void; actions?: Actions }) {
  const { quotes } = rfq;
  const costs = quotes.flatMap((quote) => quote.landedUnitCost ?? []);
  const best = Math.min(...costs);
  const tint = (quote: QuoteView) => (quote.id === selected ? 'bg-[#eef4fd]' : '');
  if (!quotes.length) return <p className="panel p-6 text-soft">No quotes yet. Add one to start comparing.</p>;
  return (
    <section className="panel overflow-x-auto" aria-label="Quote comparison">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="align-top">
            <th className="w-36 p-3"><span className="sr-only">Term</span></th>
            {quotes.map((quote) => (
              <th key={quote.id} scope="col" className={`p-3 ${tint(quote)}`}>
                <button type="button" aria-pressed={quote.id === selected} onClick={() => onSelect(quote.id)} className="cursor-pointer text-left text-base font-bold underline-offset-4 hover:underline">{nameOf(quote)}</button>
                <div className="mt-0.5 flex items-center gap-1 text-xs font-normal text-soft"><FileText size={12} aria-hidden />{quote.fileName}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tnum">
          {ROWS.map(({ field, label, show }) => (
            <tr key={field} className="border-t border-line align-top">
              <th scope="row" className="p-3 font-medium text-soft">{label}</th>
              {quotes.map((quote) => <td key={quote.id} className={`p-3 ${tint(quote)}`}><Term quote={quote} field={field} value={quote.terms && show(quote.terms)} /></td>)}
            </tr>
          ))}
          <tr className="border-t-2 border-ink align-top">
            <th scope="row" className="p-3 font-semibold">True cost per unit<div className="text-xs font-normal text-soft">with freight and fees, now</div></th>
            {quotes.map((quote) => (
              <td key={quote.id} className={`p-3 ${tint(quote)}`}>
                {quote.landedUnitCost === null ? <Missing quote={quote} /> : (
                  <>
                    <span className="text-2xl font-bold tracking-tight">{quote.landedUnitCost.toFixed(2)}</span>
                    {costs.length > 1 && quote.landedUnitCost === best && <span className="ml-2 text-xs font-semibold text-soft">lowest</span>}
                    <Verdict quote={quote} />
                  </>
                )}
              </td>
            ))}
          </tr>
          <tr className="border-t border-line">
            <th scope="row" className="p-3 font-medium text-soft">Negotiation</th>
            {quotes.map((quote) => (
              <td key={quote.id} className={`p-3 ${tint(quote)}`}>
                {quote.negotiation ? (
                  <span className={`font-semibold ${quote.negotiation.status === 'deal' ? 'text-good' : ''}`}>{STATUS[quote.negotiation.status]}</span>
                ) : actions && quote.landedUnitCost !== null ? (
                  <button type="button" className="btn btn-main" disabled={actions.busy} onClick={() => { onSelect(quote.id); actions.negotiate(quote.id); }}>Negotiate</button>
                ) : <span className="text-soft">Not started</span>}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function Term({ quote, field, value }: { quote: QuoteView; field: QuoteField; value: string | null }) {
  if (quote.status === 'reading') return <span className="text-soft">Reading…</span>;
  if (quote.status === 'failed') return <span className="text-bad">Could not read</span>;
  const evidence = quote.evidence?.[field];
  return (
    <>
      <span className={value === null ? 'font-semibold text-bad' : 'font-semibold'}>{value ?? 'Not stated'}</span>
      {value !== null && evidence && (
        <span className={`block max-w-52 truncate text-xs ${evidence.found ? 'text-soft' : 'text-bad'}`} title={evidence.text}>
          {evidence.found ? `“${evidence.text}”` : 'Not found in the document. Check it.'}
        </span>
      )}
    </>
  );
}

function Missing({ quote }: { quote: QuoteView }) {
  if (quote.status !== 'ready') return <span className="text-soft">–</span>;
  return <span className="text-bad">{quote.problems.join(' ')}</span>;
}

const SHORT: Partial<Record<QuoteView['violations'][number]['code'], string>> = { over_budget: 'Over budget', lead_time: 'Too slow', payment_terms: 'Must pay too soon' };

function Verdict({ quote }: { quote: QuoteView }) {
  if (!quote.violations.length) return <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-good"><Check size={14} aria-hidden />Within every limit</span>;
  return (
    <ul className="mt-1 space-y-0.5 text-xs font-semibold text-bad">
      {quote.violations.map((violation) => <li key={violation.code} title={violation.detail} className="flex items-center gap-1"><CircleAlert size={14} aria-hidden />{SHORT[violation.code] ?? violation.code}</li>)}
    </ul>
  );
}

function Document({ quote, actions }: { quote: QuoteView; actions?: Actions }) {
  return (
    <section className="panel grid gap-6 p-5 md:grid-cols-[1.4fr_1fr]">
      <div className="min-w-0">
        <h2 className="mb-2 font-bold">What {nameOf(quote)} sent</h2>
        <pre className="overflow-x-auto rounded-lg bg-paper p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">{quote.documentText}</pre>
      </div>
      {actions && quote.terms ? <Corrections quote={quote} terms={quote.terms} actions={actions} /> : (
        <p className="text-sm text-soft">Each value in the table shows the words it came from. The model reports terms as written, and code converts units, so “3 weeks” can't turn into 3 days.</p>
      )}
    </section>
  );
}

const EDITABLE = [['unitPrice', 'Unit price'], ['freightCost', 'Freight'], ['otherFees', 'Other fees'], ['leadTimeDays', 'Lead time (days)'], ['paymentDays', 'Days to pay']] as const;

function Corrections({ quote, terms, actions }: { quote: QuoteView; terms: QuoteTerms; actions: Actions }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const changes: Partial<QuoteTerms> = {};
    for (const [field] of EDITABLE) {
      const raw = String(form.get(field));
      const value = raw === '' ? null : Number(raw);
      if (value !== terms[field]) changes[field] = value;
    }
    if (Object.keys(changes).length) actions.correct(quote.id, changes);
  };
  return (
    <form onSubmit={submit} key={JSON.stringify(terms)}>
      <h2 className="mb-2 font-bold">Something wrong? Fix it first</h2>
      <div className="grid grid-cols-2 gap-3">
        {EDITABLE.map(([field, label]) => (
          <label key={field} className="text-xs text-soft">{label}
            <input name={field} type="number" step="any" min="0" defaultValue={terms[field] ?? ''} placeholder="Not stated" className="field tnum mt-1 text-ink" />
          </label>
        ))}
      </div>
      <button className="btn btn-quiet mt-3" disabled={actions.busy}>Save changes</button>
    </form>
  );
}

const ACTORS: Record<AuditEvent['actor'], string> = { agent: 'Agent', person: 'Person', supplier: 'Supplier', system: 'Policy' };

function AuditLog({ events }: { events: AuditEvent[] }) {
  return (
    <details className="panel group">
      <summary className="cursor-pointer p-4 font-bold">Audit log <span className="font-normal text-soft">({events.length} entries)</span></summary>
      <ol className="max-h-96 overflow-y-auto border-t border-line text-sm">
        {events.toReversed().map((event) => (
          <li key={event.id} className="grid gap-x-4 border-b border-line/70 px-4 py-2.5 sm:grid-cols-[4.5rem_4.5rem_1fr]">
            <time className="tnum text-soft" dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleTimeString('en-GB')}</time>
            <span className="text-soft">{ACTORS[event.actor]}</span>
            <div className="min-w-0"><Line>{event.action}, {event.subject}</Line><p className="line-clamp-3 break-words text-soft">{event.detail}</p></div>
          </li>
        ))}
      </ol>
    </details>
  );
}
const Line = ({ children }: { children: ReactNode }) => <p className="font-medium">{children}</p>;
