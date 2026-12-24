import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  createProfiles,
  GeminiProvider,
  LlmGateway,
  OllamaProvider,
  type CallRecord,
  type LlmProvider,
  type ProviderRequest,
  type ProviderResponse,
} from '@quoteguard/core';

const CACHE_DIR = new URL('../../../.cache/llm/', import.meta.url);

/** Replays identical requests, so re-scoring is free and only changed prompts cost quota. */
class CachedProvider implements LlmProvider {
  readonly id;
  constructor(private readonly inner: LlmProvider) {
    this.id = inner.id;
  }

  async generate(request: ProviderRequest): Promise<ProviderResponse> {
    const { signal: _, ...identity } = request;
    const key = createHash('sha256').update(JSON.stringify([this.id, identity])).digest('hex');
    const file = new URL(`${key}.json`, CACHE_DIR);
    if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8')) as ProviderResponse;
    const startedAt = performance.now();
    const response = await this.inner.generate(request);
    const entry = { ...response, latencyMs: Math.round(performance.now() - startedAt) };
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, JSON.stringify(entry));
    return entry;
  }
}

export type EvalProvider = 'ollama' | 'gemini';

/** One provider only and no fallback, so a result always belongs to one model. */
export function createEvalGateway(providerId: EvalProvider) {
  const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const ollamaModel = process.env.OLLAMA_MODEL || 'qwen3:4b';

  let provider: LlmProvider;
  if (providerId === 'gemini') {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not set in .env');
    provider = new GeminiProvider(key);
  } else {
    provider = new OllamaProvider(process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434');
  }

  const records: CallRecord[] = [];
  const gateway = new LlmGateway({
    providers: [new CachedProvider(provider)],
    profiles: createProfiles({ ollamaModel }),
    record: async (record) => void records.push(record),
    timeoutMs: 180_000,
  });
  /** Ollama keeps old prompts in RAM, up to about 8 GB. Unloading the model gives it back. */
  const freeMemory = async () => {
    if (provider.id !== 'ollama') return;
    const body = JSON.stringify({ model: ollamaModel, keep_alive: 0 });
    await fetch(new URL('/api/generate', process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'), { method: 'POST', body });
  };
  return { gateway, records, freeMemory, model: gateway.targets('free', 'negotiate')[0]!.model };
}

export async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await run(items[index]!, index);
      }
    }),
  );
  return results;
}

export function argument(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) ?? fallback;
}
