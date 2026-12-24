import { Inject, Logger, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AnthropicProvider, createProfiles, GeminiProvider, LlmGateway, OllamaProvider, type LlmProvider } from '@quoteguard/core';
import { createDb, KnowledgeStore, llmCalls, LocalModels, type Db } from '@quoteguard/db';
import { PaidAccess } from './access.js';
import { ApiController } from './api.controller.js';
import { ENV, type Env } from './env.js';
import { RfqEvents } from './events.js';
import { Queue } from './queue.js';
import { RfqService } from './rfq.service.js';
import { ScriptedProvider } from './scripted-provider.js';
import { DB } from './tokens.js';

// Dependencies use explicit @Inject so the build doesn't depend on decorator metadata.
@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}

  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [ThrottlerModule.forRoot([{ limit: 240, ttl: 60_000 }])],
      controllers: [ApiController],
      providers: [
        { provide: ENV, useValue: env },
        { provide: DB, useFactory: () => createDb(env.DATABASE_URL) },
        { provide: KnowledgeStore, inject: [DB], useFactory: (db: Db) => new KnowledgeStore(db, new LocalModels()) },
        { provide: LlmGateway, inject: [DB, PaidAccess], useFactory: (db: Db, paid: PaidAccess) => createGateway(env, db, paid) },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        PaidAccess, Queue, RfqEvents, RfqService,
      ],
    };
  }

  async onApplicationShutdown() {
    await this.db.$client.end();
  }
}

function createGateway(env: Env, db: Db, paid: PaidAccess): LlmGateway {
  const logger = new Logger('LlmGateway');
  const providers: LlmProvider[] = [];
  if (env.LLM_SCRIPTED) {
    providers.push(new ScriptedProvider());
  } else {
    if (env.OLLAMA_BASE_URL) providers.push(new OllamaProvider(env.OLLAMA_BASE_URL));
    if (env.GEMINI_API_KEY) providers.push(new GeminiProvider(env.GEMINI_API_KEY));
    if (env.ANTHROPIC_API_KEY) providers.push(new AnthropicProvider(env.ANTHROPIC_API_KEY));
  }
  logger.log(`Providers: ${providers.map((provider) => provider.id).join(', ') || 'none'}`);

  return new LlmGateway({
    providers,
    profiles: createProfiles({ ollamaModel: env.OLLAMA_MODEL }),
    paidBudgetLeft: () => paid.budgetLeft(),
    record: async (record) => {
      await db.insert(llmCalls).values(record);
    },
    onRecordError: (error) => logger.error(`Could not save LLM call: ${String(error)}`),
  });
}
