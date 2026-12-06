import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatKnownJson,
  mergeKnownLists,
  parseKnownJson,
  sortKnown,
  type KnownWord,
} from './known.ts';

// Minimal localStorage stub for Node unit tests
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, v);
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => store.clear(),
  key: () => null,
  get length() {
    return store.size;
  },
};

describe('known words', () => {
  it('sorts most recent first and round-trips JSON export/import', () => {
    const items: KnownWord[] = [
      { term: '계약', date: '2026-12-01T10:00:00.000Z', starred: false },
      { term: '눈치', date: '2026-12-05T12:00:00.000Z', starred: true },
    ];
    const json = formatKnownJson(items);
    const parsed = parseKnownJson(json);
    assert.deepEqual(
      parsed.map((x) => [x.term, x.starred]),
      [
        ['눈치', true],
        ['계약', false],
      ],
    );
  });

  it('merges imported JSON preserving stars and newest timestamps', () => {
    const base: KnownWord[] = [
      { term: '계약', date: '2026-12-01T10:00:00.000Z', starred: true },
      { term: '눈치', date: '2026-12-02T10:00:00.000Z', starred: false },
    ];
    const incoming: KnownWord[] = [
      { term: '계약', date: '2026-12-04T10:00:00.000Z', starred: false },
      { term: '유행어', date: '2026-12-06T01:00:00.000Z', starred: true },
    ];
    const { all, added } = mergeKnownLists(base, incoming);
    assert.equal(added, 1);
    assert.deepEqual(
      sortKnown(all).map((x) => ({ term: x.term, date: x.date, starred: x.starred })),
      [
        { term: '유행어', date: '2026-12-06T01:00:00.000Z', starred: true },
        { term: '계약', date: '2026-12-04T10:00:00.000Z', starred: true },
        { term: '눈치', date: '2026-12-02T10:00:00.000Z', starred: false },
      ],
    );
  });

  it('parses legacy string[] JSON arrays gracefully', () => {
    const parsed = parseKnownJson('["걱정되다", "계약"]');
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].term, '걱정되다');
    assert.equal(parsed[0].starred, false);
  });
});
