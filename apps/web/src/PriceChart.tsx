import type { Offer, Policy, Turn } from '@quoteguard/core';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const BUYER = '#257de0';
const SUPPLIER = '#f47230';

/** Shows both sides closing in, and the highest unit price that fits the budget after freight and fees. */
export function PriceChart({ turns, offer, policy, supplier }: { turns: Turn[]; offer: Offer; policy: Policy; supplier: string }) {
  const rows: { round: number; You?: number; Supplier?: number }[] = [];
  for (const turn of turns) {
    if (!turn.offer) continue;
    if (turn.from === 'supplier') rows.push({ round: rows.length, Supplier: turn.offer.unitPrice, You: pending(turns, turn) });
  }
  const limit = policy.maxLandedUnitCost - (offer.freightCost + offer.otherFees) / policy.quantity;
  const prices = [limit, ...rows.flatMap((row) => [row.You ?? limit, row.Supplier ?? limit])];
  const pad = (Math.max(...prices) - Math.min(...prices)) * 0.15 || 0.1;
  const [low, high] = [Math.min(...prices) - pad, Math.max(...prices) + pad];
  const ticks = [0, 1, 2, 3, 4].map((step) => low + ((high - low) * step) / 4);
  const tick = { fill: '#56617a', fontSize: 12 };
  return (
    <>
      <div className="mt-1 mb-2 flex flex-wrap gap-x-4 text-xs text-soft">
        <Key color={SUPPLIER} label={supplier} /><Key color={BUYER} label="Your ask" /><span>- - Highest price that fits the budget</span>
      </div>
      <div className="h-56" role="img" aria-label={rows.map((row) => `Round ${row.round}: ${supplier} ${row.Supplier}${row.You ? `, you asked ${row.You}` : ''}`).join('. ')}>
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 26, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="#e4e8f1" />
            <XAxis dataKey="round" tick={tick} tickLine={false} axisLine={{ stroke: '#c3cad9' }} tickFormatter={(round: number) => (round === 0 ? 'Opening' : `Round ${round}`)} />
            <YAxis tick={tick} tickLine={false} axisLine={false} domain={[low, high]} ticks={ticks} tickFormatter={(value: number) => value.toFixed(2)} />
            <Tooltip labelFormatter={(round) => (round === 0 ? 'Opening' : `Round ${round}`)} formatter={(value) => Number(value).toFixed(2)} contentStyle={{ borderRadius: 8, borderColor: '#d8deea', fontSize: 13 }} />
            <ReferenceLine y={limit} stroke="#14213d" strokeDasharray="5 4" />
            <Line name={supplier} dataKey="Supplier" stroke={SUPPLIER} strokeWidth={2} dot={{ r: 4, fill: SUPPLIER, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
            <Line name="Your ask" dataKey="You" stroke={BUYER} strokeWidth={2} dot={{ r: 4, fill: BUYER, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** The ask that a supplier turn replied to. */
function pending(turns: Turn[], reply: Turn): number | undefined {
  const before = turns[turns.indexOf(reply) - 1];
  return before?.from === 'buyer' ? before.offer?.unitPrice : undefined;
}

const Key = ({ color, label }: { color: string; label: string }) => (
  <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: color }} aria-hidden />{label}</span>
);
