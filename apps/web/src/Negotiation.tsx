import type { Decision, Policy, Step } from '@quoteguard/core';
import { Ban, Search, Calculator, Send } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { NegotiationView, QuoteView } from './api';
import { nameOf, type Actions } from './Workspace';

const PriceChart = lazy(() => import('./PriceChart').then((module) => ({ default: module.PriceChart })));

interface Props {
  quote: QuoteView;
  negotiation: NegotiationView;
  policy: Policy;
  actions?: Actions;
}

export function Negotiation({ quote, negotiation, policy, actions }: Props) {
  const { turns, draft, status, steps } = negotiation;
  return (
    <section className="grid items-start gap-5 lg:grid-cols-[1.35fr_1fr]">
      <div className="panel p-5">
        <h2 className="mb-4 font-bold">Conversation with {nameOf(quote)}</h2>
        <ol className="space-y-4">
          {turns.map((turn, index) => (
            <li key={index} className={turn.from === 'buyer' ? 'pl-8 sm:pl-16' : 'pr-8 sm:pr-16'}>
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-soft">
                <span className={`size-2 rounded-full ${turn.from === 'buyer' ? 'bg-buyer' : 'bg-supplier'}`} aria-hidden />
                {turn.from === 'buyer' ? 'You' : nameOf(quote)}{index === 0 && ', opening quote'}
              </p>
              <p className={`rounded-xl px-4 py-3 text-sm whitespace-pre-line ${turn.from === 'buyer' ? 'bg-[#e6f0fc]' : 'bg-paper'} ${index === 0 ? 'max-h-44 overflow-y-auto' : ''}`}>{turn.text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-5 border-t border-line pt-5" aria-live="polite">
          {status === 'thinking' && <p className="text-sm text-soft">The agent is working on the next move…</p>}
          {status === 'deal' && <p className="font-semibold text-good">Deal at {negotiation.offer.unitPrice.toFixed(2)} {policy.currency}, {quote.landedUnitCost?.toFixed(2)} all in.</p>}
          {status === 'walked_away' && <p className="font-semibold">Ended without a deal.</p>}
          {status === 'awaiting_approval' && draft && draft.action !== 'escalate' && <Draft key={JSON.stringify(draft)} draft={draft} id={negotiation.id} actions={actions} />}
          {(status === 'escalated' || status === 'failed') && (
            <div>
              <p className="font-semibold">{status === 'failed' ? 'The agent failed. You can ask it to try again.' : 'The agent needs a person here.'}</p>
              {draft?.action === 'escalate' && <p className="mt-1 text-sm text-soft">{draft.reason}</p>}
              {actions && <Guidance id={negotiation.id} actions={actions} />}
            </div>
          )}
        </div>
      </div>
      <div className="space-y-5">
        <div className="panel p-5">
          <h2 className="font-bold">Unit price by round</h2>
          <Suspense fallback={<div className="h-56" />}><PriceChart turns={turns} offer={negotiation.offer} policy={policy} supplier={nameOf(quote)} /></Suspense>
        </div>
        <Steps steps={steps} />
      </div>
    </section>
  );
}

const TITLES = { counter: 'Draft counteroffer', accept: 'Draft acceptance', walk_away: 'Draft goodbye' };

function Draft({ draft, id, actions }: { draft: Exclude<Decision, { action: 'escalate' }>; id: string; actions?: Actions }) {
  const [message, setMessage] = useState(draft.message);
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h3 className="font-bold">{TITLES[draft.action]}</h3>
        {draft.action === 'counter' && <span className="tnum text-sm text-soft">{draft.unitPrice.toFixed(2)} per unit, {draft.leadTimeDays} days lead time, {draft.paymentDays} days to pay</span>}
      </div>
      {actions ? (
        <>
          <textarea aria-label="Message to the supplier" rows={7} className="field" value={message} onChange={(event) => setMessage(event.target.value)} />
          <button type="button" className="btn btn-main mt-2" disabled={actions.busy || !message.trim()} onClick={() => actions.approve(id, message === draft.message ? {} : { message })}>
            <Send size={15} aria-hidden />Approve and send
          </button>
          <Guidance id={id} actions={actions} />
        </>
      ) : <p className="rounded-xl border border-dashed border-buyer/60 px-4 py-3 text-sm whitespace-pre-line">{draft.message}</p>}
    </div>
  );
}

function Guidance({ id, actions }: { id: string; actions: Actions }) {
  const [feedback, setFeedback] = useState('');
  return (
    <div className="mt-4 flex flex-wrap items-end gap-2">
      <label className="min-w-48 flex-1 text-xs text-soft">Or tell the agent what to change
        <input className="field mt-1 text-ink" value={feedback} maxLength={500} onChange={(event) => setFeedback(event.target.value)} placeholder="Ask for a lower price first" />
      </label>
      <button type="button" className="btn btn-quiet" disabled={actions.busy || !feedback.trim()} onClick={() => actions.reject(id, feedback)}>Redraft</button>
      <button type="button" className="btn btn-quiet" disabled={actions.busy} onClick={() => actions.resolve(id, 'deal')}>Take their offer</button>
      <button type="button" className="btn btn-quiet" disabled={actions.busy} onClick={() => actions.resolve(id, 'walked_away')}>End it</button>
    </div>
  );
}

function Steps({ steps }: { steps: Step[] }) {
  if (!steps.length) return null;
  return (
    <div className="panel p-5">
      <h2 className="font-bold">What the agent did</h2>
      <p className="mb-3 text-sm text-soft">Private. The supplier never sees this, and neither does the step that writes the email.</p>
      <ol className="max-h-[28rem] space-y-3 overflow-y-auto pr-1 text-sm">
        {steps.toReversed().map((step, index) => (
          <li key={steps.length - index} className="flex gap-2.5">
            {step.kind === 'tool' ? (
              <>
                {step.tool === 'search' ? <Search size={16} className="mt-0.5 shrink-0 text-soft" aria-hidden /> : <Calculator size={16} className="mt-0.5 shrink-0 text-soft" aria-hidden />}
                <div className="min-w-0"><p className="font-medium">{step.tool === 'search' ? `Searched for “${step.input}”` : `Calculated the true cost at ${step.input}`}</p><p className="line-clamp-3 text-soft">{step.output}</p></div>
              </>
            ) : step.blocked ? (
              <>
                <Ban size={16} className="mt-0.5 shrink-0 text-bad" aria-hidden />
                <div className="min-w-0"><p className="font-medium text-bad">Policy blocked a {step.decision.action.replace('_', ' ')}</p><p className="text-soft">{step.violations.map((violation) => violation.detail).join(' ')}</p></div>
              </>
            ) : (
              <>
                <Send size={16} className="mt-0.5 shrink-0 text-soft" aria-hidden />
                <div className="min-w-0"><p className="font-medium">Chose to {step.decision.action.replace('_', ' ')}{step.decision.action === 'counter' && ` at ${step.decision.unitPrice.toFixed(2)}`}</p><p className="line-clamp-3 text-soft">{step.decision.reason}</p></div>
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
