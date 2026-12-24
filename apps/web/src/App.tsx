import type { Mode } from '@quoteguard/core';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { request, unlock, type ModeInfo } from './api';
import { Landing } from './landing/Landing';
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
  const home = route === '' || route === '/';
  const results = route === '/results';
  useEffect(() => { scrollTo({ top: 0, behavior: 'instant' }); }, [route]);
  const link = (href: string, label: string, active: boolean) => (
    <a href={href} aria-current={active ? 'page' : undefined} className={`rounded-lg px-3 py-2 text-sm font-semibold ${active ? 'bg-ink/8' : 'text-ink/70 hover:text-ink'}`}>{label}</a>
  );
  return (
    <>
      <header className={home ? 'absolute inset-x-0 top-0 z-20' : 'border-b border-line bg-white'}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-8">
          <a href="#" className="wide text-xl font-extrabold tracking-tight" aria-label="QuoteGuard home">QuoteGuard</a>
          <nav aria-label="Main" className="flex gap-1">
            {link('#/demo', 'Demo', !home && !results)}
            {link('#/results', 'Results', results)}
          </nav>
          {home || results
            ? <a href="https://github.com/arpiiitver/QuoteGuard" className="ml-auto hidden rounded-lg px-3 py-2 text-sm font-semibold text-ink/70 hover:text-ink sm:block">Source on GitHub</a>
            : info && <ModeSwitch info={info} mode={mode} onChange={setMode} />}
        </div>
      </header>
      {home ? <main><Landing /></main> : (
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          {results ? (
            <Suspense fallback={<p className="text-soft">Loading results…</p>}><Results /></Suspense>
          ) : liveId ? (
            <LiveWorkspace key={liveId} id={liveId} mode={mode} />
          ) : (
            <RecordedWorkspace live={info !== undefined} mode={mode} />
          )}
        </main>
      )}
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
      <span className="hidden text-soft lg:inline">
        New live runs use {model}
        {mode === 'paid' && paid.spentUsd !== undefined && <span className="tnum"> · ${paid.spentUsd.toFixed(3)} of ${paid.budgetUsd} used</span>}
      </span>
      <div role="group" aria-label="Model mode for new requests" className="flex rounded-lg bg-paper p-1">
        {(['free', 'paid'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            disabled={value === 'paid' && !paid.configured}
            title={value === 'paid' && !paid.configured ? 'Paid mode is not set up on this server' : undefined}
            onClick={() => choose(value)}
            className={`flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-3 font-semibold capitalize disabled:cursor-not-allowed disabled:opacity-50 ${mode === value ? 'bg-ink text-white' : 'text-soft'}`}
          >
            {value === 'paid' && !paid.unlocked && <Lock size={13} aria-hidden />}
            {value}
          </button>
        ))}
      </div>
      {asking && (
        <form className="flex items-center gap-2" onSubmit={(event: FormEvent) => { event.preventDefault(); submit.mutate(); }}>
          <input autoFocus type="password" autoComplete="current-password" aria-label="Paid mode passcode" placeholder="Passcode" value={passcode} onChange={(event) => setPasscode(event.target.value)} className="field w-32" />
          <button className="btn btn-main" disabled={!passcode || submit.isPending}>Unlock</button>
          {submit.error && <span role="alert">{submit.error.message}</span>}
        </form>
      )}
    </div>
  );
}
