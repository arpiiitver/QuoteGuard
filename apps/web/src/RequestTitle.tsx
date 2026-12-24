import type { ReactNode } from 'react';
import type { RfqView } from './api';

export function RequestTitle({ rfq, note, children }: { rfq?: RfqView; note: string; children: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="wide text-2xl font-bold tracking-tight sm:text-3xl">{rfq ? `Buying ${rfq.policy.quantity.toLocaleString('en-US')} × ${rfq.policy.item}` : 'Your request'}</h1>
        <p className="mt-1 text-soft">{note}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
