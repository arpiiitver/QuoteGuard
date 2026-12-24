import { useState } from 'react';

interface SampleResult {
  email: string;
  quote: Record<string, string | number | null>;
  call: { provider: string; model: string; latencyMs: number; inputTokens: number; outputTokens: number; billedUsd: number };
}

/** A smoke-test page for M0. The real interface arrives in M4. */
export function App() {
  const [result, setResult] = useState<SampleResult>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    setError(undefined);
    try {
      const response = await fetch('/api/llm/sample', { method: 'POST' });
      if (!response.ok) throw new Error(`Request failed (${response.status}). Is the API running?`);
      setResult(await response.json());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1>QuoteGuard</h1>
      <p>Free mode. Extracts a structured quote from a sample supplier email.</p>
      <button onClick={run} disabled={loading}>
        {loading ? 'Extracting…' : 'Extract sample quote'}
      </button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <h2>Email</h2>
          <pre>{result.email}</pre>
          <h2>Extracted quote</h2>
          <pre>{JSON.stringify(result.quote, null, 2)}</pre>
          <p>
            {result.call.provider}/{result.call.model}, {result.call.latencyMs} ms, {result.call.inputTokens} tokens in,{' '}
            {result.call.outputTokens} out, ${result.call.billedUsd} billed
          </p>
        </>
      )}
    </main>
  );
}
