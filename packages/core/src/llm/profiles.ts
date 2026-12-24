import type { Job, Mode, Target } from './types.js';

export type Profile = Record<Job, readonly Target[]>;
export type Profiles = Partial<Record<Mode, Profile>>;

/**
 * Targets are tried in order. Gemini's free quota is counted per model, so jobs
 * are spread across two models. Paid mode is added in M6.
 */
export function createProfiles(options: { ollamaModel: string }): Profiles {
  const local: Target = { provider: 'ollama', model: options.ollamaModel };
  const helium: Target = { provider: 'gemini', model: 'gemini-helium' };
  const hydrogen: Target = { provider: 'gemini', model: 'gemini-4-hydrogen' };
  return {
    free: {
      negotiate: [helium, local],
      extract: [hydrogen, local],
      simulate: [hydrogen, local],
    },
  };
}
