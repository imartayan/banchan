import type { Breakdown, EntryDetail } from 'josa-engine';
import { splitSentences } from './subtitles.ts';

export type AnkiCardType = 'word' | 'sentence';

export interface AnkiSettings {
  deck: string;
  cardType: AnkiCardType;
}

export interface AnkiCardInput {
  detail?: EntryDetail | null;
  meaning?: string;
  sentence: string;
  breakdown?: Breakdown | null;
  translation?: string;
  sourceLabel?: string;
  sourceUrl?: string;
  josaUrl: string;
  videoId?: string;
}

export const ANKI_SETTINGS_KEY = 'banchan-anki-v1';
export const WORD_MODEL = 'Banchan Korean Word';
export const SENTENCE_MODEL = 'Banchan Korean Sentence';
const DEFAULT_DECK = 'Banchan';

const POS_LABELS: Record<string, string> = {
  명사: 'Noun',
  '의존 명사': 'Bound noun',
  대명사: 'Pronoun',
  수사: 'Numeral',
  동사: 'Verb',
  '보조 동사': 'Aux. verb',
  형용사: 'Adjective',
  '보조 형용사': 'Aux. adjective',
  관형사: 'Determiner',
  부사: 'Adverb',
  감탄사: 'Interjection',
  조사: 'Particle',
  어미: 'Ending',
  접사: 'Affix',
};

const ROLE_COLORS: Record<string, string> = {
  noun: '#60a5fa',
  verb: '#f87171',
  adjective: '#a78bfa',
  modifier: '#fb923c',
  particle: '#4ade80',
  ending: '#facc15',
  affix: '#22d3ee',
};

const NO_EQUIVALENT = /^\(?\s*no equivalent expression\s*\)?$/i;

const TTS_WORD = '{{tts ko_KR voices=Apple_Yuna_(Premium),Apple_Yuna_(Enhanced),Apple_Yuna:Korean}}';
const TTS_SENTENCE = '{{tts ko_KR voices=Apple_Yuna_(Premium),Apple_Yuna_(Enhanced),Apple_Yuna:Sentence}}';

