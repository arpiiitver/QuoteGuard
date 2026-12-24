import type { Job, Mode, Target } from './types.js';

export type Profile = Record<Job, readonly Target[]>;
export type Profiles = Record<Mode, Profile>;

/**
 * Targets are tried in order. Gemini's free quota is counted per model, so jobs
 * are spread across two models. Paid mode falls back to the free models if Claude is down.
 */
export function createProfiles(options: { ollamaModel: string }): Profiles {
  const local: Target = { provider: 'ollama', model: options.ollamaModel };
  const free: Profile = {
    negotiate: [{ provider: 'gemini', model: 'gemini-helium' }, local],
    extract: [{ provider: 'gemini', model: 'gemini-4-hydrogen' }, local],
  };
  return {
    free,
    paid: {
      negotiate: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }, ...free.negotiate],
      extract: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }, ...free.extract],
    },
  };
}
