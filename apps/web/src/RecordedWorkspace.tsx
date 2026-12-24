import type { Mode } from '@quoteguard/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useState } from 'react';
import { request, type Recording } from './api';
import { Workspace } from './Workspace';

/** Plays back a saved run of the real app, so visitors never wait for a model. */
export function RecordedWorkspace({ live, mode }: { live: boolean; mode: Mode }) {
  const [index, setIndex] = useState(0);
  const { data, error } = useQuery({
    queryKey: ['recording'],
    queryFn: async () => {
      const response = await fetch('recording.json');
      if (!response.ok) throw new Error('The recorded demo could not be loaded.');
      return (await response.json()) as Recording;
    },
  });
  const start = useMutation({
    mutationFn: () => request<{ id: string }>('POST', '/rfqs/demo', { mode }),
    onSuccess: ({ id }) => { location.hash = `/live/${id}`; },
  });

  const frame = data?.frames[index];
  const latest = frame?.audit.at(-1);
  const last = (data?.frames.length ?? 1) - 1;
  return (
    <>
      <section className="mb-7 grid gap-x-10 gap-y-4 md:grid-cols-[1.5fr_1fr] md:items-end">
        <h1 className="max-w-xl text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">Haggle with suppliers, without breaking your own rules.</h1>
        <p className="text-soft">
          The agent reads messy quotes, compares the true cost and drafts each counteroffer. Code enforces the limits, and you approve every message.
        </p>
      </section>
      <div className="sticky top-2 z-10 mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-ink p-3 text-white shadow-lg shadow-ink/15">
        <div className="flex gap-1">
          <button type="button" className="btn bg-white/10 hover:bg-white/20" aria-label="Previous step" disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronLeft size={18} /></button>
          <button type="button" className="btn bg-gold text-ink hover:bg-[#ffc533]" disabled={!data || index === last} onClick={() => setIndex(index + 1)}>Next step<ChevronRight size={18} /></button>
        </div>
        <p className="min-w-0 flex-1 basis-60 text-sm" aria-live="polite">
          <span className="tnum mr-2 text-white/65">{data ? `${index + 1} of ${last + 1}` : ''}</span>
          {latest && <><strong>{latest.subject}</strong>: {latest.action}</>}
        </p>
        {live && (
          <button type="button" className="btn bg-white text-ink hover:bg-paper" disabled={start.isPending} onClick={() => start.mutate()}>
            <Play size={15} aria-hidden />{start.isPending ? 'Starting…' : `Run it live (${mode})`}
          </button>
        )}
      </div>
      {(error ?? start.error) && <p role="alert" className="mb-4 text-bad">{(error ?? start.error)!.message}</p>}
      {frame && <Workspace rfq={frame} focus={latest?.subject} />}
      {data && (
        <p className="mt-6 text-sm text-soft">
          Recorded on {data.recordedAt} from the real app running {data.model}. The buyer, suppliers and prices are made up, and the suppliers are simulated.
        </p>
      )}
    </>
  );
}
