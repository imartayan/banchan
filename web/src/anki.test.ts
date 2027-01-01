import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Breakdown, EntryDetail } from 'josa-engine';
import {
  SENTENCE_MODEL,
  WORD_MODEL,
  buildAnkiNote,
  pickSentenceForTerm,
  renderBreakdownHtml,
  renderConjugationHtml,
  renderUnderlinedHtml,
} from './anki.ts';

const sampleDetail: EntryDetail = {
  id: 42,
  term: '계약',
  homonym: 0,
  pos: '명사',
  unit: '어휘',
  level: 2,
  origin: '契約',
  pron: '계약',
  forms: '',
  senses: [
    { enGloss: 'contract; agreement', enDefn: 'An agreement.', frGloss: '', frDefn: '', koDefn: '', patterns: [], examples: [] },
  ],
  conjugations: [['Polite', '해요']],
};

const sampleBreakdown: Breakdown = {
  words: [
    {
      surface: '계약은',
      wordPosition: 0,
      pieces: [
        { form: '계약', tag: 'NNG', start: 0, length: 2, role: 'noun', entryId: 42, term: '계약', posLabel: 'Noun', level: 2, levelStars: '★★', meaning: 'contract', isGrammar: false },
        { form: '은', tag: 'JX', start: 2, length: 1, role: 'particle', entryId: 1, term: '은', posLabel: 'Particle', level: 3, levelStars: '★★★', meaning: 'topic', isGrammar: true },
      ],
    },
  ],
  patterns: [{ entryId: 9, term: '-은/는', meaning: 'topic marker', pieceKeys: ['0:1'] }],
};

describe('anki card builders', () => {
  it('renders Josa color-coded underlines with target highlight and breakdown/conjugation tables', () => {
    const hl = renderUnderlinedHtml('계약은 끝났어요.', sampleBreakdown, '계약');
    assert.ok(hl.includes('hl-noun is-target'));
    assert.ok(hl.includes('hl-particle'));
    assert.ok(hl.includes('끝났어요.'));

    const bd = renderBreakdownHtml(sampleBreakdown);
    assert.ok(bd.includes('bd-term hl-noun'));
    assert.ok(bd.includes('-은/는'));

    const conj = renderConjugationHtml(sampleDetail);
    assert.ok(conj.includes('Polite') && conj.includes('해요'));
  });

  it('builds both Banchan Word and Banchan Sentence note payloads', () => {
    const common = {
      detail: sampleDetail,
      sentence: '계약은 끝났어요.',
      breakdown: sampleBreakdown,
      translation: 'The contract is already over.',
      sourceLabel: 'Episode 1 · 00:02',
      sourceUrl: 'https://youtu.be/Iks8Ud_J63s?t=2',
      josaUrl: 'https://imartayan.github.io/josa/?q=test',
      videoId: 'Iks8Ud_J63s',
    };

    const wordNote = buildAnkiNote('word', 'Korean', common);
    assert.equal(wordNote.modelName, WORD_MODEL);
    assert.equal(wordNote.fields.Korean, '계약');
    assert.equal(wordNote.fields.POS, 'Noun');
    assert.equal(wordNote.fields.Hanja, '契約');
    assert.equal(wordNote.fields.Level, '★★');
    assert.equal(wordNote.fields.Meaning, 'contract; agreement');
    assert.ok(wordNote.fields.ExampleHighlighted.includes('is-target'));
    assert.deepEqual(wordNote.tags, ['banchan', 'banchan::word', 'video::Iks8Ud_J63s']);

    const sentNote = buildAnkiNote('sentence', 'Korean', common);
    assert.equal(sentNote.modelName, SENTENCE_MODEL);
    assert.equal(sentNote.fields.Sentence, '계약은 끝났어요.');
    assert.equal(sentNote.fields.TargetWord, '계약');
    assert.ok(sentNote.fields.SentenceHighlighted.includes('is-target'));
    assert.deepEqual(sentNote.tags, ['banchan', 'banchan::sentence', 'video::Iks8Ud_J63s']);
  });

  it('extracts only the single sentence containing the target term for Word cards', () => {
    const multi = '안녕하세요. 계약은 이미 끝났어요. 내일 다시 얘기해요.';
    assert.equal(pickSentenceForTerm(multi, '계약'), '계약은 이미 끝났어요.');

    // Morphological match via breakdown handles irregular conjugations (돕다 -> 도왔어요)
    const irr = '어제 바빴어요. 친구가 많이 도왔어요.';
    const bd: Breakdown = {
      words: [
        {
          surface: '도왔어요',
          wordPosition: 4,
          pieces: [
            {
              form: '돕',
              tag: 'VV',
              start: irr.indexOf('도왔어요'),
              length: 2,
              role: 'verb',
              entryId: 10,
              term: '돕다',
              posLabel: 'Verb',
              level: 3,
              levelStars: '★★★',
              meaning: 'help',
              isGrammar: false,
            },
          ],
        },
      ],
      patterns: [],
    };
    assert.equal(pickSentenceForTerm(irr, '돕다', bd), '친구가 많이 도왔어요.');
  });
});
