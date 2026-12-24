import type { Decision, Policy, Step } from '@quoteguard/core';
import { Ban, Calculator, Check, ChevronDown, Search, Send } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { NegotiationView, QuoteView, RfqView } from './api';
import { nameOf } from './names';
import { canStart, STATUS, type Actions } from './Workspace';

const PriceChart = lazy(() => import('./PriceChart').then((module) => ({ default: module.PriceChart })));

export function Negotiate({ rfq, selected, onSelect, actions, onStart }: { rfq: RfqView; selected?: QuoteView; onSelect: (id: string) => void; actions: Actions; onStart: (id: string) => void }) {
  if (!selected) return <p className="panel p-6 text-soft">Add a quote first. Then you can negotiate it here.</p>;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
      <div role="group" aria-label="Suppliers" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:sticky lg:top-4 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {rfq.quotes.map((quote) => {
          const on = quote.id === selected.id;
          const status = quote.negotiation?.status;
          return (
            <button key={quote.id} type="button" aria-pressed={on} onClick={() => onSelect(quote.id)} className={`min-w-44 cursor-pointer rounded-xl p-3.5 text-left ${on ? 'bg-ink text-white' : 'panel hover:bg-[#fafcfd]'}`}>
              <span className="block font-bold">{nameOf(quote)}</span>
              <span className={`tnum mt-0.5 block text-sm ${on ? 'text-white/75' : 'text-soft'}`}>{quote.landedUnitCost?.toFixed(2) ?? '–'} all in</span>
              <span className={`mt-1.5 flex items-center gap-1 text-sm font-semibold ${on ? '' : status === 'deal' ? 'text-good' : status === 'awaiting_approval' || status === 'escalated' ? 'text-buyer' : 'text-soft'}`}>{status === 'deal' && <Check size={15} aria-hidden />}{status ? STATUS[status] : 'Not started'}</span>
            </button>
          );
        })}
      </div>
      {selected.negotiation ? <Talks key={selected.id} quote={selected} negotiation={selected.negotiation} policy={rfq.policy} actions={actions} /> : (
        <div className="panel p-8">
          <h2 className="text-xl font-bold">No talks with {nameOf(selected)} yet</h2>
          <p className="mt-1.5 max-w-md text-soft">The agent will draft a first message for you to approve. Nothing is sent before that.</p>
          {canStart(selected, actions)
            ? <button type="button" className="btn btn-main mt-5" disabled={actions.busy} onClick={() => onStart(selected.id)}>Start negotiating</button>
            : <p className="mt-5 text-sm font-medium">{actions.only ? 'This recorded demo gets to this supplier later.' : 'This quote is missing a value. Correct it under Compare first.'}</p>}
        </div>
      )}
    </div>
  );
}

function Talks({ quote, negotiation, policy, actions }: { quote: QuoteView; negotiation: NegotiationView; policy: Policy; actions: Actions }) {
  const { turns, draft, status, steps } = negotiation;
  const needsHelp = status === 'escalated' || status === 'failed';
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-6">
        {status === 'awaiting_approval' && draft && draft.action !== 'escalate' && <Draft key={JSON.stringify(draft)} draft={draft} id={negotiation.id} actions={actions} />}
        {status === 'thinking' && <p className="panel p-5 text-soft">The agent is working on the next message. It will appear here for you to approve.</p>}
        {status === 'deal' && <div className="rounded-xl bg-[#dff1e8] p-5"><p className="text-xl font-bold text-good">Deal at {negotiation.offer.unitPrice.toFixed(2)} {policy.currency}</p><p className="mt-0.5">{quote.landedUnitCost?.toFixed(2)} per unit with freight and fees, inside every limit.</p></div>}
        {status === 'walked_away' && <p className="panel p-5 font-semibold">These talks ended without a deal.</p>}
        {needsHelp && (
          <div className="panel p-5">
            <h2 className="text-lg font-bold">{status === 'failed' ? 'The agent failed. Ask it to try again.' : 'The agent needs a person here'}</h2>
            {draft?.action === 'escalate' && <p className="mt-1 text-soft">{draft.reason}</p>}
            <Choices id={negotiation.id} actions={actions} open />
          </div>
        )}
        <section aria-label={`Messages with ${nameOf(quote)}`}>
          <h2 className="mb-3 font-bold">Messages <span className="font-normal text-soft">newest first</span></h2>
          <ol className="space-y-3">
            {turns.map((turn, index) => {
              const mine = turn.from === 'buyer';
              return (
                <li key={index} className={`rounded-xl px-4 py-3 ${mine ? 'ml-6 bg-[#dfe9fb] sm:ml-14' : 'panel mr-6 sm:mr-14'}`}>
                  <p className="mb-1 flex justify-between gap-3 text-sm font-semibold"><span className={mine ? 'text-buyer' : ''}>{mine ? 'You' : nameOf(quote)}{index === 0 && ', opening quote'}</span>{turn.offer && <span className="tnum">{turn.offer.unitPrice.toFixed(2)}</span>}</p>
                  <p className={`text-sm break-words whitespace-pre-line ${index === 0 ? 'max-h-36 overflow-y-auto' : ''}`} tabIndex={index === 0 ? 0 : undefined}>{turn.text}</p>
                </li>
              );
            }).toReversed()}
          </ol>
        </section>
      </div>
      <div className="min-w-0 space-y-5">
        <section className="panel p-5">
          <h2 className="font-bold">Unit price by round</h2>
          <Suspense fallback={<div className="h-64" />}><PriceChart turns={turns} offer={negotiation.offer} policy={policy} supplier={nameOf(quote)} /></Suspense>
        </section>
        <Reasoning steps={steps} />
      </div>
    </div>
  );
}

