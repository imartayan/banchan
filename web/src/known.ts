export interface KnownWord {
  term: string;
  date: string; // ISO-8601 timestamp
  starred: boolean;
}

const STORAGE_KEY = 'banchan-known-v1';

function parseTimestamp(raw: unknown, fallback: number): number {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (!Number.isNaN(ms)) return ms;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  return fallback;
}

export function sortKnown(items: KnownWord[]): KnownWord[] {
  return [...items].sort((a, b) => parseTimestamp(b.date, 0) - parseTimestamp(a.date, 0));
}

function normalizeEntry(raw: unknown, fallbackMs: number): KnownWord | null {
  if (typeof raw === 'string') {
    const term = raw.trim();
    if (!term) return null;
    return { term, date: new Date(fallbackMs).toISOString(), starred: false };
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const rawTerm = typeof obj.term === 'string' ? obj.term : typeof obj.word === 'string' ? obj.word : '';
    const term = rawTerm.trim();
    if (!term) return null;
    const ts = parseTimestamp(obj.date, fallbackMs);
    return {
      term,
      date: new Date(ts).toISOString(),
      starred: Boolean(obj.starred),
    };
  }
  return null;
}

export function loadKnown(): KnownWord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const out: KnownWord[] = [];
    let migrated = false;
    parsed.forEach((item, idx) => {
      if (typeof item === 'string') migrated = true;
      // Preserve reverse-chronological stability when migrating legacy string[]
      const norm = normalizeEntry(item, now - idx);
      if (norm) out.push(norm);
    });
    const sorted = sortKnown(out);
    if (migrated && sorted.length > 0) saveKnown(sorted);
    return sorted;
  } catch {
    return [];
  }
}

let knownFileSync = false;

export function saveKnown(items: KnownWord[]): void {
  const json = JSON.stringify(sortKnown(items));
  localStorage.setItem(STORAGE_KEY, json);
  if (knownFileSync) void fetch('/api/known', { method: 'PUT', body: json });
}

/** Desktop app: the on-disk file is the source of truth and localStorage a cache of it. */
export async function enableKnownFileSync(): Promise<KnownWord[]> {
  knownFileSync = true;
  const resp = await fetch('/api/known');
  if (resp.ok) localStorage.setItem(STORAGE_KEY, await resp.text());
  else saveKnown(loadKnown());
  return loadKnown();
}

export function hasKnownTerm(items: readonly KnownWord[], term: string): boolean {
  return items.some((item) => item.term === term);
}

export function knownTermSet(items: readonly KnownWord[]): Set<string> {
  return new Set(items.map((item) => item.term));
}

export function addKnownTerms(
  current: KnownWord[],
  terms: string[],
  now = new Date(),
): { all: KnownWord[]; added: string[] } {
  const existing = knownTermSet(current);
  const added: string[] = [];
  const newItems: KnownWord[] = [];
  const baseMs = now.getTime();

  for (const raw of terms) {
    const t = raw.trim();
    if (!t || existing.has(t)) continue;
    existing.add(t);
    added.push(t);
    newItems.push({
      term: t,
      date: new Date(baseMs + newItems.length).toISOString(),
      starred: false,
    });
  }

  const all = sortKnown([...newItems, ...current]);
  if (added.length > 0) saveKnown(all);
  return { all, added };
}

export function removeKnownTerm(current: KnownWord[], term: string): KnownWord[] {
  const all = current.filter((item) => item.term !== term);
  saveKnown(all);
  return all;
}

export function toggleKnownStar(current: KnownWord[], term: string): KnownWord[] {
  const all = current.map((item) =>
    item.term === term ? { ...item, starred: !item.starred } : item,
  );
  saveKnown(all);
  return all;
}

export function formatKnownJson(items: KnownWord[]): string {
  return `${JSON.stringify(sortKnown(items), null, 2)}\n`;
}

export function parseKnownJson(raw: string): KnownWord[] {
  const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { words?: unknown }).words)
      ? (parsed as { words: unknown[] }).words
      : null;
  if (!list) {
    throw new Error('Expected a JSON array of known words.');
  }
  const now = Date.now();
  const out: KnownWord[] = [];
  list.forEach((entry, idx) => {
    const norm = normalizeEntry(entry, now - idx);
    if (norm) out.push(norm);
  });
  return sortKnown(out);
}

export function mergeKnownLists(
  base: KnownWord[],
  incoming: KnownWord[],
): { all: KnownWord[]; added: number } {
  const map = new Map<string, KnownWord>();
  for (const item of base) {
    map.set(item.term, item);
  }
  let added = 0;
  for (const item of incoming) {
    const prev = map.get(item.term);
    if (!prev) {
      map.set(item.term, item);
      added += 1;
    } else {
      const prevTs = parseTimestamp(prev.date, 0);
      const nextTs = parseTimestamp(item.date, 0);
      map.set(item.term, {
        term: prev.term,
        date: nextTs > prevTs ? item.date : prev.date,
        starred: prev.starred || item.starred,
      });
    }
  }
  const all = sortKnown(Array.from(map.values()));
  saveKnown(all);
  return { all, added };
}
