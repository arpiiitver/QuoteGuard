import type { QuoteTerms } from '@quoteguard/core';
import { ArrowRight, CircleHelp, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Activity } from './Activity';
import type { NegotiationView, QuoteView, RfqView } from './api';
import { Compare } from './Compare';
import { nameOf } from './names';
import { Negotiate } from './Negotiation';
import { Sheet } from './Sheet';

export interface Actions {
  busy: boolean;
  negotiate: (quoteId: string) => void;
  approve: (negotiationId: string, edits: { unitPrice?: number; message?: string }) => void;
  /** Missing in the recorded demo, which can only move forward as it was recorded. */
  live?: {
    correct: (quoteId: string, terms: Partial<QuoteTerms>) => void;
    reject: (negotiationId: string, feedback: string) => void;
    resolve: (negotiationId: string, outcome: 'deal' | 'walked_away') => void;
  };
  /** The recorded demo negotiates in a fixed order, so only one supplier can go next. */
  only?: string;
}

export type View = 'compare' | 'negotiate' | 'activity';

const VIEWS: { id: View; name: string; hint: string }[] = [
  { id: 'compare', name: 'Compare', hint: 'What each quote really costs' },
  { id: 'negotiate', name: 'Negotiate', hint: 'Approve or change each message' },
  { id: 'activity', name: 'Activity', hint: 'Everything that has happened' },
];

export const STATUS: Record<NegotiationView['status'], string> = {
  thinking: 'Agent is writing', awaiting_approval: 'Needs your approval', escalated: 'Needs your decision',
  deal: 'Deal agreed', walked_away: 'Ended, no deal', failed: 'Agent failed',
};

export const canStart = (quote: QuoteView, actions: Actions) => !quote.negotiation && quote.landedUnitCost !== null && (!actions.only || actions.only === quote.id);

/** The same screen for live and recorded runs. `cue` moves the recorded demo to the right place on each step. */
export function Workspace({ rfq, actions, cue }: { rfq: RfqView; actions: Actions; cue?: { step: number; supplier?: string; view: View } }) {
  const [view, setView] = useState<View>(cue?.view ?? 'compare');
  const [selectedId, setSelectedId] = useState<string>();
  const [guide, setGuide] = useState(false);
  const cued = cue?.supplier && rfq.quotes.find((quote) => nameOf(quote).toLowerCase() === cue.supplier!.toLowerCase())?.id;
  useEffect(() => {
    if (!cue) return;
    if (cued) setSelectedId(cued);
    setView(cue.view);
  }, [cue?.step, cue?.view, cued]);
  const selected = rfq.quotes.find((quote) => quote.id === selectedId) ?? rfq.quotes[0];
  const open = (id: string) => { setSelectedId(id); setView('negotiate'); };
  const start = (id: string) => { open(id); actions.negotiate(id); };
  const waiting = rfq.quotes.filter((quote) => quote.negotiation?.status === 'awaiting_approval' || quote.negotiation?.status === 'escalated').length;
  return (
    <div>
      <nav aria-label="Steps" className="flex items-end gap-1 border-b border-line">
        {VIEWS.map(({ id, name, hint }, index) => (
          <button key={id} type="button" aria-current={view === id ? 'step' : undefined} onClick={() => setView(id)}
            className={`-mb-px cursor-pointer border-b-[3px] px-3 pt-2 pb-3 text-left first:pl-0 sm:px-5 ${view === id ? 'border-ink' : 'border-transparent text-soft hover:text-ink'}`}>
            <span className="flex items-center gap-2 font-bold"><span className="tnum hidden text-soft sm:inline">{index + 1}</span>{name}
              {id === 'negotiate' && waiting > 0 && <span className="tnum grid size-5 place-items-center rounded-full bg-buyer text-xs text-white" title={`${waiting} waiting for you`}>{waiting}</span>}
            </span>
            <span className="hidden text-sm text-soft md:block">{hint}</span>
          </button>
        ))}
        <button type="button" className="btn btn-text mb-1.5 ml-auto" onClick={() => setGuide(true)}><CircleHelp size={17} aria-hidden /><span className="sr-only sm:not-sr-only">How to use this</span></button>
      </nav>
      <NextStep rfq={rfq} actions={actions} view={view} selected={selected?.id} onOpen={open} onStart={start} />
      {view === 'compare' && <Compare rfq={rfq} actions={actions} onOpen={open} onStart={start} />}
      {view === 'negotiate' && <Negotiate rfq={rfq} selected={selected} onSelect={setSelectedId} actions={actions} onStart={start} />}
      {view === 'activity' && <Activity events={rfq.audit} />}
      <Guide open={guide} onClose={() => setGuide(false)} />
    </div>
  );
}

