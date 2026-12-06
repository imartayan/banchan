import type { Breakdown, EntryDetail, MatchedPattern, Piece } from 'josa-engine';
import type { SubtitleSentence } from './subtitles.ts';

export const CONTENT_TAGS = new Set(['NNG', 'NNP', 'XR', 'VV', 'VA', 'MAG']);
export const DEFAULT_SHEET_SIZE = 25;
export const GOOD_LINES_LIMIT = 3;
export const GOOD_LINE_MIN = 10;
export const GOOD_LINE_MAX = 40;
export const NO_ENTRY_LIMIT = 5;
export const PATTERNS_LIMIT = 5;
export const QUOTE_WIDTH = 24;

export type SortOrder = 'appearance' | 'frequency';

export interface SheetOptions {
  size?: number;
  order?: SortOrder;
  skipLevel?: number; // 0 = off, 3 = skip ★★★
}

export interface WordStat {
  term: string;
  entryId: number; // -1 if not in KRDict
  level: number;
  hanja: string;
  gloss: string;
  pos: string;
  role: string;
  sentence: number; // first sentence index
  start: number;
  end: number;
  count: number;
}

export interface PatternStat {
  term: string;
  entryId: number;
  level: number;
  gloss: string;
  sentence: number;
  start: number;
  end: number;
  count: number;
}

export interface GoodLine {
  sentence: number;
  start: number;
  end: number;
  term: string;
}

export interface Coverage {
  newWords: number;
  coveredOccurrences: number;
  totalOccurrences: number;
  knownOccurrences: number;
  allDictOccurrences: number;
  comprehensionBefore: number;
  comprehensionAfter: number;
}

export interface EpisodeIndex {
  sentences: SubtitleSentence[];
  words: WordStat[]; // in order of first appearance
  patterns: PatternStat[]; // in order of first appearance
  termsPerSentence: Map<string, { start: number; end: number }>[];
}

export interface SheetResult {
  sentences: SubtitleSentence[];
  picked: WordStat[];
  goodLines: GoodLine[];
  patterns: PatternStat[];
  noEntry: WordStat[];
  reviewQueue: WordStat[];
  coverage: Coverage;
  stats: {
    totalSentences: number;
    totalWords: number;
    distinctWords: number;
    knownInEpisode: number;
    noEntryCount: number;
    byLevel: Record<number, number>;
  };
}

const NO_EQUIVALENT = /^\(.*\)$/;
const TAG_PREFIX = /^\([^)]{1,6}\)\s+/;
const SYNONYM_SEP = /[;,，、。،](?![^()]*\))/;
const INITIALS = 'g kk n d tt r m b pp s ss - j jj ch k t p h'.split(' ');
const VOWELS = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' ');
const FINALS = '- k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split(' ');

function romanize(word: string): string {
  let out = '';
  for (const ch of word) {
    const code = ch.charCodeAt(0);
    if (code < 0xac00 || code > 0xd7a3) continue;
    const s = code - 0xac00;
    out += INITIALS[Math.floor(s / 588)] + VOWELS[Math.floor((s % 588) / 28)] + FINALS[s % 28];
  }
  return out.replace(/-/g, '');
}

function isRomanizedGloss(term: string, gloss: string, origin: string): boolean {
  // Loanwords (아이돌 -> idol, 가스 -> gas) have an origin; native romanizations (이렇게 -> ireoke) don't.
  if (origin || !/^[a-z-]+$/.test(gloss)) return false;
  const a = gloss.replace(/-/g, '');
  const b = romanize(term);
  if (!a || !b) return false;
  // Simple edit-distance similarity >= 0.65
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return 1 - dp[n] / Math.max(m, n) >= 0.65;
}

export function stars(level: number): string {
  return level > 0 ? '★'.repeat(level) : '-';
}

export function formatGloss(detail: EntryDetail | undefined, fallback: string): string {
  if (!detail || detail.senses.length === 0) return fallback;
  const senses: string[] = [];
  const seen = new Set<string>();
  let fallbackDefn = '';

  for (const sense of detail.senses) {
    const rawGloss = (sense.enGloss || '').replace(TAG_PREFIX, '').trim();
    if (!fallbackDefn && sense.enDefn) {
      fallbackDefn = sense.enDefn.trim();
    }
    if (!rawGloss || NO_EQUIVALENT.test(rawGloss) || isRomanizedGloss(detail.term, rawGloss, detail.origin)) continue;
    const parts = rawGloss
      .split(SYNONYM_SEP)
      .map((s) => s.trim())
      .filter((s) => s && !seen.has(s));
    const unique: string[] = [];
    for (const part of parts) {
      if (!seen.has(part)) {
        seen.add(part);
        unique.push(part);
      }
    }
    if (unique.length > 0) {
      senses.push(unique.slice(0, 2).join(', '));
      if (senses.length >= 2) break;
    }
  }

  return senses.join(' / ') || fallbackDefn || fallback;
}

