import {
  ASSET_PATHS,
  TRANSLATOR_CACHE,
  TRANSLATOR_FILES,
  initEngine,
  isTranslatorCached,
  type Engine,
} from 'josa-engine';
import { CONTENT_TAGS, buildEpisodeIndex } from './sheet.ts';
import type { SubtitleSentence } from './subtitles.ts';

let engine: Engine | null = null;

const post = (msg: unknown) => (self as unknown as Worker).postMessage(msg);

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      engine = await initEngine({
        baseUrl: String(msg.josaBaseUrl),
        cache: msg.cache !== false,
        kiwiUrl: typeof msg.kiwiUrl === 'string' && msg.kiwiUrl ? msg.kiwiUrl : undefined,
        onProgress: (p) => post({ type: 'progress', ...p }),
      });
      let translatorCached = false;
      if (msg.cache !== false) {
        translatorCached = await isTranslatorCached().catch(() => false);
      } else {
        try {
          const files = Object.values(TRANSLATOR_FILES).map((f) => `${ASSET_PATHS.bergamotDir}/${f}`);
          const url = new URL('/api/translator-cached', String(msg.josaBaseUrl));
          const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ version: TRANSLATOR_CACHE, files }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { cached?: boolean };
            translatorCached = Boolean(data.cached);
          }
        } catch {
          translatorCached = false;
        }
      }
      post({ type: 'ready', meta: engine.meta, translatorCached });
    } else if (msg.type === 'analyze') {
      if (!engine) throw new Error('Engine not initialized');
      const sentences = msg.sentences as SubtitleSentence[];
      const t0 = performance.now();
      const breakdowns = engine.analyzeSentences(
        sentences.map((s) => s.text),
        'en',
        {
          topN: 1,
          onProgress: (done, total) => post({ type: 'analyzeProgress', id: msg.id, done, total }),
        },
      );

      const entryIds: number[] = [];
      for (const bd of breakdowns) {
        for (const g of bd.words) {
          for (const p of g.pieces) {
            if (p.entryId >= 0 && CONTENT_TAGS.has(p.tag) && !p.isGrammar) {
              entryIds.push(p.entryId);
            }
          }
        }
        for (const pat of bd.patterns) {
          if (pat.entryId >= 0) entryIds.push(pat.entryId);
        }
      }

      const details = engine.loadDetails(entryIds);
      const index = buildEpisodeIndex(sentences, breakdowns, details);
      const elapsedMs = Math.round(performance.now() - t0);
      post({ type: 'analyzed', id: msg.id, index, elapsedMs });
    } else if (msg.type === 'normalize') {
      if (!engine) throw new Error('Engine not initialized');
      const words = msg.words as string[];
      const normalized: string[] = [];
      for (const raw of words) {
        const clean = raw.trim();
        if (!clean) continue;
        const hit = engine.normalizeWord(clean, 'en');
        normalized.push(hit ? hit.term : clean);
      }
      post({ type: 'normalized', id: msg.id, terms: normalized });
    } else if (msg.type === 'analyzeOne') {
      if (!engine) throw new Error('Engine not initialized');
      const breakdowns = engine.analyzeSentence(String(msg.sentence), 'en', { topN: 2 });
      post({ type: 'analyzedOne', id: msg.id, sentence: msg.sentence, breakdowns });
    } else if (msg.type === 'detail') {
      if (!engine) throw new Error('Engine not initialized');
      post({ type: 'detail', id: msg.id, detail: engine.loadDetail(Number(msg.entryId)) });
    } else if (msg.type === 'hanja') {
      if (!engine) throw new Error('Engine not initialized');
      post({ type: 'hanja', id: msg.id, entries: engine.findByHanja(String(msg.char), msg.limit ?? 15) });
    }
  } catch (err) {
    post({
      type: 'error',
      id: msg.id ?? 0,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
