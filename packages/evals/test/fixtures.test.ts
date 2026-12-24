import { readFile } from 'node:fs/promises';
import { readDocument } from '@quoteguard/core';
import { describe, expect, it } from 'vitest';
import { fixturePath } from '../src/files.js';
import { QUOTE_FIXTURES } from '../src/quote-fixtures.js';
import { f1, scoreQuote } from '../src/score-extraction.js';

describe('quote fixtures', () => {
  it.each(QUOTE_FIXTURES)('$id is readable and names its supplier', async (fixture) => {
    const text = await readDocument(await readFile(fixturePath(fixture)));
    expect(text).toMatch(new RegExp(fixture.gold.supplier.replace(/[.&]/g, '.'), 'i'));
  });
});

describe('scoreQuote', () => {
  const gold = QUOTE_FIXTURES[0]!.gold;
  it('counts a wrong value as both a false positive and a false negative', () => {
    expect(scoreQuote({ ...gold, leadTimeDays: 3 }, gold).leadTimeDays).toEqual({ tp: 0, fp: 1, fn: 1 });
    expect(scoreQuote({ ...gold, leadTimeDays: null }, gold).leadTimeDays).toEqual({ tp: 0, fp: 0, fn: 1 });
    expect(scoreQuote({ ...gold, otherFees: 0 }, gold).otherFees).toEqual({ tp: 0, fp: 0, fn: 0 });
    expect(f1({ tp: 1, fp: 1, fn: 1 })).toBeCloseTo(0.5);
  });
});
