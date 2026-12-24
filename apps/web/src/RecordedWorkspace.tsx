import type { Mode } from '@quoteguard/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { loadRecording, request } from './api';
import { nameOf } from './names';
import { RequestTitle } from './RequestTitle';
import { Workspace, type Actions } from './Workspace';

/** Plays back a saved run of the real app, so visitors never wait for a model. Its buttons move the run forward. */
export function RecordedWorkspace({ live, mode }: { live: boolean; mode: Mode }) {
  const [index, setIndex] = useState(0);
  const { data, error } = useQuery({ queryKey: ['recording'], queryFn: loadRecording });
  const start = useMutation({
    mutationFn: () => request<{ id: string }>('POST', '/rfqs/demo', { mode }),
    onSuccess: ({ id }) => { location.hash = `/live/${id}`; },
  });
  const problem = error ?? start.error;
  if (!data) return problem ? <p role="alert" className="text-bad">{problem.message}</p> : <p className="text-soft">Loading…</p>;

  const last = data.frames.length - 1;
  const frame = data.frames[index]!;
  const go = (to: number) => { setIndex(Math.min(last, Math.max(0, to))); scrollTo({ top: 0 }); };
  const next = () => go(index + 1);
  const upcoming = data.frames[index + 1]?.audit.at(-1)?.subject.toLowerCase();
  const actions: Actions = { busy: false, negotiate: next, approve: next, only: frame.quotes.find((quote) => nameOf(quote).toLowerCase() === upcoming)?.id ?? 'none' };
  return (
    <>
      <RequestTitle rfq={frame} note="A recorded run you can click through">
        <div className="flex items-center rounded-lg bg-white shadow-[inset_0_0_0_1px_var(--color-line)]" role="group" aria-label="Recorded demo controls">
          <button type="button" className="btn btn-text" aria-label="Previous step" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft size={18} /></button>
          <p className="tnum min-w-24 text-center text-sm" aria-live="polite">Step {index + 1} of {last + 1}</p>
          {index === last
            ? <button type="button" className="btn btn-text" aria-label="Start again" onClick={() => go(0)}><RotateCcw size={16} /></button>
            : <button type="button" className="btn btn-text" aria-label="Next step" onClick={next}><ChevronRight size={18} /></button>}
        </div>
        {live && <button type="button" className="btn btn-quiet" disabled={start.isPending} onClick={() => start.mutate()}><Play size={15} aria-hidden />{start.isPending ? 'Starting…' : 'Run it live'}</button>}
      </RequestTitle>
      {problem && <p role="alert" className="mb-4 text-bad">{problem.message}</p>}
      <Workspace rfq={frame} actions={actions} cue={{ step: index, supplier: index ? frame.audit.at(-1)?.subject : undefined, view: index ? 'negotiate' : 'compare' }} />
      <p className="mt-8 max-w-2xl text-sm text-soft">Recorded on {data.recordedAt} from the real app running {data.model}. The buyer, suppliers and prices are made up, and the suppliers are simulated.</p>
    </>
  );
}
