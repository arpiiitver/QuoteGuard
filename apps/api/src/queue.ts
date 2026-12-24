import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { ENV, type Env } from './env.js';

export type JobName = 'read-quote' | 'agent-turn' | 'clean-up';
interface JobData {
  id?: string;
}

/** Slow model work runs here, so requests return at once and a restart doesn't lose it. */
@Injectable()
export class Queue implements OnApplicationShutdown {
  private readonly logger = new Logger(Queue.name);
  private readonly boss: PgBoss;

  constructor(@Inject(ENV) env: Env) {
    this.boss = new PgBoss(env.DATABASE_URL);
    this.boss.on('error', (error) => this.logger.error(error));
  }

  async start(handlers: Record<JobName, (id: string) => Promise<void>>) {
    await this.boss.start();
    for (const [name, handle] of Object.entries(handlers)) {
      await this.boss.createQueue(name, { retryLimit: 1, expireInSeconds: 900 });
      await this.boss.work<JobData>(name, { pollingIntervalSeconds: 0.5 }, async (jobs) => {
        for (const job of jobs) await handle(job.data?.id ?? '');
      });
    }
    await this.boss.schedule('clean-up', '0 3 * * *');
  }

  async add(name: JobName, id: string) {
    await this.boss.send(name, { id });
  }

  async onApplicationShutdown() {
    await this.boss.stop({ graceful: true, timeout: 5000 });
  }
}
