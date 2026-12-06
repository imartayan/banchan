import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Breakdown, EntryDetail } from 'josa-engine';
import { buildEpisodeIndex, buildSheet, excerpt, formatGloss, stars } from './sheet.ts';

function mkDetail(id: number, term: string, glosses: string[], origin = '', level = 2): EntryDetail {
  return {
    id,
    term,
    homonym: 0,
    pos: '명사',
    unit: '단어',
    level,
    origin,
    pron: '',
    forms: '',
    senses: glosses.map((enGloss) => ({
      enGloss,
      enDefn: '',
      frGloss: '',
      frDefn: '',
      koDefn: '',
      patterns: [],
      examples: [],
    })),
    conjugations: [],
  };
}

describe('sheet logic', () => {
  it('formats up to 2 synonyms of first 2 senses and skips no-equivalent and romanizations', () => {
    const d = mkDetail(1, '문장', ['(no equivalent expression)', 'good writer; writer; author', 'sentence; writer; writing']);
    assert.equal(formatGloss(d, 'fallback'), 'good writer, writer / sentence, writing');

    const romanized = mkDetail(2, '이렇게', ['ireoke'], '', 2);
    romanized.senses[0].enDefn = 'In this way; like this.';
    assert.equal(formatGloss(romanized, 'ireoke'), 'In this way; like this.');

    const loanword = mkDetail(3, '아이돌', ['idol'], 'idol', 2);
    assert.equal(formatGloss(loanword, 'idol'), 'idol');
  });

  it('picks most frequent unknown words, orders by first appearance, finds good lines and patterns', () => {
    const sentences = [
      { time: '00:00:01', text: '계약은 이미 끝났어요.' },
      { time: '00:00:05', text: '너무 걱정돼서 잠을 못 잤어요.' },
      { time: '00:00:09', text: '그 계약 진짜 야르하네.' },
    ];
    const breakdowns: Breakdown[] = [
      {
        words: [
          {
            surface: '계약은',
            wordPosition: 0,
            pieces: [
              { form: '계약', tag: 'NNG', start: 0, length: 2, role: 'noun', entryId: 10, term: '계약', posLabel: 'Noun', level: 2, levelStars: '★★', meaning: 'contract', isGrammar: false },
              { form: '은', tag: 'JX', start: 2, length: 1, role: 'particle', entryId: 99, term: '은', posLabel: 'Particle', level: 3, levelStars: '★★★', meaning: 'topic', isGrammar: true },
            ],
          },
          {
            surface: '끝났어요',
            wordPosition: 2,
            pieces: [
              { form: '끝나', tag: 'VV', start: 7, length: 2, role: 'verb', entryId: 11, term: '끝나다', posLabel: 'Verb', level: 3, levelStars: '★★★', meaning: 'end', isGrammar: false },
            ],
          },
        ],
        patterns: [],
      },
      {
        words: [
          {
            surface: '걱정돼서',
            wordPosition: 1,
            pieces: [
              { form: '걱정되', tag: 'VV', start: 3, length: 3, role: 'verb', entryId: 12, term: '걱정되다', posLabel: 'Verb', level: 3, levelStars: '★★★', meaning: 'worry', isGrammar: false },
            ],
          },
        ],
        patterns: [
          { entryId: 200, term: '-어서 못', meaning: 'so ... cannot', pieceKeys: ['1:0'] },
        ],
      },
      {
        words: [
          {
            surface: '계약',
            wordPosition: 1,
            pieces: [
              { form: '계약', tag: 'NNG', start: 2, length: 2, role: 'noun', entryId: 10, term: '계약', posLabel: 'Noun', level: 2, levelStars: '★★', meaning: 'contract', isGrammar: false },
            ],
          },
          {
            surface: '야르하네',
            wordPosition: 3,
            pieces: [
              { form: '야르', tag: 'NNG', start: 8, length: 2, role: 'noun', entryId: -1, term: '야르', posLabel: 'Noun', level: 0, levelStars: '', meaning: '', isGrammar: false },
            ],
          },
        ],
        patterns: [],
      },
    ];

    const details = new Map<number, EntryDetail>([
      [10, mkDetail(10, '계약', ['contract; agreement'], '契約', 2)],
      [11, mkDetail(11, '끝나다', ['end; finish'], '', 3)],
      [12, mkDetail(12, '걱정되다', ['be worried'], '', 3)],
      [200, mkDetail(200, '-어서 못', ['so ... cannot'], '', 2)],
    ]);

    const idx = buildEpisodeIndex(sentences, breakdowns, details);
    const known = new Set(['끝나다']);
    const sheet = buildSheet(idx, known, { size: 25, order: 'appearance' });

    assert.deepEqual(sheet.picked.map((w) => w.term), ['계약', '걱정되다']);
    assert.equal(sheet.picked[0].hanja, '契約');
    assert.equal(sheet.picked[0].count, 2);
    assert.deepEqual(sheet.noEntry.map((w) => w.term), ['야르']);
    assert.deepEqual(sheet.patterns.map((p) => p.term), ['-어서 못']);
    // Sentence 0 ("계약은 이미 끝났어요.", len 13) has only 계약 unknown (끝나다 is known)
    assert.deepEqual(sheet.goodLines.map((g) => g.term), ['계약', '걱정되다']);
    // 1 known occurrence (끝나다) out of 4 dict occurrences = 25% -> 100% after picking 계약(2) + 걱정되다(1)
    assert.equal(sheet.coverage.knownOccurrences, 1);
    assert.equal(sheet.coverage.allDictOccurrences, 4);
    assert.equal(sheet.coverage.comprehensionBefore, 25);
    assert.equal(sheet.coverage.comprehensionAfter, 100);

    // Frequency order puts 계약 (2x) first; skipLevel=3 hides 걱정되다 (★★★)
    const skipped = buildSheet(idx, known, { order: 'frequency', skipLevel: 3 });
    assert.deepEqual(skipped.picked.map((w) => w.term), ['계약']);
  });

  it('cuts excerpts with ellipses around the highlighted word', () => {
    const res = excerpt('0123456789WORD0123456789', 10, 14, 10);
    assert.equal(res.word, 'WORD');
    assert.ok(res.before.startsWith('...'));
    assert.ok(res.after.endsWith('...'));
    assert.equal(stars(3), '★★★');
    assert.equal(stars(0), '-');
  });
});
