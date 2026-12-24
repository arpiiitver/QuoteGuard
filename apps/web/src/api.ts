import type { Decision, Evidence, Mode, Offer, Policy, QuoteField, QuoteTerms, Step, Turn, Violation } from '@quoteguard/core';

export interface NegotiationView {
  id: string;
  status: 'thinking' | 'awaiting_approval' | 'escalated' | 'deal' | 'walked_away' | 'failed';
  offer: Offer;
  turns: Turn[];
  draft: Decision | null;
  steps: Step[];
}

export interface QuoteView {
  id: string;
  fileName: string;
  documentText: string;
  status: 'reading' | 'ready' | 'failed';
  terms: QuoteTerms | null;
  evidence: Partial<Record<QuoteField, Evidence>> | null;
  problems: string[];
  landedUnitCost: number | null;
  violations: Violation[];
  negotiation: NegotiationView | null;
}

export interface AuditEvent {
  id: number;
  actor: 'agent' | 'person' | 'supplier' | 'system';
  action: string;
  subject: string;
  detail: string;
  createdAt: string;
}

export interface RfqView {
  id: string;
  mode: Mode;
  policy: Policy;
  quotes: QuoteView[];
  audit: AuditEvent[];
}

export interface ModeInfo {
  free: { negotiate: string | null; extract: string | null };
  paid: { negotiate: string | null; extract: string | null; configured: boolean; unlocked: boolean; spentUsd?: number; budgetUsd?: number };
}

export interface Recording {
  model: string;
  recordedAt: string;
  frames: RfqView[];
}

export async function loadRecording(): Promise<Recording> {
  const response = await fetch('recording.json');
  if (!response.ok) throw new Error('The recorded demo could not be loaded.');
  return (await response.json()) as Recording;
}

const TOKEN = 'quoteguard-admin';

export async function request<T>(method: string, path: string, body?: object): Promise<T> {
  const isForm = body instanceof FormData;
  const response = await fetch(`api${path}`, {
    method,
    headers: {
      ...(body && !isForm && { 'content-type': 'application/json' }),
      ...(sessionStorage.getItem(TOKEN) && { 'x-admin-token': sessionStorage.getItem(TOKEN)! }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = 'Something went wrong. Please try again.';
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? message;
    } catch {
      // Not JSON, so keep the general message.
    }
    throw new Error(response.status === 429 && !message.includes('daily') ? 'Too many requests. Wait a minute and try again.' : message);
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function unlock(passcode: string): Promise<void> {
  const { token } = await request<{ token: string }>('POST', '/unlock', { passcode });
  sessionStorage.setItem(TOKEN, token);
}
