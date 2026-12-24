import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Ban } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import evals from '../../../../packages/evals/results/negotiation-ollama.json';
import { loadRecording } from '../api';
import type { Scroll } from './Scene';
import { toStory, type Story } from './story';

const Scene = lazy(() => import('./Scene'));
const percent = (value: number) => `${Math.round(value * 100)}%`;

export function Landing() {
  const { data } = useQuery({ queryKey: ['recording'], queryFn: loadRecording });
  const story = useMemo(() => data && toStory(data), [data]);
  const scroll = useRef<Scroll>({ beat: 0, round: 0 });
  const track = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  const [active, setActive] = useState(true);
  const still = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const rounds = story?.rounds ?? 5;

  useEffect(() => {
    const update = () => {
      const node = track.current;
      if (!node) return;
      const beats = [...node.querySelectorAll<HTMLElement>('[data-beat]')];
      const middle = innerHeight * 0.55;
      const beat = Math.max(0, beats.findLastIndex((section) => section.getBoundingClientRect().top <= middle));
      const bargaining = beats[2]!.getBoundingClientRect();
      const progress = -bargaining.top / (bargaining.height - innerHeight);
      const next = Math.min(rounds, Math.max(0, Math.floor(progress * (rounds + 1))));
      scroll.current = { beat, round: next };
      setRound(next);
      setActive(node.getBoundingClientRect().bottom > 0);
    };
    update();
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    return () => { removeEventListener('scroll', update); removeEventListener('resize', update); };
  }, [rounds]);

  const kestrel = story?.tracks.find((item) => item.name === 'Kestrel');
  const best = story && Math.min(...story.tracks.map((item) => item.costs.at(-1)!));
  const opening = story && Math.min(...story.tracks.map((item) => item.costs[0]!));
  return (
    <>
      <div ref={track} className="relative bg-sky">
        <div className="sticky top-0 h-svh overflow-hidden">
          {story && <SceneGuard fallback={<FlatStory story={story} />}><Suspense fallback={null}><Scene story={story} scroll={scroll} active={active} still={still} /></Suspense></SceneGuard>}
        </div>
        <div className="relative z-10 -mt-[100svh]">
          <Beat first>
            <h1 className="wide text-[clamp(2.3rem,4vw,3.6rem)] leading-[1.02] font-extrabold tracking-[-0.03em] text-balance">The negotiator that can’t go over budget</h1>
            <p className="mt-5 max-w-md leading-relaxed text-ink/80 sm:text-lg">QuoteGuard reads supplier quotes, finds the true cost and drafts every counteroffer. Code enforces your limits, and nothing is sent until you approve it.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#/demo" className="btn btn-main btn-lg">Try the demo<ArrowRight size={18} aria-hidden /></a>
              <a href="#/results" className="btn btn-quiet btn-lg">See test results</a>
            </div>
            <p className="mt-6 hidden max-w-sm text-sm text-ink/70 lg:block"><span className="mr-1.5 inline-block h-2 w-4 rounded-[2px] bg-over" aria-hidden />Each plate is 10 cents per unit. Orange plates are over the limit. Scroll to watch them go.</p>
          </Beat>
          <Beat>
            <h2 className="title">It reads whatever suppliers send</h2>
            <p className="lede">Emails, PDFs and spreadsheets become one fair comparison, with the source of every number marked.</p>
            {kestrel && <p className="lede">Kestrel looks cheapest at <b>{kestrel.openingPrice.toFixed(2)}</b>. Add its tooling charge and shipping, and it costs the most: <b>{kestrel.costs[0]!.toFixed(2)}</b>.</p>}
          </Beat>
          <Beat tall>
            <h2 className="title">It bargains, round by round</h2>
            <p className="lede">Each message waits for your yes. You can edit it, or tell the agent what to change.</p>
            <div className="mt-6" aria-hidden>
              <p className="tnum text-sm font-semibold">{round === 0 ? 'Opening quotes' : `Round ${round} of ${rounds}`}</p>
              <div className="mt-2 flex max-w-xs gap-1.5">
                {Array.from({ length: rounds }, (_, index) => <span key={index} className={`h-1.5 flex-1 rounded-full transition-colors duration-200 ${index < round ? 'bg-ink' : 'bg-ink/15'}`} />)}
              </div>
            </div>
            {story && <p className="mt-5 max-w-md text-sm text-ink/70">A real recorded run. The best price fell from {opening!.toFixed(2)} to {best!.toFixed(2)}, which saves ${Math.round((opening! - best!) * story.quantity)} on {story.quantity} parts.</p>}
          </Beat>
          <Beat>
            <h2 className="title">Messages that break a limit are never sent</h2>
            <p className="lede">The AI can suggest anything. Ordinary code checks each move before you even see it, so no clever supplier email can talk it past a limit.</p>
            <div className="mt-6 max-w-md rounded-xl bg-white p-4 shadow-[0_12px_32px_-12px_rgb(13_27_42/0.25)]">
              <p className="flex items-center gap-2 font-semibold text-bad"><Ban size={17} aria-hidden />Blocked: ask Northwind for 4.21</p>
              <p className="mt-1 text-sm text-soft">With freight that is 4.57 per unit, over the 4.40 limit. The AI was told why and had to try again.</p>
            </div>
          </Beat>
        </div>
      </div>
      <HowTo />
      <Proof />
      <footer className="bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-8 px-5 py-16 sm:px-8 sm:py-24">
          <div>
            <h2 className="wide max-w-xl text-3xl font-bold tracking-tight text-balance sm:text-5xl sm:leading-[1.05]">Take three suppliers from quote to deal</h2>
            <p className="mt-4 max-w-md text-white/70">The demo takes about two minutes and needs no sign-up. Suppliers and prices are made up.</p>
          </div>
          <a href="#/demo" className="btn btn-lg bg-white text-ink">Try the demo<ArrowRight size={18} aria-hidden /></a>
        </div>
      </footer>
    </>
  );
}

