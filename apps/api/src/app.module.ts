import { Inject, Logger, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { createProfiles, GeminiProvider, LlmGateway, OllamaProvider, type LlmProvider } from '@quoteguard/core';
import { createDb, DB, type Db } from './db.js';
import type { Env } from './env.js';
import { LlmController } from './llm.controller.js';
import { llmCalls } from './schema.js';

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}

  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [LlmController],
      providers: [
        { provide: DB, useFactory: () => createDb(env.DATABASE_URL) },
        { provide: LlmGateway, inject: [DB], useFactory: (db: Db) => createGateway(env, db) },
      ],
    };
  }

  async onApplicationShutdown() {
    await this.db.$client.end();
  }
}

function createGateway(env: Env, db: Db): LlmGateway {
  const logger = new Logger('LlmGateway');
  const providers: LlmProvider[] = [new OllamaProvider(env.OLLAMA_BASE_URL)];
  if (env.GEMINI_API_KEY) providers.push(new GeminiProvider(env.GEMINI_API_KEY));
  else logger.warn('GEMINI_API_KEY is empty, so only the local Ollama model will be used');

  return new LlmGateway({
    providers,
    profiles: createProfiles({ ollamaModel: env.OLLAMA_MODEL }),
    record: async (record) => {
      await db.insert(llmCalls).values(record);
    },
    onRecordError: (error) => logger.error(`Could not save LLM call: ${String(error)}`),
  });
}
