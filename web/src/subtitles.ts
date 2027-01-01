export interface SubtitleSentence {
  time: string;
  text: string;
  startSec?: number;
  endSec?: number;
}

const CUE_TIMING = /^((?:\d+:)?\d\d:\d\d)[,.](\d+)\s*-->\s*((?:\d+:)?\d\d:\d\d)[,.](\d+).*$/gm;
const SUBTITLE_MARKUP = /<[^>]*>|\{\\[^}]*\}|\[[^\]]*\]/g;
const SPEAKER_MARKERS = />>+/g;
const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const ENTITY_RE = /&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g;
const SENTENCE_END = /[.?!…]["'”’)\]]*$/;
const SENTENCE_BREAK = /([.?!…]+["'”’)\]]*)\s+/g;
const NO_SPLIT_TAIL = /(?:^|\s)(?:\d+|[A-Za-z]{1,2})\.$/;
const KO_SENTENCE_END = /[요다죠까네]["'”’)\]]*$/;
const PAUSE_GAP_SEC = 1.5;
const SOFT_CLAUSE_CHARS = 65;
const HARD_MAX_CHARS = 110;
const ASS_DIALOGUE =
  /^Dialogue:\s*\d+,(\d+:\d\d:\d\d)\.(\d+),(\d+:\d\d:\d\d)\.(\d+),[^,]*,[^,]*,\d+,\d+,\d+,[^,]*,(.*)$/;
const YT_TRANSCRIPT_TIME = /^(\d{1,2}:\d\d(?::\d\d)?)$/;
const YT_TRANSCRIPT_INLINE = /^(\d{1,2}:\d\d(?::\d\d)?)\s+(.+)$/;

function decodeHtmlEntities(text: string): string {
  return text.replace(ENTITY_RE, (match, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const n = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    if (code.startsWith('#')) {
      const n = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return HTML_ENTITIES[code.toLowerCase()] ?? match;
  });
}

function cleanCueLine(line: string): string {
  return decodeHtmlEntities(line.replace(SUBTITLE_MARKUP, ''))
    .replace(SPEAKER_MARKERS, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^-+/, '')
    .trim();
}

function normalizeTime(raw: string): string {
  // Normalize MM:SS -> 00:MM:SS, H:MM:SS -> 0H:MM:SS
  const parts = raw.split(':');
  if (parts.length === 2) return `00:${parts[0]}:${parts[1]}`;
  if (parts.length === 3 && parts[0].length === 1) return `0${parts[0]}:${parts[1]}:${parts[2]}`;
  return raw;
}

function parseSeconds(hms: string, frac = '0'): number {
  const parts = hms.split(':').map(Number);
  const base =
    parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts.length === 2
        ? parts[0] * 60 + parts[1]
        : 0;
  const sub = Number(`0.${frac}`) || 0;
  return Math.round((base + sub) * 1000) / 1000;
}

function roundMs(sec: number): number {
  return Math.round(sec * 1000) / 1000;
}

function secondsToHms(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function splitSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const out: string[] = [];
  let start = 0;
  SENTENCE_BREAK.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SENTENCE_BREAK.exec(trimmed)) !== null) {
    const cut = m.index + m[1].length;
    const candidate = trimmed.slice(start, cut).trim();
    if (!candidate || NO_SPLIT_TAIL.test(candidate)) continue;
    out.push(candidate);
    start = m.index + m[0].length;
  }
  const tail = trimmed.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

export function formatTime(time: string): string {
  return time.startsWith('00:') ? time.slice(3) : time;
}

interface RawCue {
  time: string;
  startSec: number;
  endSec: number;
  lines: string[];
}

function joinCues(cues: RawCue[]): SubtitleSentence[] {
  const sentences: SubtitleSentence[] = [];
  let start: string | null = null;
  let startSec: number | undefined;
  let endSec: number | undefined;
  let parts: string[] = [];
  let bufLen = 0;
  let previous: string[] = [];

  const flush = () => {
    if (parts.length > 0 && start !== null) {
      sentences.push({ time: start, text: parts.join(' '), startSec, endSec });
    }
    start = null;
    startSec = undefined;
    endSec = undefined;
    parts = [];
    bufLen = 0;
  };

  for (const cue of cues) {
    const cleaned = cue.lines.map(cleanCueLine).filter(Boolean);
    if (cleaned.length === 0) continue;
    const newLines = cleaned.filter((line) => !previous.includes(line));
    previous = cleaned;
    if (newLines.length === 0) continue;

    if (parts.length > 0 && endSec !== undefined && cue.startSec - endSec >= PAUSE_GAP_SEC) {
      flush();
    }

    const pieces = newLines.flatMap(splitSentences);
    if (pieces.length === 0) continue;

    const totalChars = pieces.reduce((sum, p) => sum + p.length, 0) || 1;
    const dur = Math.max(0, cue.endSec - cue.startSec);
    let charOffset = 0;

    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      const pStart = i === 0 ? cue.startSec : roundMs(cue.startSec + (dur * charOffset) / totalChars);
      charOffset += piece.length;
      const pEnd =
        i === pieces.length - 1 ? cue.endSec : roundMs(cue.startSec + (dur * charOffset) / totalChars);

      if (start === null) {
        start = i === 0 ? cue.time : secondsToHms(pStart);
        startSec = pStart;
      }
      endSec = pEnd;
      parts.push(piece);
      bufLen += piece.length + (parts.length > 1 ? 1 : 0);

      const isLastInCue = i === pieces.length - 1;
      if (
        SENTENCE_END.test(piece) ||
        (isLastInCue &&
          (bufLen >= HARD_MAX_CHARS || (bufLen >= SOFT_CLAUSE_CHARS && KO_SENTENCE_END.test(piece))))
      ) {
        flush();
      }
    }
  }

  flush();
  return sentences;
}

export function parseSrtOrVtt(raw: string): SubtitleSentence[] {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues: RawCue[] = [];
  const matches = Array.from(normalized.matchAll(CUE_TIMING));
  if (matches.length === 0) return [];

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const time = normalizeTime(match[1]);
    const startSec = parseSeconds(match[1], match[2]);
    const endSec = parseSeconds(match[3], match[4]);
    const bodyStart = (match.index ?? 0) + match[0].length;
    const bodyEnd =
      i + 1 < matches.length ? (matches[i + 1].index ?? normalized.length) : normalized.length;
    const body = normalized.slice(bodyStart, bodyEnd).trim();
    if (!body) continue;

    const lines = body.split('\n').map((l) => l.trim());
    while (lines.length > 0 && /^\d+$/.test(lines[lines.length - 1])) {
      lines.pop();
    }
    while (lines.length > 0 && !lines[lines.length - 1]) {
      lines.pop();
    }
    if (lines.length > 0) {
      cues.push({ time, startSec, endSec, lines });
    }
  }
  return joinCues(cues);
}

export function parseAss(raw: string): SubtitleSentence[] {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues: RawCue[] = [];
  for (const line of normalized.split('\n')) {
    const m = ASS_DIALOGUE.exec(line);
    if (!m) continue;
    const time = normalizeTime(m[1]);
    const startSec = parseSeconds(m[1], m[2]);
    const endSec = parseSeconds(m[3], m[4]);
    const text = m[5].replace(/\\[Nn]/g, '\n');
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length > 0) {
      cues.push({ time, startSec, endSec, lines });
    }
  }
  return joinCues(cues);
}

export function parseYouTubeTranscript(raw: string): SubtitleSentence[] {
  const lines = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const items: { time: string; startSec: number; text: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const solo = YT_TRANSCRIPT_TIME.exec(lines[i]);
    if (solo) {
      const next = lines[i + 1];
      if (next && !YT_TRANSCRIPT_TIME.test(next) && !YT_TRANSCRIPT_INLINE.test(next)) {
        const ts = solo[1];
        items.push({ time: normalizeTime(ts.length === 4 ? `0${ts}` : ts), startSec: parseSeconds(ts), text: next });
        i += 1;
      }
      continue;
    }
    const inline = YT_TRANSCRIPT_INLINE.exec(lines[i]);
    if (inline) {
      const ts = inline[1];
      items.push({ time: normalizeTime(ts.length === 4 ? `0${ts}` : ts), startSec: parseSeconds(ts), text: inline[2] });
    }
  }
  if (items.length < 2) return [];

  const cues: RawCue[] = items.map((it, idx) => ({
    time: it.time,
    startSec: it.startSec,
    endSec: idx + 1 < items.length ? items[idx + 1].startSec : it.startSec + 4,
    lines: [it.text],
  }));
  return joinCues(cues);
}

export function parsePlainText(raw: string): SubtitleSentence[] {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const lines = normalized
    .split('\n')
    .flatMap(splitSentences)
    .filter(Boolean);
  return lines.map((text, idx) => ({ time: `#${idx + 1}`, text }));
}

export function parseSubtitles(raw: string, filename = ''): SubtitleSentence[] {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (ext === 'ass' || ext === 'ssa' || /^Dialogue:\s*\d+,/m.test(raw)) {
    const ass = parseAss(raw);
    if (ass.length > 0) return ass;
  }
  const srt = parseSrtOrVtt(raw);
  if (srt.length > 0) return srt;
  const ytTranscript = parseYouTubeTranscript(raw);
  if (ytTranscript.length > 0) return ytTranscript;
  return parsePlainText(raw);
}

export function titleFromFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const stem = base.split('.')[0]?.trim();
  return stem || 'Untitled';
}