/** One sentence that says what is going on, and the one button that moves things along. */
function NextStep({ rfq, actions, view, selected, onOpen, onStart }: { rfq: RfqView; actions: Actions; view: View; selected?: string; onOpen: (id: string) => void; onStart: (id: string) => void }) {
  const { quotes, policy } = rfq;
  const find = (...states: NegotiationView['status'][]) => quotes.find((quote) => quote.negotiation && states.includes(quote.negotiation.status));
  const needsYou = find('awaiting_approval', 'escalated', 'failed');
  const thinking = find('thinking');
  const fresh = quotes.find((quote) => canStart(quote, actions));
  const deals = quotes.filter((quote) => quote.negotiation?.status === 'deal' && quote.landedUnitCost !== null).sort((a, b) => a.landedUnitCost! - b.landedUnitCost!);
  let text: string;
  let button: { label: string; go: () => void } | undefined;
  let busy = false;
  if (!quotes.length) text = 'Add a supplier’s quote to begin.';
  else if (quotes.some((quote) => quote.status === 'reading')) [text, busy] = ['Reading the quotes. This can take a minute on a small model.', true];
  else if (needsYou) {
    const here = view === 'negotiate' && selected === needsYou.id;
    text = needsYou.negotiation!.status === 'awaiting_approval' ? `The agent wrote a message to ${nameOf(needsYou)}. ${here ? 'Read it below, then approve it.' : 'It needs your approval.'}` : `The agent needs your help with ${nameOf(needsYou)}.`;
    if (!here) button = { label: 'Review it', go: () => onOpen(needsYou.id) };
  } else if (thinking) [text, busy] = [`The agent is writing to ${nameOf(thinking)}.`, true];
  else if (fresh) {
    text = deals.length ? `Next, negotiate with ${nameOf(fresh)}.` : `${quotes.filter((quote) => quote.violations.length).length} of ${quotes.length} quotes break a limit. Start negotiating to bring them down.`;
    button = { label: `Start with ${nameOf(fresh).split(' ')[0]}`, go: () => onStart(fresh.id) };
  } else if (deals.length) text = `All done. The best deal is ${nameOf(deals[0]!)}, at ${deals[0]!.landedUnitCost!.toFixed(2)} ${policy.currency} per unit.`;
  else text = 'All negotiations have ended without a deal.';
  return (
    <div className="my-5 flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-[#dfe9fb] py-2 pr-2 pl-4" aria-live="polite">
      <p className="flex min-w-0 flex-1 basis-60 items-center gap-2.5 font-medium">{busy && <LoaderCircle size={18} className="shrink-0 animate-spin" aria-hidden />}{text}</p>
      {button && <button type="button" className="btn btn-main" disabled={actions.busy} onClick={button.go}>{button.label}<ArrowRight size={16} aria-hidden /></button>}
    </div>
  );
}

function Guide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = [
    ['Compare', 'Each column is a supplier. The first column shows your limits, and any value that breaks one is red. “Check quote” opens the original document with the source of each number marked.'],
    ['Negotiate', 'Pick a supplier, then read the message the agent drafted. Nothing is sent until you approve it. You can also edit the message, ask for changes, take the current offer or end the talks.'],
    ['Activity', 'A full record of who did what. It includes moves that were blocked because they broke a limit.'],
  ];
  return (
    <Sheet open={open} onClose={onClose} title="How to use this">
      <p className="text-soft">You have three quotes for the same part and a set of limits. The goal is to get every quote inside those limits, then pick the best deal.</p>
      <ol className="mt-6 space-y-6">
        {items.map(([name, text], index) => <li key={name} className="grid grid-cols-[1.75rem_1fr]"><span className="tnum font-bold text-soft">{index + 1}</span><div><h3 className="font-bold">{name}</h3><p className="mt-1 text-soft">{text}</p></div></li>)}
      </ol>
      <h3 className="mt-8 font-bold">What is “true cost”?</h3>
      <p className="mt-1 text-soft">The unit price plus freight and fees, divided across the order. It is the fair way to compare, because a low price can hide a high shipping charge.</p>
      <p className="mt-6 text-soft">The blue bar at the top always tells you what to do next.</p>
    </Sheet>
  );
}
