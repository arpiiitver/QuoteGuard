import { useState } from 'react';
import type { AuditEvent } from './api';

const ACTORS: Record<AuditEvent['actor'], string> = { agent: 'Agent', person: 'You', supplier: 'Supplier', system: 'Limits check' };

export function Activity({ events }: { events: AuditEvent[] }) {
  const [actor, setActor] = useState<AuditEvent['actor'] | 'all'>('all');
  const shown = events.filter((event) => actor === 'all' || event.actor === actor).toReversed();
  const present = (['agent', 'system', 'person', 'supplier'] as const).filter((value) => events.some((event) => event.actor === value));
  return (
    <section aria-label="Activity">
      <div role="group" aria-label="Show actions by" className="mb-4 flex flex-wrap gap-1.5">
        {(['all', ...present] as const).map((value) => (
          <button key={value} type="button" aria-pressed={actor === value} onClick={() => setActor(value)} className={`btn ${actor === value ? 'btn-main' : 'btn-quiet'}`}>{value === 'all' ? 'Everything' : ACTORS[value]}</button>
        ))}
      </div>
      <ol className="panel divide-y divide-line">
        {shown.map((event) => (
          <li key={event.id} className="grid gap-x-5 gap-y-0.5 px-5 py-3.5 sm:grid-cols-[4.5rem_6.5rem_1fr]">
            <time className="tnum text-sm text-soft" dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleTimeString('en-GB')}</time>
            <span className={`text-sm ${event.actor === 'system' ? 'font-semibold text-bad' : 'text-soft'}`}>{ACTORS[event.actor]}</span>
            <div className="min-w-0"><p className="font-semibold">{event.action}, {event.subject}</p><p className="line-clamp-3 text-sm break-words text-soft">{event.detail}</p></div>
          </li>
        ))}
        {!shown.length && <li className="p-6 text-soft">Nothing here yet.</li>}
      </ol>
    </section>
  );
}