export function parseYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.slice(1).split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function findSentenceAtTime(sentences: SubtitleSentence[], sec: number): number {
  let lo = 0;
  let hi = sentences.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = sentences[mid].startSec;
    if (s === undefined) return -1;
    if (s <= sec) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best < 0) return -1;
  const cur = sentences[best];
  // Allow a brief grace gap (1.5s) after cue end so subtitles don't flicker away mid-pause
  if (cur.endSec !== undefined && sec > cur.endSec + 1.5) {
    const next = sentences[best + 1];
    if (!next || next.startSec === undefined || sec < next.startSec) {
      return best; // keep showing last line until next cue starts
    }
  }
  return best;
}

export function findTranslationAtRange(
  enSentences: SubtitleSentence[],
  startSec?: number,
  endSec?: number,
): string {
  if (enSentences.length === 0 || startSec === undefined) return '';
  const targetEnd = endSec !== undefined && endSec > startSec ? endSec : startSec + 3;
  const matched: string[] = [];

  for (const cue of enSentences) {
    if (cue.startSec === undefined) continue;
    const cueEnd = cue.endSec !== undefined && cue.endSec > cue.startSec ? cue.endSec : cue.startSec + 3;
    const overlap = Math.min(targetEnd, cueEnd) - Math.max(startSec, cue.startSec);
    // Include cues with meaningful overlap (>= 0.35s or >= 35% of cue duration)
    const minNeeded = Math.min(0.35, (cueEnd - cue.startSec) * 0.35);
    if (overlap >= minNeeded) {
      matched.push(cue.text);
    }
  }

  if (matched.length > 0) return matched.join(' ');

  // Fallback: nearest English cue within 1.5s of the Korean line midpoint
  const mid = (startSec + targetEnd) / 2;
  let nearest = '';
  let bestDist = 1.5;
  for (const cue of enSentences) {
    if (cue.startSec === undefined) continue;
    const cueEnd = cue.endSec !== undefined && cue.endSec > cue.startSec ? cue.endSec : cue.startSec + 3;
    const cueMid = (cue.startSec + cueEnd) / 2;
    const dist = Math.abs(cueMid - mid);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = cue.text;
    }
  }
  return nearest;
}
