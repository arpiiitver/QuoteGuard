import type { QuoteFixture } from './quote-fixtures.js';

export const fixturePath = (fixture: Pick<QuoteFixture, 'id' | 'format'>) =>
  new URL(`../data/quotes/${fixture.id}.${fixture.format}`, import.meta.url);
export const resultsPath = (name: string) => new URL(`../results/${name}.json`, import.meta.url);