// Shared card CSS matching the LingoDeer / Evita Josa Anki decks (light + nightMode)
export const ANKI_CARD_CSS = `.card {
  font-family: "Apple SD Gothic Neo", "Noto Sans KR", -apple-system, BlinkMacSystemFont, sans-serif;
  text-align: center;
  color: #1f2328;
  background-color: #ffffff;
  padding: 20px;
  line-height: 1.5;
}
.nightMode .card {
  color: #e6edf3;
  background-color: #161b22;
}
.meta {
  font-size: 0.85rem;
  color: #656d76;
  margin-bottom: 14px;
  letter-spacing: 0.02em;
}
.nightMode .meta { color: #8b949e; }
.pos-pill {
  display: inline-block;
  margin: 0 3px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  border: 1px solid #d0d7de;
  color: #57606a;
}
.nightMode .pos-pill { border-color: #30363d; color: #8b949e; }
.pos-pill[data-pos="Noun"], .pos-pill[data-pos="Bound noun"], .pos-pill[data-pos="Pronoun"], .pos-pill[data-pos="Numeral"] {
  background: #bfdbfe; color: #1e3a8a; border-color: #60a5fa;
}
.pos-pill[data-pos="Verb"], .pos-pill[data-pos="Aux. verb"] {
  background: #fecaca; color: #991b1b; border-color: #f87171;
}
.pos-pill[data-pos="Adjective"], .pos-pill[data-pos="Aux. adjective"] {
  background: #ddd6fe; color: #5b21b6; border-color: #a78bfa;
}
.pos-pill[data-pos="Adverb"], .pos-pill[data-pos="Determiner"], .pos-pill[data-pos="Interjection"] {
  background: #fed7aa; color: #9a3412; border-color: #fb923c;
}
.pos-pill[data-pos="Particle"] { background: #bbf7d0; color: #14532d; border-color: #4ade80; }
.pos-pill[data-pos="Ending"] { background: #fde68a; color: #78350f; border-color: #facc15; }
.pos-pill[data-pos="Affix"] { background: #a5f3fc; color: #155e75; border-color: #22d3ee; }
.nightMode .pos-pill[data-pos="Noun"], .nightMode .pos-pill[data-pos="Bound noun"], .nightMode .pos-pill[data-pos="Pronoun"], .nightMode .pos-pill[data-pos="Numeral"] {
  background: rgba(96, 165, 250, 0.18); color: #93c5fd; border-color: rgba(96, 165, 250, 0.45);
}
.nightMode .pos-pill[data-pos="Verb"], .nightMode .pos-pill[data-pos="Aux. verb"] {
  background: rgba(248, 113, 113, 0.18); color: #fca5a5; border-color: rgba(248, 113, 113, 0.45);
}
.nightMode .pos-pill[data-pos="Adjective"], .nightMode .pos-pill[data-pos="Aux. adjective"] {
  background: rgba(167, 139, 250, 0.18); color: #c4b5fd; border-color: rgba(167, 139, 250, 0.45);
}
.nightMode .pos-pill[data-pos="Adverb"], .nightMode .pos-pill[data-pos="Determiner"], .nightMode .pos-pill[data-pos="Interjection"] {
  background: rgba(251, 146, 60, 0.18); color: #fdba74; border-color: rgba(251, 146, 60, 0.45);
}
.nightMode .pos-pill[data-pos="Particle"] { background: rgba(74, 222, 128, 0.18); color: #86efac; border-color: rgba(74, 222, 128, 0.45); }
.nightMode .pos-pill[data-pos="Ending"] { background: rgba(250, 204, 21, 0.18); color: #fde047; border-color: rgba(250, 204, 21, 0.45); }
.nightMode .pos-pill[data-pos="Affix"] { background: rgba(34, 211, 238, 0.18); color: #67e8f9; border-color: rgba(34, 211, 238, 0.45); }
.korean { font-size: 2rem; font-weight: 600; margin: 10px 0; }
.korean.sentence { font-size: 1.55rem; }
.hanja { font-size: 0.95rem; color: #656d76; margin-top: -4px; }
.nightMode .hanja { color: #8b949e; }
.tts-wrap { margin-top: 6px; }
.translation { font-size: 1.3rem; margin: 10px 0; }
.example-box {
  margin: 14px auto 0;
  max-width: 520px;
  padding: 12px 14px;
  border-radius: 10px;
  background: #f6f8fa;
  border: 1px solid #d0d7de;
}
.nightMode .example-box { background: #0d1117; border-color: #30363d; }
.example-tr { font-size: 0.92rem; color: #57606a; margin-top: 8px; }
.nightMode .example-tr { color: #8b949e; }
.hl-sentence {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  row-gap: 10px;
  column-gap: 10px;
  line-height: 1.28;
  font-size: 1.25rem;
  font-weight: 600;
}
.korean.sentence.hl-sentence { font-size: 1.55rem; }
.hl-word { display: inline-flex; align-items: baseline; white-space: nowrap; }
.hl-punct { color: #656d76; padding-left: 1px; }
.nightMode .hl-punct { color: #8b949e; }
.hl-span { position: relative; display: inline-block; padding: 0 0.5px 7px; }
.hl-span.is-target { background: rgba(254, 240, 138, 0.75); border-radius: 4px 4px 0 0; }
.nightMode .hl-span.is-target { background: rgba(250, 204, 21, 0.25); }
.hl-span::after {
  content: "";
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 5px;
  background: var(--hl-bg);
}
.hl-word > .hl-span:first-of-type::after { border-top-left-radius: 3px; border-bottom-left-radius: 3px; }
.hl-word > .hl-span:last-of-type::after { border-top-right-radius: 3px; border-bottom-right-radius: 3px; }
.hl-noun { --hl-bg: #60a5fa; }
.hl-verb { --hl-bg: #f87171; }
.hl-adjective { --hl-bg: #a78bfa; }
.hl-modifier { --hl-bg: #fb923c; }
.hl-particle { --hl-bg: #4ade80; }
.hl-ending { --hl-bg: #facc15; }
.hl-affix { --hl-bg: #22d3ee; }
.spoiler { margin-top: 12px; font-size: 0.95rem; color: #656d76; }
.nightMode .spoiler { color: #8b949e; }
.spoiler a.hint {
  color: #0969da;
  text-decoration: none;
  border: 1px solid currentColor;
  border-radius: 6px;
  padding: 3px 10px;
  font-size: 0.85rem;
}
.nightMode .spoiler a.hint { color: #58a6ff; }
table.conj, table.bd {
  margin: 8px auto 0;
  border-collapse: collapse;
  font-size: 0.9rem;
  text-align: left;
}
table.conj td, table.bd td { padding: 3px 10px; border-bottom: 1px solid #eaeef2; }
.nightMode table.conj td, .nightMode table.bd td { border-bottom-color: #21262d; }
table.conj td.conj-label { color: #656d76; font-size: 0.82rem; }
.nightMode table.conj td.conj-label { color: #8b949e; }
table.bd td.bd-term {
  font-weight: 600;
  white-space: nowrap;
  border-left: 3px solid var(--hl-bg, #8b949e);
  padding-left: 8px;
}
table.bd td.bd-gloss { color: #57606a; font-size: 0.85rem; }
.nightMode table.bd td.bd-gloss { color: #8b949e; }
.links-wrap { margin-top: 18px; display: flex; justify-content: center; gap: 14px; flex-wrap: wrap; }
a.josa-link {
  font-size: 0.82rem;
  color: #656d76;
  text-decoration: none;
  border-bottom: 1px dotted currentColor;
}
.nightMode a.josa-link { color: #8b949e; }
hr#answer { border: none; border-top: 1px solid #d0d7de; margin: 18px auto; max-width: 240px; }
.nightMode hr#answer { border-top-color: #30363d; }`;

