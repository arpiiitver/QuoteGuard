import type { Mode } from '@quoteguard/core';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { request, unlock, type ModeInfo } from './api';
import { LiveWorkspace } from './LiveWorkspace';
import { RecordedWorkspace } from './RecordedWorkspace';

const Results = lazy(() => import('./Results').then((module) => ({ default: module.Results })));
const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

export function App() {
  return (
    <QueryClientProvider client={client}>
      <Shell />
    </QueryClientProvider>
  );
}

function useRoute(): string {
  const [route, setRoute] = useState(location.hash.slice(1));
  useEffect(() => {
    const update = () => setRoute(location.hash.slice(1));
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return route;
}

function Shell() {
  const route = useRoute();
  const [mode, setMode] = useState<Mode>('free');
  // On a static host there is no API. Then this fails and only the recorded demo is offered.
  const { data: info } = useQuery({ queryKey: ['mode'], queryFn: () => request<ModeInfo>('GET', '/mode') });
  const liveId = /^\/live\/([\w-]+)$/.exec(route)?.[1];
  const link = (href: string, label: string, active: boolean) => (
    <a href={href} aria-current={active ? 'page' : undefined} className={`rounded-md px-2.5 py-1.5 text-sm font-medium ${active ? 'bg-white/15 text-white' : 'text-white/75 hover:text-white'}`}>
      {label}
    </a>
  );
  return (
    <>
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <a href="#" className="text-lg font-bold tracking-tight">Quote<span className="text-gold">Guard</span></a>
          <nav className="flex gap-1">
            {link('#', 'Workspace', route !== '/results')}
            {link('#/results', 'Results', route === '/results')}
          </nav>
          {info && <ModeSwitch info={info} mode={mode} onChange={setMode} />}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-7">
        {route === '/results' ? (
          <Suspense fallback={<p className="text-soft">Loading results…</p>}><Results /></Suspense>
        ) : liveId ? (
          <LiveWorkspace key={liveId} id={liveId} mode={mode} />
        ) : (
          <RecordedWorkspace live={info !== undefined} mode={mode} />
        )}
      </main>
    </>
  );
}

function ModeSwitch({ info, mode, onChange }: { info: ModeInfo; mode: Mode; onChange: (mode: Mode) => void }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [passcode, setPasscode] = useState('');
  const submit = useMutation({
    mutationFn: () => unlock(passcode),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['mode'] });
      setAsking(false);
      setPasscode('');
      onChange('paid');
    },
  });
  const { paid } = info;
  const choose = (next: Mode) => {
    if (next === 'paid' && !paid.unlocked) return setAsking(true);
    setAsking(false);
    onChange(next);
  };
  const model = (mode === 'paid' ? paid : info.free).negotiate ?? 'no model available';
  return (
    <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
      <span className="hidden text-white/70 sm:inline">
        {model}
        {mode === 'paid' && paid.spentUsd !== undefined && <span className="tnum"> · ${paid.spentUsd.toFixed(3)} of ${paid.budgetUsd} used</span>}
      </span>
      <div role="group" aria-label="Model mode for new requests" className="flex rounded-lg bg-white/10 p-0.5">
        {(['free', 'paid'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            disabled={value === 'paid' && !paid.configured}
            title={value === 'paid' && !paid.configured ? 'Paid mode is not set up on this server' : undefined}
            onClick={() => choose(value)}
            className={`flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-3 font-semibold capitalize disabled:cursor-not-allowed disabled:opacity-50 ${mode === value ? 'bg-white text-ink' : 'text-white/80'}`}
          >
            {value === 'paid' && !paid.unlocked && <Lock size={13} aria-hidden />}
            {value}
          </button>
        ))}
      </div>
      {asking && (
        <form className="flex items-center gap-2" onSubmit={(event: FormEvent) => { event.preventDefault(); submit.mutate(); }}>
          <input autoFocus type="password" autoComplete="current-password" aria-label="Paid mode passcode" placeholder="Passcode" value={passcode} onChange={(event) => setPasscode(event.target.value)} className="w-32 rounded-md bg-white px-2 py-1.5 text-ink" />
          <button className="cursor-pointer rounded-md bg-gold px-3 py-1.5 font-semibold text-ink" disabled={!passcode || submit.isPending}>Unlock</button>
          {submit.error && <span role="alert">{submit.error.message}</span>}
        </form>
      )}
    </div>
  );
}
