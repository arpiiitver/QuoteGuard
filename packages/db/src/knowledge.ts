import type { KnowledgeHit, KnowledgeSource } from '@quoteguard/core';
import { eq, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import type { LocalModels } from './models.js';
import { knowledge } from './schema.js';

export type SearchMethod = 'keyword' | 'vector' | 'hybrid' | 'hybrid+rerank';

const CANDIDATES = 20;
/** Standard reciprocal rank fusion constant. */
const RRF_K = 60;

export class KnowledgeStore {
  constructor(
    private readonly db: Db,
    private readonly models: LocalModels,
  ) {}

  /** Replaces everything in a corpus. */
  async replace(corpus: string, documents: KnowledgeHit[]): Promise<void> {
    const rows: (typeof knowledge.$inferInsert)[] = [];
    for (let i = 0; i < documents.length; i += 16) {
      const batch = documents.slice(i, i + 16);
      const embeddings = await this.models.embedDocuments(batch.map((doc) => `${doc.title}. ${doc.text}`));
      rows.push(...batch.map((doc, index) => ({ ...doc, corpus, embedding: embeddings[index]! })));
    }
    await this.db.transaction(async (tx) => {
      await tx.delete(knowledge).where(eq(knowledge.corpus, corpus));
      if (rows.length) await tx.insert(knowledge).values(rows);
    });
  }

  async count(corpus: string): Promise<number> {
    return this.db.$count(knowledge, eq(knowledge.corpus, corpus));
  }

  async search(corpus: string, query: string, method: SearchMethod, limit = 3): Promise<KnowledgeHit[]> {
    const rankings: KnowledgeHit[][] = [];
    if (method !== 'vector') rankings.push(await this.keyword(corpus, query));
    if (method !== 'keyword') rankings.push(await this.vector(corpus, query));

    const scores = new Map<string, { hit: KnowledgeHit; score: number }>();
    for (const ranking of rankings) {
      ranking.forEach((hit, rank) => {
        const entry = scores.get(hit.id) ?? { hit, score: 0 };
        entry.score += 1 / (RRF_K + rank + 1);
        scores.set(hit.id, entry);
      });
    }
    let hits = [...scores.values()].sort((a, b) => b.score - a.score).map(({ hit }) => hit);
    if (method === 'hybrid+rerank' && hits.length > 1) {
      hits = hits.slice(0, CANDIDATES);
      const relevance = await this.models.rerank(query, hits.map((hit) => `${hit.title}. ${hit.text}`));
      hits = hits.map((hit, i) => ({ hit, score: relevance[i]! })).sort((a, b) => b.score - a.score).map(({ hit }) => hit);
    }
    return hits.slice(0, limit);
  }

  source(corpus: string, method: SearchMethod): KnowledgeSource {
    return { search: (query) => this.search(corpus, query, method) };
  }

  private keyword(corpus: string, query: string): Promise<KnowledgeHit[]> {
    // Match any word, not all of them: agent queries are long, and ranking sorts out the rest.
    const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!words.length) return Promise.resolve([]);
    const tsquery = sql`to_tsquery('english', ${words.join(' | ')})`;
    return this.db
      .select({ id: knowledge.id, title: knowledge.title, text: knowledge.text })
      .from(knowledge)
      .where(sql`${knowledge.corpus} = ${corpus} and ${knowledge.search} @@ ${tsquery}`)
      .orderBy(sql`ts_rank_cd(${knowledge.search}, ${tsquery}) desc`, knowledge.id)
      .limit(CANDIDATES);
  }

  private async vector(corpus: string, query: string): Promise<KnowledgeHit[]> {
    const embedding = JSON.stringify(await this.models.embedQuery(query));
    return this.db
      .select({ id: knowledge.id, title: knowledge.title, text: knowledge.text })
      .from(knowledge)
      .where(eq(knowledge.corpus, corpus))
      .orderBy(sql`${knowledge.embedding} <=> ${embedding}::vector`, knowledge.id)
      .limit(CANDIDATES);
  }
}