const WORD_FIELDS = [
  'Korean',
  'Meaning',
  'POS',
  'Hanja',
  'Level',
  'Example',
  'ExampleHighlighted',
  'Translation',
  'Conjugation',
  'Breakdown',
  'Source',
  'SourceURL',
  'JosaURL',
];

const WORD_TEMPLATES = [
  {
    Name: 'Korean -> English',
    Front:
      '<div class="meta">{{#POS}}<span class="pos-pill" data-pos="{{POS}}">{{POS}}</span>{{/POS}}{{#Level}} {{Level}}{{/Level}}</div>\n' +
      '<div class="korean">{{Korean}}</div>\n' +
      `<div class="tts-wrap">${TTS_WORD}</div>`,
    Back:
      '<div class="meta">{{#POS}}<span class="pos-pill" data-pos="{{POS}}">{{POS}}</span>{{/POS}}{{#Level}} {{Level}}{{/Level}}</div>\n' +
      '<div class="korean">{{Korean}}</div>\n' +
      '{{#Hanja}}<div class="hanja">{{Hanja}}</div>{{/Hanja}}\n' +
      `<div class="tts-wrap">${TTS_WORD}</div>\n` +
      '<hr id="answer">\n' +
      '<div class="translation">{{Meaning}}</div>\n' +
      '{{#Example}}<div class="example-box">' +
      '{{#ExampleHighlighted}}<div class="hl-sentence">{{ExampleHighlighted}}</div>{{/ExampleHighlighted}}' +
      '{{^ExampleHighlighted}}<div>{{Example}}</div>{{/ExampleHighlighted}}' +
      '{{#Translation}}<div class="example-tr">{{Translation}}</div>{{/Translation}}' +
      '</div>{{/Example}}\n' +
      '{{#Conjugation}}<div class="spoiler">{{hint:Conjugation}}</div>{{/Conjugation}}\n' +
      '{{#Breakdown}}<div class="spoiler">{{hint:Breakdown}}</div>{{/Breakdown}}\n' +
      '<div class="links-wrap">' +
      '{{#SourceURL}}<a class="josa-link" href="{{SourceURL}}">{{#Source}}{{Source}}{{/Source}}{{^Source}}Watch clip{{/Source}} &#8599;</a>{{/SourceURL}}' +
      '{{^SourceURL}}{{#Source}}<span class="meta">{{Source}}</span>{{/Source}}{{/SourceURL}}' +
      '{{#JosaURL}}<a class="josa-link" href="{{JosaURL}}">Break down in Josa &#8599;</a>{{/JosaURL}}' +
      '</div>',
  },
];

const SENTENCE_FIELDS = [
  'Sentence',
  'SentenceHighlighted',
  'TargetWord',
  'Meaning',
  'POS',
  'Hanja',
  'Level',
  'Translation',
  'Conjugation',
  'Breakdown',
  'Source',
  'SourceURL',
  'JosaURL',
];