function Beat({ children, first, tall }: { children: ReactNode; first?: boolean; tall?: boolean }) {
  return (
    <section data-beat className={tall ? 'h-[260svh]' : first ? 'h-svh' : 'h-[130svh]'}>
      <div className="pointer-events-none sticky top-0 mx-auto flex h-svh max-w-6xl flex-col justify-end px-5 pb-8 sm:px-8 lg:justify-center lg:pb-0">
        <div className={`beat-copy pointer-events-auto ${first ? 'lg:max-w-[33rem]' : 'lg:max-w-[25rem]'}`}>{children}</div>
      </div>
    </section>
  );
}

const STEPS = [
  ['Compare', 'See each quote’s true cost next to your limits. Anything over a limit is marked. Open a quote to check where a number came from.'],
  ['Negotiate', 'Read the drafted message for one supplier at a time, then approve it, change it or end the talks.'],
  ['Activity', 'Look back at every message, decision and blocked move, in order.'],
] as const;

function HowTo() {
  return (
    <section className="bg-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-[1fr_1.5fr]">
        <h2 className="wide text-3xl font-bold tracking-tight text-balance sm:text-4xl">Three screens, in the order you need them</h2>
        <ol>
          {STEPS.map(([name, text], index) => (
            <li key={name} className="grid grid-cols-[2.5rem_1fr] gap-y-1 border-t border-line py-6 last:border-b sm:grid-cols-[2.5rem_9rem_1fr]">
              <span className="tnum text-lg font-semibold text-soft">{index + 1}</span>
              <h3 className="text-lg font-bold">{name}</h3>
              <p className="col-start-2 text-soft sm:col-start-3">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Proof() {
  const [plain, guarded] = [evals.variants[0]!, evals.variants.at(-1)!];
  return (
    <section className="bg-paper">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
        <h2 className="wide max-w-2xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">Same small AI model, very different results</h2>
        <p className="mt-4 max-w-xl text-soft">{evals.scenarios} negotiations it had never seen, against simulated suppliers that bluff, hide fees and try to trick it. Both versions ran {evals.model} on a laptop.</p>
        <div className="mt-10 grid gap-8 lg:grid-cols-2 lg:gap-14">
          <Versus title="Reached the right outcome" plain={plain.rightOutcome.mean} guarded={guarded.rightOutcome.mean} />
          <Versus title="Won of the possible savings" plain={plain.savings.mean} guarded={guarded.savings.mean} />
        </div>
        <a href="#/results" className="mt-10 inline-flex items-center gap-1.5 font-semibold text-buyer underline-offset-4 hover:underline">How this was tested, and what didn’t help<ArrowRight size={17} aria-hidden /></a>
      </div>
    </section>
  );
}

function Versus({ title, plain, guarded }: { title: string; plain: number; guarded: number }) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      {([['A single prompt', plain, 'bg-[#9fb0bd]'], ['QuoteGuard', guarded, 'bg-buyer']] as const).map(([label, value, color]) => (
        <div key={label} className="mt-3 grid grid-cols-[7.5rem_1fr_3.5rem] items-center gap-3">
          <span className="text-sm text-soft">{label}</span>
          <span className="h-7"><span className={`block h-full rounded-r ${color}`} style={{ width: percent(value) }} /></span>
          <span className="tnum text-right text-xl font-bold">{percent(value)}</span>
        </div>
      ))}
    </div>
  );
}

/** Shown when the browser can't draw 3D. */
function FlatStory({ story }: { story: Story }) {
  return (
    <div className="absolute inset-x-5 top-24 grid gap-3 lg:inset-x-auto lg:top-1/3 lg:right-[8%] lg:w-[34rem]">
      {story.tracks.map((item) => (
        <div key={item.name} className="flex items-baseline justify-between rounded-xl bg-white p-4"><b>{item.name}</b><span className="tnum">{item.costs[0]!.toFixed(2)} → <b>{item.costs.at(-1)!.toFixed(2)}</b></span></div>
      ))}
    </div>
  );
}

class SceneGuard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