const TITLES = { counter: 'Approve this counteroffer?', accept: 'Approve this acceptance?', walk_away: 'Approve this goodbye?' };

function Draft({ draft, id, actions }: { draft: Exclude<Decision, { action: 'escalate' }>; id: string; actions: Actions }) {
  const [message, setMessage] = useState(draft.message);
  return (
    <section className="rounded-xl bg-white p-5 shadow-[0_0_0_2px_var(--color-buyer)]">
      <h2 className="text-lg font-bold">{TITLES[draft.action]}</h2>
      {draft.action === 'counter' && (
        <dl className="tnum mt-3 flex flex-wrap gap-x-7 gap-y-2">
          {[['Unit price', draft.unitPrice.toFixed(2)], ['Delivery', `${draft.leadTimeDays} days`], ['Time to pay', `${draft.paymentDays} days`]].map(([label, value]) => <div key={label}><dt className="text-sm text-soft">{label}</dt><dd className="text-lg font-bold">{value}</dd></div>)}
        </dl>
      )}
      {actions.live
        ? <textarea aria-label="Message to the supplier" rows={7} className="field mt-4 leading-relaxed" value={message} onChange={(event) => setMessage(event.target.value)} />
        : <p className="mt-4 rounded-lg bg-paper px-4 py-3 text-sm leading-relaxed whitespace-pre-line">{draft.message}</p>}
      <button type="button" className="btn btn-main mt-4" disabled={actions.busy || !message.trim()} onClick={() => actions.approve(id, message === draft.message ? {} : { message })}><Send size={15} aria-hidden />Approve and send</button>
      {actions.live ? <Choices id={id} actions={actions} /> : <p className="mt-3 text-sm text-soft">In a live run you can also edit this, ask for changes, take their offer or end the talks.</p>}
    </section>
  );
}

/** The less common choices, kept behind the main button. */
function Choices({ id, actions, open }: { id: string; actions: Actions; open?: boolean }) {
  const [asking, setAsking] = useState(open ?? false);
  const [feedback, setFeedback] = useState('');
  const { live, busy } = actions;
  if (!live) return null;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <div className="-ml-2.5 flex flex-wrap">
        {!open && <button type="button" aria-expanded={asking} className="btn btn-text" onClick={() => setAsking(!asking)}>Ask for changes</button>}
        <button type="button" className="btn btn-text" disabled={busy} onClick={() => live.resolve(id, 'deal')}>Take their offer</button>
        <button type="button" className="btn btn-text" disabled={busy} onClick={() => live.resolve(id, 'walked_away')}>End without a deal</button>
      </div>
      {asking && (
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); live.reject(id, feedback); }}>
          <label className="min-w-48 flex-1 text-sm text-soft">What should the agent change?
            <input className="field mt-1 text-ink" value={feedback} maxLength={500} onChange={(event) => setFeedback(event.target.value)} placeholder="Ask for a lower price first" />
          </label>
          <button className="btn btn-quiet" disabled={busy || !feedback.trim()}>Write a new draft</button>
        </form>
      )}
    </div>
  );
}

function Reasoning({ steps }: { steps: Step[] }) {
  if (!steps.length) return null;
  const blocked = steps.filter((step) => step.kind === 'proposal' && step.blocked).length;
  return (
    <details className="panel group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-5 [&::-webkit-details-marker]:hidden">
        <span><span className="block font-bold">Why the agent did this</span><span className="text-sm text-soft">{steps.length} steps{blocked > 0 && <>, <span className="font-semibold text-bad">{blocked} blocked</span></>}. The supplier never sees these.</span></span>
        <ChevronDown size={18} className="shrink-0 text-soft group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="space-y-4 border-t border-line p-5 text-sm">
        {steps.toReversed().map((step, index) => {
          const Icon = step.kind === 'tool' ? (step.tool === 'search' ? Search : Calculator) : step.blocked ? Ban : Send;
          const bad = step.kind === 'proposal' && step.blocked;
          const title = step.kind === 'tool' ? (step.tool === 'search' ? `Searched past orders for “${step.input}”` : `Worked out the true cost at ${step.input}`)
            : bad ? `Blocked: ${step.decision.action.replace('_', ' ')}${step.decision.action === 'counter' ? ` at ${step.decision.unitPrice.toFixed(2)}` : ''}`
            : `Chose to ${step.decision.action.replace('_', ' ')}${step.decision.action === 'counter' ? ` at ${step.decision.unitPrice.toFixed(2)}` : ''}`;
          const detail = step.kind === 'tool' ? step.output : bad ? step.violations.map((violation) => violation.detail).join(' ') : step.decision.reason;
          return (
            <li key={steps.length - index} className="flex gap-2.5">
              <Icon size={16} className={`mt-0.5 shrink-0 ${bad ? 'text-bad' : 'text-soft'}`} aria-hidden />
              <div className="min-w-0"><p className={`font-semibold ${bad ? 'text-bad' : ''}`}>{title}</p><p className="line-clamp-3 break-words text-soft">{detail}</p></div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