const SENTENCE_TEMPLATES = [
  {
    Name: 'Sentence -> Meaning',
    Front:
      '{{#Source}}<div class="meta">{{Source}}</div>{{/Source}}\n' +
      '<div class="korean sentence">{{Sentence}}</div>\n' +
      `<div class="tts-wrap">${TTS_SENTENCE}</div>`,
    Back:
      '{{#Source}}<div class="meta">{{Source}}</div>{{/Source}}\n' +
      '{{#SentenceHighlighted}}<div class="korean sentence hl-sentence">{{SentenceHighlighted}}</div>{{/SentenceHighlighted}}\n' +
      '{{^SentenceHighlighted}}<div class="korean sentence">{{Sentence}}</div>{{/SentenceHighlighted}}\n' +
      `<div class="tts-wrap">${TTS_SENTENCE}</div>\n` +
      '<hr id="answer">\n' +
      '{{#TargetWord}}<div class="meta"><strong>{{TargetWord}}</strong>' +
      '{{#POS}}<span class="pos-pill" data-pos="{{POS}}">{{POS}}</span>{{/POS}}' +
      '{{#Hanja}} {{Hanja}}{{/Hanja}}{{#Level}} {{Level}}{{/Level}}</div>{{/TargetWord}}\n' +
      '{{#Meaning}}<div class="translation">{{Meaning}}</div>{{/Meaning}}\n' +
      '{{#Translation}}<div class="example-tr">{{Translation}}</div>{{/Translation}}\n' +
      '{{#Breakdown}}<div class="spoiler">{{hint:Breakdown}}</div>{{/Breakdown}}\n' +
      '{{#Conjugation}}<div class="spoiler">{{hint:Conjugation}}</div>{{/Conjugation}}\n' +
      '<div class="links-wrap">' +
      '{{#SourceURL}}<a class="josa-link" href="{{SourceURL}}">Watch clip &#8599;</a>{{/SourceURL}}' +
      '{{#JosaURL}}<a class="josa-link" href="{{JosaURL}}">Break down in Josa &#8599;</a>{{/JosaURL}}' +
      '</div>',
  },
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function pickSentenceForTerm(
  text: string,
  targetTerm?: string,
  breakdown?: Breakdown | null,
): string {
  const sentences = splitSentences(text);
  if (sentences.length <= 1) return sentences[0] ?? text.trim();

  if (targetTerm && breakdown) {
    for (const w of breakdown.words) {
      for (const p of w.pieces) {
        if (p.term !== targetTerm) continue;
        let cursor = 0;
        for (const sent of sentences) {
          const idx = text.indexOf(sent, cursor);
          if (idx < 0) continue;
          if (p.start >= idx && p.start < idx + sent.length) return sent;
          cursor = idx + sent.length;
        }
      }
    }
  }

  if (targetTerm) {
    const stem = targetTerm.endsWith('다') && targetTerm.length >= 2 ? targetTerm.slice(0, -1) : targetTerm;
    const hit = sentences.find((s) => s.includes(targetTerm) || (stem.length >= 2 && s.includes(stem)));
    if (hit) return hit;
  }

  return sentences[0];
}

export function loadAnkiSettings(): AnkiSettings {
  try {
    const raw = localStorage.getItem(ANKI_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AnkiSettings>;
      return {
        deck: typeof parsed.deck === 'string' && parsed.deck.trim() ? parsed.deck.trim() : DEFAULT_DECK,
        cardType: parsed.cardType === 'sentence' ? 'sentence' : 'word',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { deck: DEFAULT_DECK, cardType: 'word' };
}

export function saveAnkiSettings(settings: AnkiSettings): void {
  try {
    localStorage.setItem(ANKI_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function renderUnderlinedHtml(
  sentence: string,
  breakdown: Breakdown | null | undefined,
  targetTerm?: string,
): string {
  if (!sentence || !breakdown || breakdown.words.length === 0) return '';
  type SpanItem = {
    start: number;
    end: number;
    wordPosition: number;
    role: string;
    term: string;
    meaning: string;
  };
  const items: SpanItem[] = [];
  for (const w of breakdown.words) {
    for (const p of w.pieces) {
      const start = Math.max(0, Math.min(sentence.length, p.start));
      const end = Math.max(start, Math.min(sentence.length, p.start + p.length));
      if (end > start) {
        items.push({
          start,
          end,
          wordPosition: w.wordPosition,
          role: p.role,
          term: p.term,
          meaning: p.meaning,
        });
      }
    }
  }
  items.sort((a, b) => a.start - b.start || b.end - a.end);

  const segments: { start: number; end: number; wordPosition: number; items: SpanItem[] }[] = [];
  for (const it of items) {
    const prev = segments[segments.length - 1];
    if (prev && it.start < prev.end) {
      prev.end = Math.max(prev.end, it.end);
      prev.items.push(it);
    } else {
      segments.push({ start: it.start, end: it.end, wordPosition: it.wordPosition, items: [it] });
    }
  }

  const out: string[] = [];
  let wordParts: string[] = [];
  let curWord = -1;
  const flushWord = () => {
    if (wordParts.length > 0) {
      out.push(`<span class="hl-word">${wordParts.join('')}</span>`);
      wordParts = [];
    }
    curWord = -1;
  };
  const appendPlain = (txt: string) => {
    for (const chunk of txt.split(/(\s+)/)) {
      if (!chunk) continue;
      if (/^\s+$/.test(chunk)) {
        flushWord();
      } else {
        const span = `<span class="hl-punct">${escapeHtml(chunk)}</span>`;
        if (wordParts.length > 0) wordParts.push(span);
        else out.push(span);
      }
    }
  };

  let cursor = 0;
  for (const seg of segments) {
    if (seg.start > cursor) appendPlain(sentence.slice(cursor, seg.start));
    if (curWord >= 0 && seg.wordPosition !== curWord) flushWord();
    curWord = seg.wordPosition;

    const text = escapeHtml(sentence.slice(seg.start, seg.end));
    const r1 = seg.items[0].role;
    const r2 = seg.items[seg.items.length - 1].role;
    const isTarget = Boolean(targetTerm && seg.items.some((x) => x.term === targetTerm));
    const targetCls = isTarget ? ' is-target' : '';
    const tip = seg.items
      .map((x) => (x.meaning && !NO_EQUIVALENT.test(x.meaning) ? `${x.term} (${x.meaning})` : x.term))
      .join(' + ');

    if (seg.items.length > 1 && r2 !== r1) {
      const c1 = ROLE_COLORS[r1] ?? '#8b949e';
      const c2 = ROLE_COLORS[r2] ?? '#8b949e';
      const style = `--hl-bg: repeating-linear-gradient(125deg, ${c1} 0 3.5px, ${c2} 3.5px 7px)`;
      wordParts.push(
        `<span class="hl-span${targetCls}" style="${style}" title="${escapeHtml(tip)}">${text}</span>`,
      );
    } else {
      wordParts.push(
        `<span class="hl-span hl-${r1}${targetCls}" title="${escapeHtml(tip)}">${text}</span>`,
      );
    }
    cursor = seg.end;
  }
  if (cursor < sentence.length) appendPlain(sentence.slice(cursor));
  flushWord();
  return out.join('');
}

export function renderBreakdownHtml(breakdown: Breakdown | null | undefined): string {
  if (!breakdown) return '';
  const rows: string[] = [];
  const seen = new Set<string>();
  for (const w of breakdown.words) {
    for (const p of w.pieces) {
      const key = `${p.term}|${p.role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const gloss = p.meaning && !NO_EQUIVALENT.test(p.meaning) ? p.meaning : '';
      rows.push(
        `<tr><td class="bd-term hl-${p.role}">${escapeHtml(p.term)}</td><td class="bd-gloss">${escapeHtml(gloss)}</td></tr>`,
      );
    }
  }
  for (const pat of breakdown.patterns) {
    const key = `pat|${pat.term}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(
      `<tr><td class="bd-term hl-ending">${escapeHtml(pat.term)}</td><td class="bd-gloss">${escapeHtml(pat.meaning)}</td></tr>`,
    );
  }
  return rows.length > 0 ? `<table class="bd">${rows.join('')}</table>` : '';
}

export function renderConjugationHtml(detail: EntryDetail | null | undefined): string {
  if (!detail || detail.conjugations.length === 0) return '';
  const rows = detail.conjugations
    .map(
      ([label, form]) =>
        `<tr><td class="conj-label">${escapeHtml(label)}</td><td>${escapeHtml(form)}</td></tr>`,
    )
    .join('');
  return `<table class="conj">${rows}</table>`;
}

function posLabel(pos: string): string {
  return POS_LABELS[pos] ?? pos;
}

function levelStars(level: number): string {
  return level >= 1 && level <= 3 ? '★'.repeat(level) : '';
}

function detailMeaning(detail: EntryDetail | null | undefined, fallback = ''): string {
  if (fallback.trim()) return fallback.trim();
  if (!detail) return '';
  const parts: string[] = [];
  for (const s of detail.senses) {
    const g = s.enGloss.trim();
    if (g && !NO_EQUIVALENT.test(g)) {
      parts.push(g);
    } else if (s.enDefn.trim()) {
      parts.push(s.enDefn.trim());
    }
    if (parts.length >= 2) break;
  }
  return parts.join(' / ');
}

export function buildAnkiNote(
  cardType: AnkiCardType,
  deck: string,
  input: AnkiCardInput,
): {
  deckName: string;
  modelName: string;
  fields: Record<string, string>;
  tags: string[];
} {
  const d = input.detail;
  const meaning = detailMeaning(d, input.meaning);
  const pos = d ? posLabel(d.pos) : '';
  const hanja = d?.origin?.trim() ?? '';
  const level = d ? levelStars(d.level) : '';
  const conj = renderConjugationHtml(d);
  const bd = renderBreakdownHtml(input.breakdown);
  const highlighted = renderUnderlinedHtml(input.sentence, input.breakdown, d?.term);
  const tags = ['banchan', cardType === 'word' ? 'banchan::word' : 'banchan::sentence'];
  if (input.videoId) tags.push(`video::${input.videoId}`);

  if (cardType === 'word' && d) {
    return {
      deckName: deck,
      modelName: WORD_MODEL,
      fields: {
        Korean: d.term,
        Meaning: meaning,
        POS: pos,
        Hanja: hanja,
        Level: level,
        Example: input.sentence,
        ExampleHighlighted: highlighted,
        Translation: input.translation ?? '',
        Conjugation: conj,
        Breakdown: bd,
        Source: input.sourceLabel ?? '',
        SourceURL: input.sourceUrl ?? '',
        JosaURL: input.josaUrl,
      },
      tags,
    };
  }

  return {
    deckName: deck,
    modelName: SENTENCE_MODEL,
    fields: {
      Sentence: input.sentence,
      SentenceHighlighted: highlighted,
      TargetWord: d?.term ?? '',
      Meaning: meaning,
      POS: pos,
      Hanja: hanja,
      Level: level,
      Translation: input.translation ?? '',
      Conjugation: conj,
      Breakdown: bd,
      Source: input.sourceLabel ?? '',
      SourceURL: input.sourceUrl ?? '',
      JosaURL: input.josaUrl,
    },
    tags,
  };
}

export class AnkiClient {
  private endpoint: string;
  private ensuredModels = new Set<string>();
  private ensuredDecks = new Set<string>();

  constructor(endpoint: string) {
    this.endpoint = endpoint;
  }

  async invoke<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const resp = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, version: 6, params }),
    });
    if (!resp.ok) throw new Error('AnkiConnect unreachable');
    const data = (await resp.json()) as { result: T; error: string | null };
    if (data.error) throw new Error(data.error);
    return data.result;
  }

  async version(): Promise<number> {
    return this.invoke<number>('version');
  }

  async deckNames(): Promise<string[]> {
    return this.invoke<string[]>('deckNames');
  }

  private async ensureDeck(deck: string): Promise<void> {
    if (this.ensuredDecks.has(deck)) return;
    await this.invoke('createDeck', { deck });
    this.ensuredDecks.add(deck);
  }

  private async ensureModel(modelName: string): Promise<void> {
    if (this.ensuredModels.has(modelName)) return;
    const existing = await this.invoke<string[]>('modelNames');
    if (!existing.includes(modelName)) {
      const isWord = modelName === WORD_MODEL;
      await this.invoke('createModel', {
        modelName,
        inOrderFields: isWord ? WORD_FIELDS : SENTENCE_FIELDS,
        css: ANKI_CARD_CSS,
        cardTemplates: isWord ? WORD_TEMPLATES : SENTENCE_TEMPLATES,
      });
    }
    this.ensuredModels.add(modelName);
  }

  async addCard(cardType: AnkiCardType, deck: string, input: AnkiCardInput): Promise<'added' | 'duplicate'> {
    const note = buildAnkiNote(cardType, deck, input);
    await this.ensureDeck(note.deckName);
    await this.ensureModel(note.modelName);
    try {
      await this.invoke<number>('addNote', {
        note: {
          ...note,
          options: { allowDuplicate: false, duplicateScope: 'deck' },
        },
      });
      return 'added';
    } catch (err) {
      if (err instanceof Error && /duplicate/i.test(err.message)) {
        return 'duplicate';
      }
      throw err;
    }
  }
}
