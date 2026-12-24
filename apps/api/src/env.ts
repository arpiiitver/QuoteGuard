import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const text = z.string().trim().default('');
const envSchema = z.object({
  GEMINI_API_KEY: text,
  ANTHROPIC_API_KEY: text,
  /** Empty turns the local model off, for hosts without Ollama. */
  OLLAMA_BASE_URL: z.string().trim().default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().min(1).default('qwen3:4b'),
  DATABASE_URL: z.string().min(1),
  /** Unlocks paid mode. Paid mode stays off while this or ANTHROPIC_API_KEY is empty. */
  ADMIN_PASSCODE: text,
  PAID_BUDGET_USD: z.coerce.number().nonnegative().default(2),
  LIVE_REQUESTS_PER_DAY: z.coerce.number().int().positive().default(100),
  /** Replaces every model with a fixed script. For tests only. */
  LLM_SCRIPTED: z.stringbool().default(false),
  API_HOST: z.string().default('127.0.0.1'),
  /** Hosts such as Render set PORT. */
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().default(3000),
});

export type Env = z.infer<typeof envSchema>;
export const ENV = Symbol('ENV');

export function loadEnv(): Env {
  const file = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(file)) process.loadEnvFile(file);
  return envSchema.parse(process.env);
}