function contentTerm(piece: Piece): string {
  if (piece.entryId >= 0) return piece.term;
  if ((piece.tag === 'VV' || piece.tag === 'VA') && !piece.term.endsWith('다')) {
    return `${piece.term}다`;
  }
  return piece.term;
}

function patternSpan(
  breakdown: Breakdown,
  pattern: MatchedPattern,
): { start: number; end: number } {
  const keys = new Set(pattern.pieceKeys);
  let start = Infinity;
  let end = 0;
  for (const g of breakdown.words) {
    for (let idx = 0; idx < g.pieces.length; idx++) {
      if (!keys.has(`${g.wordPosition}:${idx}`)) continue;
      const p = g.pieces[idx];
      if (p.start < start) start = p.start;
      if (p.start + p.length > end) end = p.start + p.length;
    }
  }
  if (!Number.isFinite(start)) return { start: 0, end: 0 };
  return { start, end };
}

export function buildEpisodeIndex(
  sentences: SubtitleSentence[],
  breakdowns: Breakdown[],
  details: Map<number, EntryDetail>,
): EpisodeIndex {
  const wordsMap = new Map<string, WordStat>();
  const patternsMap = new Map<string, PatternStat>();
  const termsPerSentence: Map<string, { start: number; end: number }>[] = [];

  for (let n = 0; n < sentences.length; n++) {
    const bd = breakdowns[n] ?? { words: [], patterns: [] };
    const sentTerms = new Map<string, { start: number; end: number }>();

    for (const group of bd.words) {
      for (const piece of group.pieces) {
        if (!CONTENT_TAGS.has(piece.tag) || piece.isGrammar) continue;
        const term = contentTerm(piece);
        if (!term) continue;
        const start = piece.start;
        const end = piece.start + piece.length;

        const existing = wordsMap.get(term);
        if (!existing) {
          const detail = piece.entryId >= 0 ? details.get(piece.entryId) : undefined;
          wordsMap.set(term, {
            term,
            entryId: piece.entryId,
            level: piece.level,
            hanja: detail?.origin ?? '',
            gloss: piece.entryId >= 0 ? formatGloss(detail, piece.meaning) : '',
            pos: piece.posLabel,
            role: piece.role,
            sentence: n,
            start,
            end,
            count: 1,
          });
        } else {
          existing.count += 1;
        }
        if (!sentTerms.has(term)) {
          sentTerms.set(term, { start, end });
        }
      }
    }

    for (const pat of bd.patterns) {
      const existing = patternsMap.get(pat.term);
      if (!existing) {
        const span = patternSpan(bd, pat);
        const detail = details.get(pat.entryId);
        patternsMap.set(pat.term, {
          term: pat.term,
          entryId: pat.entryId,
          level: detail?.level ?? 0,
          gloss: pat.meaning,
          sentence: n,
          start: span.start,
          end: span.end,
          count: 1,
        });
      } else {
        existing.count += 1;
      }
    }

    termsPerSentence.push(sentTerms);
  }

  return {
    sentences,
    words: Array.from(wordsMap.values()),
    patterns: Array.from(patternsMap.values()),
    termsPerSentence,
  };
}

