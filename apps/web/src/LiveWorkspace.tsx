import type { Mode } from '@quoteguard/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useEffect } from 'react';
import { request, type RfqView } from './api';
import { Workspace, type Actions } from './Workspace';

export function LiveWorkspace({ id, mode }: { id: string; mode: Mode }) {
  const queryClient = useQueryClient();
  const { data: rfq, error } = useQuery({
    queryKey: ['rfq', id],
    queryFn: () => request<RfqView>('GET', `/rfqs/${id}`),
    // Events do most of the work. This covers a dropped connection while the agent is busy.
    refetchInterval: ({ state }) => (state.data?.quotes.some((quote) => quote.status === 'reading' || quote.negotiation?.status === 'thinking') ? 5000 : false),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['rfq', id] });

  useEffect(() => {
    const source = new EventSource(`api/rfqs/${id}/events`);
    source.onmessage = (event) => {
      if (event.data !== 'changed') return;
      void queryClient.invalidateQueries({ queryKey: ['rfq', id] });
      void queryClient.invalidateQueries({ queryKey: ['mode'] });
    };
    // Catch up on anything missed while the connection was down.
    source.onopen = () => void queryClient.invalidateQueries({ queryKey: ['rfq', id] });
    return () => source.close();
  }, [id, queryClient]);

  const act = useMutation({ mutationFn: ({ method, path, body }: { method: string; path: string; body?: object }) => request(method, path, body), onSettled: refresh });
  const again = useMutation({
    mutationFn: () => request<{ id: string }>('POST', '/rfqs/demo', { mode }),
    onSuccess: (created) => { location.hash = `/live/${created.id}`; },
  });
  const post = (path: string, body?: object) => act.mutate({ method: 'POST', path, body });
  const actions: Actions = {
    busy: act.isPending,
    negotiate: (quoteId) => post(`/quotes/${quoteId}/negotiate`),
    correct: (quoteId, terms) => act.mutate({ method: 'PATCH', path: `/quotes/${quoteId}/terms`, body: terms }),
    approve: (negotiationId, edits) => post(`/negotiations/${negotiationId}/approve`, edits),
    reject: (negotiationId, feedback) => post(`/negotiations/${negotiationId}/reject`, { feedback }),
    resolve: (negotiationId, outcome) => post(`/negotiations/${negotiationId}/resolve`, { outcome }),
  };
  const upload = (file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    post(`/rfqs/${id}/quotes`, form);
  };
  const problem = act.error ?? again.error ?? error;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold tracking-tight">Live request{rfq && <span className="ml-2 text-base font-medium text-soft">{rfq.mode} mode</span>}</h1>
        <label className="btn btn-quiet has-focus-visible:outline-2 has-focus-visible:outline-buyer">
          <Upload size={15} aria-hidden />Add a quote
          <input type="file" accept=".pdf,.xlsx,.txt,.eml" className="sr-only" onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} />
        </label>
        <button type="button" className="btn btn-quiet" disabled={again.isPending} onClick={() => again.mutate()}>Start over</button>
      </div>
      {problem && <p role="alert" className="mb-4 rounded-lg border border-bad/30 bg-bad/5 px-3 py-2 text-sm text-bad">{problem.message}</p>}
      {rfq ? <Workspace rfq={rfq} actions={actions} /> : !error && <p className="text-soft">Loading…</p>}
      <p className="mt-6 text-sm text-soft">Suppliers are simulated, and uploaded quotes get a simulated one too. Upload made-up documents only: requests are kept for 7 days, and free-tier providers may use what they receive.</p>
    </>
  );
}