export function buildSheet(
  index: EpisodeIndex,
  known: ReadonlySet<string>,
  options: SheetOptions = {},
): SheetResult {
  const size = options.size ?? DEFAULT_SHEET_SIZE;
  const order = options.order ?? 'appearance';
  const skipLevel = options.skipLevel ?? 0;

  const isSkipped = (w: { term: string; level: number; entryId: number }) =>
    known.has(w.term) || (skipLevel > 0 && w.entryId >= 0 && w.level >= skipLevel);

  const byLevel: Record<number, number> = { 3: 0, 2: 0, 1: 0, 0: 0 };
  let totalWords = 0;
  let knownInEpisode = 0;
  let noEntryCount = 0;

  for (const w of index.words) {
    totalWords += w.count;
    if (known.has(w.term)) knownInEpisode += 1;
    if (w.entryId < 0) noEntryCount += 1;
    if (w.entryId >= 0 && !isSkipped(w)) {
      byLevel[w.level] = (byLevel[w.level] ?? 0) + 1;
    }
  }

  // Unknown words sorted by frequency descending (ties keep first-appearance order)
  const unknown = index.words
    .filter((w) => !isSkipped(w))
    .sort((a, b) => b.count - a.count || a.sentence - b.sentence);

  const unknownDict = unknown.filter((w) => w.entryId >= 0);
  const topPicked = unknownDict.slice(0, size);
  const picked =
    order === 'appearance'
      ? [...topPicked].sort((a, b) => a.sentence - b.sentence)
      : topPicked;

  const noEntry = unknown.filter((w) => w.entryId < 0).slice(0, NO_ENTRY_LIMIT);

  const pickedTerms = new Set(picked.map((w) => w.term));
  const usedGood = new Set<string>();
  const goodLines: GoodLine[] = [];

  // Shortest sentences whose only unknown content word is on the sheet
  const sentenceIndices = index.sentences.map((_, i) => i);
  sentenceIndices.sort((a, b) => index.sentences[a].text.length - index.sentences[b].text.length);

  for (const n of sentenceIndices) {
    const text = index.sentences[n].text;
    if (text.length < GOOD_LINE_MIN || text.length > GOOD_LINE_MAX) continue;

    const terms = index.termsPerSentence[n];
    let unknownTerm: string | null = null;
    let unknownCount = 0;
    for (const term of terms.keys()) {
      if (known.has(term)) continue;
      // Also respect skipLevel for good lines
      if (skipLevel > 0) {
        const stat = index.words.find((w) => w.term === term);
        if (stat && stat.entryId >= 0 && stat.level >= skipLevel) continue;
      }
      unknownCount += 1;
      if (unknownCount > 1) break;
      unknownTerm = term;
    }
    if (unknownCount === 1 && unknownTerm && pickedTerms.has(unknownTerm) && !usedGood.has(unknownTerm)) {
      const span = terms.get(unknownTerm)!;
      goodLines.push({ sentence: n, start: span.start, end: span.end, term: unknownTerm });
      usedGood.add(unknownTerm);
      if (goodLines.length >= GOOD_LINES_LIMIT) break;
    }
  }
  goodLines.sort((a, b) => a.sentence - b.sentence);

  const unknownPatterns = index.patterns
    .filter((p) => !isSkipped(p))
    .sort((a, b) => b.count - a.count || a.sentence - b.sentence)
    .slice(0, PATTERNS_LIMIT);
  const patterns =
    order === 'appearance'
      ? [...unknownPatterns].sort((a, b) => a.sentence - b.sentence)
      : unknownPatterns;

  const coveredOccurrences = picked.reduce((sum, w) => sum + w.count, 0);
  const totalOccurrences = unknownDict.reduce((sum, w) => sum + w.count, 0);
  const allDictOccurrences = index.words.reduce(
    (sum, w) => (w.entryId >= 0 ? sum + w.count : sum),
    0,
  );
  const knownOccurrences = Math.max(0, allDictOccurrences - totalOccurrences);
  const comprehensionBefore =
    allDictOccurrences > 0 ? Math.round((knownOccurrences / allDictOccurrences) * 100) : 0;
  const comprehensionAfter =
    allDictOccurrences > 0
      ? Math.round(((knownOccurrences + coveredOccurrences) / allDictOccurrences) * 100)
      : 0;

  // Review queue: all unknown words (not in known set, ignoring skipLevel so user can review anything)
  const reviewQueue = index.words
    .filter((w) => !known.has(w.term))
    .sort((a, b) => b.count - a.count || a.sentence - b.sentence);

  return {
    sentences: index.sentences,
    picked,
    goodLines,
    patterns,
    noEntry,
    reviewQueue,
    coverage: {
      newWords: unknownDict.length,
      coveredOccurrences,
      totalOccurrences,
      knownOccurrences,
      allDictOccurrences,
      comprehensionBefore,
      comprehensionAfter,
    },
    stats: {
      totalSentences: index.sentences.length,
      totalWords,
      distinctWords: index.words.length,
      knownInEpisode,
      noEntryCount,
      byLevel,
    },
  };
}

export function excerpt(
  sentence: string,
  start: number,
  end: number,
  width = QUOTE_WIDTH,
): { before: string; word: string; after: string } {
  const safeStart = Math.max(0, Math.min(sentence.length, start));
  const safeEnd = Math.max(safeStart, Math.min(sentence.length, end));
  const margin = Math.max(0, Math.floor((width - (safeEnd - safeStart)) / 2));
  let before = sentence.slice(Math.max(0, safeStart - margin), safeStart);
  let after = sentence.slice(safeEnd, safeEnd + margin);
  if (safeStart > margin) before = `...${before}`;
  if (sentence.length - safeEnd > margin) after = `${after}...`;
  return { before, word: sentence.slice(safeStart, safeEnd), after };
}
