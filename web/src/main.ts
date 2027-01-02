import './style.css';
import 'josa-inspector/style.css';
import type {
  Breakdown,
  DictSummary,
  EngineMeta,
  EntryDetail,
  MatchedPattern,
  Piece,
} from 'josa-engine';
import {
  createSentenceInspector,
  hasTts,
  renderEntryDetail,
  setCustomSpeaker,
  speakKorean,
} from 'josa-inspector';
import {
  AnkiClient,
  type AnkiCardType,
  type AnkiSettings,
  loadAnkiSettings,
  pickSentenceForTerm,
  saveAnkiSettings,
} from './anki.ts';
import {
  type SavedVideo,
  deleteWebVideo,
  getWebVideo,
  listWebVideos,
  saveWebVideo,
  starWebVideo,
} from './videos.ts';
import {
  addKnownTerms,
  enableKnownFileSync,
  formatKnownJson,
  hasKnownTerm,
  knownTermSet,
  loadKnown,
  mergeKnownLists,
  parseKnownJson,
  removeKnownTerm,
  saveKnown,
  sortKnown,
  toggleKnownStar,
  type KnownWord,
} from './known.ts';
import {
  CONTENT_TAGS,
  GOOD_LINE_MAX,
  buildSheet,
  excerpt,
  stars,
  type EpisodeIndex,
  type PatternStat,
  type SheetResult,
  type SortOrder,
  type WordStat,
} from './sheet.ts';
import {
  findSentenceAtTime,
  findTranslationAtRange,
  formatTime,
  parseSubtitles,
  parseYouTubeId,
  titleFromFilename,
  type SubtitleSentence,
} from './subtitles.ts';
import { createYouTubeController, fetchYouTubeCaptionsViaInvidious } from './youtube.ts';

const SAMPLE_SRT = `1
00:00:02,000 --> 00:00:04,500
계약은 이미 끝났어요.

2
00:00:05,000 --> 00:00:08,000
너무 걱정돼서 잠을 못 잤어요.

3
00:00:09,000 --> 00:00:12,000
눈치 좀 챙겨, 지금 분위기 안 보여?

4
00:00:13,000 --> 00:00:16,500
그 계약 조건이 생각보다 복잡하더라고요.

5
00:00:17,000 --> 00:00:20,000
괜히 걱정돼 가지고 밤새 찾아봤어요.

6
00:00:21,000 --> 00:00:24,500
결국 내가 직접 해결할 수밖에 없었어.

7
00:00:25,000 --> 00:00:28,000
눈치 빠른 사람들은 벌써 다 알아챘을 거야.`;

const CREDIT_HTML =
  'Meanings and levels from <a href="https://krdict.korean.go.kr" target="_blank" rel="noopener">한국어기초사전</a>, ' +
  'National Institute of Korean Language (국립국어원), CC BY-SA 2.0 KR. Made with Banchan + Josa.';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const statusEl = $('engine-status');
const progressBar = $('progress-bar');
const progressFill = $('progress-fill');
const progressText = $('progress-text');
const errorBox = $('error-box');

const tabWatch = $<HTMLButtonElement>('tab-watch');
const tabWords = $<HTMLButtonElement>('tab-words');
const tabReview = $<HTMLButtonElement>('tab-review');
const tabKnown = $<HTMLButtonElement>('tab-known');
const tabVideos = $<HTMLButtonElement>('tab-videos');
const reviewBadge = $('review-badge');
const knownBadge = $('known-badge');

const viewWatch = $('view-watch');
const viewWords = $('view-words');
const viewReview = $('view-review');
const viewKnown = $('view-known');
const viewVideos = $('view-videos');

const toggleSourceBtn = $<HTMLButtonElement>('toggle-source-btn');
const sourceBar = $('source-bar');
const sourceControls = $('source-controls');

const dropzone = $('dropzone');
const fileInput = $<HTMLInputElement>('file-input');
const pickFileBtn = $<HTMLButtonElement>('pick-file-btn');
const togglePasteBtn = $<HTMLButtonElement>('toggle-paste-btn');
const sampleBtn = $<HTMLButtonElement>('sample-btn');
const ytForm = $<HTMLFormElement>('yt-form');
const ytUrlInput = $<HTMLInputElement>('yt-url-input');
const ytLoadBtn = $<HTMLButtonElement>('yt-load-btn');
const ytLinkOnlyBtn = $<HTMLButtonElement>('yt-link-only-btn');
const ytHint = $('yt-hint');
const pastePanel = $('paste-panel');
const pasteTitle = $<HTMLInputElement>('paste-title');
const pasteInput = $<HTMLTextAreaElement>('paste-input');
const pasteRunBtn = $<HTMLButtonElement>('paste-run-btn');
const pasteCancelBtn = $<HTMLButtonElement>('paste-cancel-btn');

const wordsEmpty = $('words-empty');
const sheetToolbar = $('sheet-toolbar');
const optOrder = $<HTMLSelectElement>('opt-order');
const optSize = $<HTMLSelectElement>('opt-size');
const optSkip3 = $<HTMLInputElement>('opt-skip-3');
const markSheetKnownBtn = $<HTMLButtonElement>('mark-sheet-known-btn');
const sheetDoc = $('sheet-doc');

const watchEmpty = $('watch-empty');
const watchLayout = $('watch-layout');
const ytPlayerEl = $('yt-player');
const ytPlaceholder = $('yt-placeholder');
const ytLinkForm = $<HTMLFormElement>('yt-link-form');
const ytLinkInput = $<HTMLInputElement>('yt-link-input');
const watchCueTime = $('watch-cue-time');
const watchPrevBtn = $<HTMLButtonElement>('watch-prev-btn');
const watchReplayBtn = $<HTMLButtonElement>('watch-replay-btn');
const watchNextBtn = $<HTMLButtonElement>('watch-next-btn');
const watchJosaLink = $<HTMLAnchorElement>('watch-josa-link');
const watchAnkiBtn = $<HTMLButtonElement>('watch-anki-btn');
const watchCueEmpty = $('watch-cue-empty');
const watchSentenceSlot = $('watch-sentence-slot');
const watchWordSlot = $('watch-word-slot');
const watchTranslationBox = $<HTMLDetailsElement>('watch-translation-box');
const watchTranslationSummary = $('watch-translation-summary');
const watchTranslationText = $('watch-translation-text');
const watchTranslationNote = $('watch-translation-note');
const watchTranslationStatus = $('watch-translation-status');
const watchTranslationDl = $<HTMLButtonElement>('watch-translation-dl');
const watchPapagoLink = $<HTMLAnchorElement>('watch-papago-link');
const watchTranslationUnload = $<HTMLButtonElement>('watch-translation-unload');
const watchTranscriptMeta = $('watch-transcript-meta');
const watchTranscript = $('watch-transcript');

const reviewEmpty = $('review-empty');
const reviewCard = $('review-card');
const reviewProgress = $('review-progress');
const reviewCount = $('review-count');
const reviewBadges = $('review-badges');
const reviewTerm = $('review-term');
const reviewTts = $('review-tts');
const reviewSpeakBtn = $<HTMLButtonElement>('review-speak-btn');
const reviewSpeakSlowBtn = $<HTMLButtonElement>('review-speak-slow-btn');
const reviewHanja = $('review-hanja');
const reviewGloss = $('review-gloss');
const reviewQuote = $('review-quote');
const reviewBackBtn = $<HTMLButtonElement>('review-back-btn');
const reviewAnkiBtn = $<HTMLButtonElement>('review-anki-btn');
const reviewUnknownBtn = $<HTMLButtonElement>('review-unknown-btn');
const reviewKnownBtn = $<HTMLButtonElement>('review-known-btn');

const knownImportInput = $<HTMLInputElement>('known-import-input');
const knownImportBtn = $<HTMLButtonElement>('known-import-btn');
const knownExportBtn = $<HTMLButtonElement>('known-export-btn');
const knownStorageNote = $('known-storage-note');
const knownAddForm = $<HTMLFormElement>('known-add-form');
const knownAddInput = $<HTMLInputElement>('known-add-input');
const knownAddStatus = $('known-add-status');
const knownFilter = $<HTMLInputElement>('known-filter');
const knownStarredBtn = $<HTMLButtonElement>('known-starred-btn');
const knownSummary = $('known-summary');
const knownList = $('known-list');
const videosClearBtn = $<HTMLButtonElement>('videos-clear-btn');
const videosFilter = $<HTMLInputElement>('videos-filter');
const videosStarredBtn = $<HTMLButtonElement>('videos-starred-btn');
const videosSummary = $('videos-summary');
const videosList = $('videos-list');

const detailDialog = $<HTMLDialogElement>('detail-dialog');
const detailContent = $('detail-content');

const sentenceDialog = $<HTMLDialogElement>('sentence-dialog');
const sentenceDialogBack = $<HTMLButtonElement>('sentence-dialog-back');
const sentenceDialogMeta = $('sentence-dialog-meta');
const sentenceDialogJosa = $<HTMLAnchorElement>('sentence-dialog-josa');
const sentenceDialogClose = $<HTMLButtonElement>('sentence-dialog-close');
const sentenceInspectorSlot = $('sentence-inspector-slot');

const settingsBtn = $<HTMLButtonElement>('settings-btn');
const settingsDialog = $<HTMLDialogElement>('settings-dialog');
const settingsCloseBtn = $<HTMLButtonElement>('settings-close-btn');
const updatePill = $('update-pill');
const updatePillLink = $<HTMLAnchorElement>('update-pill-link');
const updatePillDismiss = $<HTMLButtonElement>('update-pill-dismiss');
const updateCurrentVersion = $('update-current-version');
const updateCheckBtn = $<HTMLButtonElement>('update-check-btn');
const updateStatus = $('update-status');
const updateAutoCheck = $<HTMLInputElement>('update-auto-check');

const helpBtn = $<HTMLButtonElement>('help-btn');
const helpDialog = $<HTMLDialogElement>('help-dialog');
const helpCloseBtn = $<HTMLButtonElement>('help-close-btn');
const helpTtsVoiceWrap = $('help-tts-voice-wrap');
const helpTtsVoice = $<HTMLSelectElement>('help-tts-voice');
const helpTtsTest = $<HTMLButtonElement>('help-tts-test');
const helpTranslateStatus = $('help-translate-status');
const helpTranslateBtn = $<HTMLButtonElement>('help-translate-btn');
const helpTranslateUnloadBtn = $<HTMLButtonElement>('help-translate-unload-btn');
const helpJosaAppWrap = $('help-josa-app-wrap');
const helpJosaApp = $<HTMLInputElement>('help-josa-app');
const helpAnkiStatus = $('help-anki-status');
const helpAnkiRefresh = $<HTMLButtonElement>('help-anki-refresh');
const helpAnkiControls = $('help-anki-controls');
const helpAnkiDeck = $<HTMLSelectElement>('help-anki-deck');
const helpAnkiType = $<HTMLSelectElement>('help-anki-type');

type Tab = 'watch' | 'words' | 'review' | 'known' | 'videos';

let activeTab: Tab = 'videos';
let savedVideos: SavedVideo[] = [];
let videosStarredOnly = false;
let videosClearArmTimer = 0;
let engineReady = false;
let canFetchYoutube = false;
let hasDesktopVideos = false;
let lastRawSource: { srt: string; enSrt: string; title: string; auto: boolean } | null = null;
let reqSeq = 1;
let currentAnalyzeId = 0;
let pendingSource: { title: string; sentences: SubtitleSentence[] } | null = null;

let episodeTitle = '';
let episodeIndex: EpisodeIndex | null = null;
let lastAnalyzeMs = 0;
let currentSheet: SheetResult | null = null;
let wordByTerm = new Map<string, WordStat>();
let knownItems: KnownWord[] = loadKnown();
let knownStarredOnly = false;
let extensionSyncActive = false;

// Watch & sentence breakdown state
let activeVideoId = '';
let activeCueIdx = 0;
let englishSentences: SubtitleSentence[] = [];
let watchRenderSeq = 0;
let modalRenderSeq = 0;
let modalSentence = '';
let modalLabel = '';
let modalBreakdowns: Breakdown[] = [];
type ModalHistoryItem =
  | { kind: 'sentence'; sentence: string; label: string }
  | { kind: 'detail'; detail: EntryDetail };
let modalStack: ModalHistoryItem[] = [];
let transcriptRows: HTMLButtonElement[] = [];
const sentenceBreakdownCache = new Map<string, Breakdown[]>();

// Review state
let reviewQueue: WordStat[] = [];
let reviewPos = 0;
let reviewHistory: { word: WordStat; markedKnown: boolean }[] = [];

// Pending worker RPC promises
const detailPromises = new Map<number, (detail: EntryDetail | null) => void>();
const analyzeOnePromises = new Map<number, (breakdowns: Breakdown[]) => void>();
const hanjaPromises = new Map<number, (entries: DictSummary[]) => void>();
const hanjaCache = new Map<string, DictSummary[]>();
let activeDetailEntry: EntryDetail | null = null;

function josaBaseUrl(): string {
  const configured = (import.meta.env.VITE_JOSA_BASE as string | undefined) || '/josa/';
  return new URL(configured, window.location.href).href;
}

const JOSA_APP_KEY = 'banchan-josa-app-v1';
let useJosaApp = false;

function josaWebLink(sentence: string): string {
  return `https://imartayan.github.io/josa/?q=${encodeURIComponent(sentence)}`;
}

function josaLink(sentence: string): string {
  if (useJosaApp) {
    return `josa://open?q=${encodeURIComponent(sentence)}`;
  }
  const base =
    window.location.hostname === 'imartayan.github.io'
      ? '/josa/'
      : 'https://imartayan.github.io/josa/';
  return `${base}?q=${encodeURIComponent(sentence)}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showError(msg: string): void {
  errorBox.textContent = msg;
  errorBox.classList.remove('hidden');
}

function clearError(): void {
  errorBox.classList.add('hidden');
  errorBox.textContent = '';
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function updateSourceBar(collapse = false): void {
  const hasSource = Boolean(episodeIndex || activeVideoId);
  ytLinkOnlyBtn.classList.toggle('hidden', !episodeIndex);
  if (!hasSource) {
    toggleSourceBtn.classList.add('hidden');
    sourceBar.classList.remove('hidden');
    sourceControls.classList.remove('hidden');
    return;
  }
  toggleSourceBtn.classList.remove('hidden');
  if (collapse) {
    sourceBar.classList.add('hidden');
    toggleSourceBtn.textContent = 'Load new';
    toggleSourceBtn.classList.remove('active');
  }
}

// YouTube controller
const yt = createYouTubeController(ytPlayerEl, (sec) => {
  if (!episodeIndex || episodeIndex.sentences.length === 0) return;
  const idx = findSentenceAtTime(episodeIndex.sentences, sec);
  if (idx >= 0 && idx !== activeCueIdx) {
    setActiveCue(idx, true);
  }
});

// Worker wiring
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

function requestDetail(entryId: number): Promise<EntryDetail | null> {
  if (!engineReady || entryId < 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = ++reqSeq;
    detailPromises.set(id, resolve);
    worker.postMessage({ type: 'detail', id, entryId });
  });
}

function requestAnalyzeOne(sentence: string): Promise<Breakdown[]> {
  const cached = sentenceBreakdownCache.get(sentence);
  if (cached) return Promise.resolve(cached);
  if (!engineReady || !sentence.trim()) return Promise.resolve([]);
  return new Promise((resolve) => {
    const id = ++reqSeq;
    analyzeOnePromises.set(id, (breakdowns) => {
      sentenceBreakdownCache.set(sentence, breakdowns);
      resolve(breakdowns);
    });
    worker.postMessage({ type: 'analyzeOne', id, sentence });
  });
}

function requestHanja(char: string): Promise<DictSummary[]> {
  const cached = hanjaCache.get(char);
  if (cached) return Promise.resolve(cached);
  if (!engineReady || !char) return Promise.resolve([]);
  return new Promise((resolve) => {
    const id = ++reqSeq;
    hanjaPromises.set(id, (entries) => {
      hanjaCache.set(char, entries);
      resolve(entries);
    });
    worker.postMessage({ type: 'hanja', id, char, limit: 15 });
  });
}

worker.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  if (msg.type === 'progress') {
    const pct = msg.total > 0 ? Math.min(100, Math.round((msg.loaded / msg.total) * 100)) : 0;
    progressBar.classList.remove('hidden');
    progressFill.style.width = `${pct}%`;
    progressText.textContent =
      msg.total > 0
        ? `${msg.stage} (${formatMB(msg.loaded)} / ${formatMB(msg.total)})`
        : msg.stage;
  } else if (msg.type === 'ready') {
    const _meta = msg.meta as EngineMeta;
    void _meta;
    engineReady = true;
    if (msg.translatorCached && !translatorCached) {
      translatorCached = true;
      updateTranslatorUi();
    }
    progressBar.classList.add('hidden');
    statusEl.classList.add('hidden');
    if (pendingSource) {
      const src = pendingSource;
      pendingSource = null;
      startAnalyze(src.title, src.sentences);
    }
  } else if (msg.type === 'analyzeProgress') {
    if (msg.id !== currentAnalyzeId) return;
    const pct = msg.total > 0 ? Math.round((msg.done / msg.total) * 100) : 0;
    progressBar.classList.remove('hidden');
    progressFill.style.width = `${pct}%`;
    progressText.textContent = `Analyzing subtitles… ${msg.done} / ${msg.total} lines`;
  } else if (msg.type === 'analyzed') {
    if (msg.id !== currentAnalyzeId) return;
    progressBar.classList.add('hidden');
    episodeIndex = msg.index as EpisodeIndex;
    lastAnalyzeMs = Number(msg.elapsedMs) || 0;
    wordByTerm = new Map(episodeIndex.words.map((w) => [w.term, w]));
    sentenceBreakdownCache.clear();
    activeCueIdx = 0;
    updateSourceBar(true);
    recomputeSheet(true);
    if (activeVideoId && activeTab === 'watch' && !yt.isLoaded()) {
      void mountYouTube(activeVideoId);
    }
  } else if (msg.type === 'analyzedOne') {
    const resolve = analyzeOnePromises.get(msg.id);
    if (resolve) {
      analyzeOnePromises.delete(msg.id);
      resolve(msg.breakdowns as Breakdown[]);
    }
  } else if (msg.type === 'normalized') {
    const terms = msg.terms as string[];
    const { all, added } = addKnownTerms(knownItems, terms);
    knownItems = all;
    knownAddStatus.textContent =
      added.length > 0 ? `Added: ${added.join(', ')}` : 'Already in your known list.';
    knownAddInput.value = '';
    onKnownChanged();
  } else if (msg.type === 'detail') {
    const resolve = detailPromises.get(msg.id);
    if (resolve) {
      detailPromises.delete(msg.id);
      resolve(msg.detail as EntryDetail | null);
    }
  } else if (msg.type === 'hanja') {
    const resolve = hanjaPromises.get(msg.id);
    if (resolve) {
      hanjaPromises.delete(msg.id);
      resolve(msg.entries as DictSummary[]);
    }
  } else if (msg.type === 'error') {
    progressBar.classList.add('hidden');
    const detailRes = detailPromises.get(msg.id);
    if (detailRes) {
      detailPromises.delete(msg.id);
      detailRes(null);
    }
    const oneRes = analyzeOnePromises.get(msg.id);
    if (oneRes) {
      analyzeOnePromises.delete(msg.id);
      oneRes([]);
    }
    const hanjaRes = hanjaPromises.get(msg.id);
    if (hanjaRes) {
      hanjaPromises.delete(msg.id);
      hanjaRes([]);
    }
    showError(`Engine error: ${msg.message}`);
  }
};

const isLocalOrigin =
  window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
let engineInitSent = false;

function startEngineWorker(kiwiUrl?: string): void {
  if (engineInitSent) return;
  engineInitSent = true;
  if (kiwiUrl) {
    // Keep shared josa-kiwid alive while Banchan is open; it auto-exits after idle once all apps close.
    window.setInterval(() => {
      fetch(`${kiwiUrl}/health`).catch(() => {});
    }, 10 * 60_000);
  }
  worker.postMessage({ type: 'init', josaBaseUrl: josaBaseUrl(), cache: !isLocalOrigin, kiwiUrl });
}

if (!isLocalOrigin) {
  startEngineWorker();
}

// Reusable Josa inspector instances (Watch tab + Words inline modal)
function unknownHighlightTerms(): Set<string> {
  const knownSet = knownTermSet(knownItems);
  const skip3 = optSkip3.checked;
  const unknown = new Set<string>();
  if (!episodeIndex) return unknown;
  for (const w of episodeIndex.words) {
    if (knownSet.has(w.term)) continue;
    if (skip3 && w.entryId >= 0 && w.level >= 3) continue;
    unknown.add(w.term);
  }
  return unknown;
}

function syncInspectorKnowButtons(): void {
  const knownSet = knownTermSet(knownItems);
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.inspector-know-btn')) {
    const term = btn.dataset.term;
    if (!term) continue;
    const isKnown = knownSet.has(term);
    btn.classList.toggle('is-known', isKnown);
    btn.textContent = isKnown ? 'Known ✓' : '✓ Know';
    btn.title = isKnown ? `Remove "${term}" from known list` : `Mark "${term}" as known`;
  }
}

function setTermKnown(term: string, known: boolean, preserveInspector = false): void {
  const currentlyKnown = hasKnownTerm(knownItems, term);
  if (known === currentlyKnown) return;
  if (known) {
    knownItems = addKnownTerms(knownItems, [term]).all;
  } else {
    knownItems = removeKnownTerm(knownItems, term);
  }
  onKnownChanged(preserveInspector);
}

function activeInspectorTerm(slot: HTMLElement): string | null {
  const focused = slot.querySelector<HTMLButtonElement>(
    '.piece-row.is-selected .inspector-know-btn, .piece-row.is-focused .inspector-know-btn, .pattern-row.is-selected .inspector-know-btn',
  );
  const btn = focused ?? slot.querySelector<HTMLButtonElement>('.inspector-know-btn');
  return btn?.dataset.term ?? null;
}

function makeKnownToggleButton(term: string): HTMLButtonElement {
  const isKnown = hasKnownTerm(knownItems, term);
  const btn = el(
    'button',
    isKnown ? 'inspector-know-btn is-known' : 'inspector-know-btn',
    isKnown ? 'Known ✓' : '✓ Know',
  );
  btn.type = 'button';
  btn.dataset.term = term;
  btn.title = isKnown ? `Remove "${term}" from known list` : `Mark "${term}" as known`;
  btn.onclick = (e) => {
    e.stopPropagation();
    setTermKnown(term, !hasKnownTerm(knownItems, term), true);
  };
  return btn;
}

function renderPieceAction(piece: Piece): HTMLElement | null {
  if (!CONTENT_TAGS.has(piece.tag) || piece.isGrammar || !piece.term) return null;
  return makeKnownToggleButton(piece.term);
}

function renderPatternAction(pattern: MatchedPattern): HTMLElement | null {
  if (!pattern.term) return null;
  return makeKnownToggleButton(pattern.term);
}

const watchInspector = createSentenceInspector(watchLayout, {
  slots: {
    sentence: watchSentenceSlot,
    inspector: watchWordSlot,
  },
  loadDetail: async (entryId) => {
    void openEntryDetail(entryId, false);
    return null;
  },
  findByHanja: requestHanja,
  lang: 'en',
  autoSelectFirst: false,
  showLegend: true,
  showSplitBar: false,
  showPapago: false,
  showHint: false,
  onWordSelect: () => yt.pause(),
  onExampleClick: (ex) => void openSentenceModal(ex, 'Example sentence'),
  onTtsError: showError,
  renderPieceAction,
  renderPatternAction,
});

const modalInspector = createSentenceInspector(sentenceInspectorSlot, {
  loadDetail: async (entryId) => {
    void openEntryDetail(entryId, true);
    return null;
  },
  findByHanja: requestHanja,
  lang: 'en',
  autoSelectFirst: true,
  showLegend: true,
  showSplitBar: true,
  showPapago: true,
  showHint: false,
  onExampleClick: (ex) => void openSentenceModal(ex, 'Example sentence', 'push'),
  onTtsError: showError,
  renderPieceAction,
  renderPatternAction,
});

async function openSentenceModal(
  sentence: string,
  label = '',
  historyMode: 'reset' | 'push' | 'keep' = 'reset',
): Promise<void> {
  if (historyMode === 'push' && sentenceDialog.open && modalSentence) {
    modalStack.push({ kind: 'sentence', sentence: modalSentence, label: modalLabel });
  } else if (historyMode === 'reset') {
    modalStack = [];
  }
  const seq = ++modalRenderSeq;
  modalSentence = sentence;
  modalLabel = label || 'Sentence breakdown';
  sentenceDialogMeta.textContent = modalLabel;
  sentenceDialogBack.classList.toggle('hidden', modalStack.length === 0);
  sentenceDialogJosa.href = josaLink(sentence);
  if (detailDialog.open) detailDialog.close();
  if (!sentenceDialog.open) sentenceDialog.showModal();
  modalInspector.clear();
  const breakdowns = await requestAnalyzeOne(sentence);
  if (seq !== modalRenderSeq) return;
  modalBreakdowns = breakdowns;
  modalInspector.setSentence(sentence, breakdowns, { highlightTerms: unknownHighlightTerms() });
}

const TTS_VOICE_KEY = 'banchan-tts-voice-v1';
let selectedTtsVoice = '';
let ankiClient: AnkiClient | null = null;
let ankiConnected = false;
let ankiSettings: AnkiSettings = loadAnkiSettings();

// Lazy offline KO -> EN translator (Bergamot WASM in a separate worker)
let translatorWorker: Worker | null = null;
let translatorReady = false;
let translatorLoading = false;
let translatorCached = false;
let translatorStatusText = '';
let translatorInitPromise: Promise<boolean> | null = null;
const translationCache = new Map<string, string>();
const translatePromises = new Map<number, (text: string) => void>();

function updateTranslatorUi(): void {
  if (translatorReady) {
    helpTranslateStatus.textContent = 'Ready (offline)';
    helpTranslateBtn.classList.add('hidden');
    helpTranslateUnloadBtn.classList.remove('hidden');
  } else if (translatorLoading) {
    helpTranslateStatus.textContent = translatorStatusText || 'Loading translator…';
    helpTranslateBtn.disabled = true;
    helpTranslateBtn.classList.remove('hidden');
    helpTranslateUnloadBtn.classList.add('hidden');
  } else if (translatorCached) {
    helpTranslateStatus.textContent = 'Cached locally (loads on demand)';
    helpTranslateBtn.disabled = false;
    helpTranslateBtn.textContent = 'Load';
    helpTranslateBtn.classList.remove('hidden');
    helpTranslateUnloadBtn.classList.add('hidden');
  } else {
    helpTranslateStatus.textContent = translatorStatusText || 'Not downloaded (~48 MB)';
    helpTranslateBtn.disabled = false;
    helpTranslateBtn.textContent = 'Download';
    helpTranslateBtn.classList.remove('hidden');
    helpTranslateUnloadBtn.classList.add('hidden');
  }
  renderWatchTranslation();
}

function renderWatchTranslation(): void {
  const sent = episodeIndex?.sentences[activeCueIdx];
  if (!sent) {
    watchTranslationBox.classList.add('hidden');
    return;
  }
  watchTranslationBox.classList.remove('hidden');
  watchPapagoLink.href = `https://papago.naver.com/?sk=ko&tk=en&st=${encodeURIComponent(sent.text)}`;
  watchTranslationUnload.classList.toggle('hidden', !translatorWorker);

  const enSub = findTranslationAtRange(englishSentences, sent.startSec, sent.endSec);
  if (enSub) {
    watchTranslationSummary.textContent = 'Translation (EN subtitle)';
    watchTranslationText.textContent = enSub;
    watchTranslationText.classList.remove('hidden');
    watchTranslationNote.classList.add('hidden');
    watchTranslationStatus.classList.add('hidden');
    watchTranslationDl.classList.add('hidden');
    return;
  }

  watchTranslationSummary.textContent = 'Sentence translation';
  const cached = translationCache.get(sent.text.trim());
  if (cached !== undefined) {
    watchTranslationText.textContent = cached;
    watchTranslationText.classList.remove('hidden');
    watchTranslationNote.classList.remove('hidden');
    watchTranslationStatus.classList.add('hidden');
    watchTranslationDl.classList.add('hidden');
    return;
  }

  watchTranslationText.classList.add('hidden');
  watchTranslationNote.classList.add('hidden');
  if (translatorLoading) {
    watchTranslationStatus.textContent = translatorStatusText || 'Loading offline translator…';
    watchTranslationStatus.classList.remove('hidden');
    watchTranslationDl.classList.add('hidden');
  } else if (translatorReady) {
    watchTranslationStatus.textContent = 'Translating…';
    watchTranslationStatus.classList.remove('hidden');
    watchTranslationDl.classList.add('hidden');
  } else if (translatorCached) {
    watchTranslationStatus.textContent = 'Loading offline translator…';
    watchTranslationStatus.classList.remove('hidden');
    watchTranslationDl.classList.add('hidden');
  } else {
    watchTranslationStatus.textContent = translatorStatusText;
    watchTranslationStatus.classList.toggle('hidden', !translatorStatusText);
    watchTranslationDl.classList.remove('hidden');
  }
}

function ensureTranslator(): Promise<boolean> {
  if (translatorReady) return Promise.resolve(true);
  if (translatorInitPromise) return translatorInitPromise;

  translatorLoading = true;
  translatorStatusText = translatorCached
    ? 'Loading offline translator…'
    : 'Downloading translation model…';
  updateTranslatorUi();

  translatorInitPromise = new Promise<boolean>((resolve) => {
    const tw = new Worker(new URL('./translator-worker.ts', import.meta.url), { type: 'module' });
    translatorWorker = tw;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      translatorInitPromise = null;
      resolve(ok);
    };

    tw.onmessage = (ev: MessageEvent) => {
      if (tw !== translatorWorker) return;
      const msg = ev.data;
      if (msg.type === 'progress') {
        translatorStatusText =
          msg.total > 0
            ? `${msg.stage} (${formatMB(msg.loaded)} / ${formatMB(msg.total)})`
            : msg.stage;
        updateTranslatorUi();
      } else if (msg.type === 'ready') {
        translatorReady = true;
        translatorCached = true;
        translatorLoading = false;
        translatorStatusText = '';
        updateTranslatorUi();
        finish(true);
        if (watchTranslationBox.open) void translateCurrentWatchLine();
      } else if (msg.type === 'translated') {
        const tr = String(msg.translation ?? '').trim();
        if (tr) translationCache.set(String(msg.text ?? ''), tr);
        const cb = translatePromises.get(msg.id);
        if (cb) {
          translatePromises.delete(msg.id);
          cb(tr);
        }
        renderWatchTranslation();
      } else if (msg.type === 'error') {
        const cb = translatePromises.get(msg.id);
        if (cb) {
          translatePromises.delete(msg.id);
          cb('');
          return;
        }
        translatorLoading = false;
        if (!translatorReady) {
          tw.terminate();
          translatorWorker = null;
        }
        translatorStatusText = `Translation failed: ${msg.message}`;
        updateTranslatorUi();
        finish(false);
      }
    };

    const isLocalOrigin =
      window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    tw.postMessage({ type: 'init', baseUrl: josaBaseUrl(), cache: !isLocalOrigin });
  });

  return translatorInitPromise;
}

function unloadTranslator(): void {
  translatorWorker?.terminate();
  translatorWorker = null;
  translatorReady = false;
  translatorLoading = false;
  translatorStatusText = '';
  translatorInitPromise = null;
  for (const cb of translatePromises.values()) cb('');
  translatePromises.clear();
  updateTranslatorUi();
}

async function requestTranslate(sentence: string): Promise<string> {
  const clean = sentence.trim();
  if (!clean) return '';
  const hit = translationCache.get(clean);
  if (hit !== undefined) return hit;
  const ok = await ensureTranslator();
  if (!ok || !translatorWorker) return '';
  return new Promise<string>((resolve) => {
    const id = ++reqSeq;
    translatePromises.set(id, resolve);
    translatorWorker!.postMessage({ type: 'translate', id, text: clean });
  });
}

async function translateCurrentWatchLine(): Promise<void> {
  const sent = episodeIndex?.sentences[activeCueIdx];
  if (!sent) return;
  if (findTranslationAtRange(englishSentences, sent.startSec, sent.endSec)) return;
  if (translationCache.has(sent.text.trim())) {
    renderWatchTranslation();
    return;
  }
  await requestTranslate(sent.text);
}

function updateAnkiUiVisibility(): void {
  const hasWatchCue = Boolean(episodeIndex && episodeIndex.sentences.length > 0);
  watchAnkiBtn.classList.toggle('hidden', !ankiConnected || !hasWatchCue);
  reviewAnkiBtn.classList.toggle('hidden', !ankiConnected);
}

async function refreshAnkiConnection(): Promise<void> {
  if (!ankiClient) return;
  helpAnkiStatus.textContent = 'Checking AnkiConnect…';
  try {
    const ver = await ankiClient.version();
    const decks = await ankiClient.deckNames();
    ankiConnected = true;
    helpAnkiStatus.textContent = `Connected (AnkiConnect v${ver})`;
    const deckList = decks.includes(ankiSettings.deck)
      ? decks
      : [ankiSettings.deck, ...decks];
    helpAnkiDeck.replaceChildren(
      ...deckList.map((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        return opt;
      }),
    );
    helpAnkiDeck.value = ankiSettings.deck;
    helpAnkiType.value = ankiSettings.cardType;
    helpAnkiControls.classList.remove('hidden');
  } catch {
    ankiConnected = false;
    helpAnkiStatus.textContent = 'Not connected. Start Anki with AnkiConnect and click Reconnect.';
    helpAnkiControls.classList.add('hidden');
  }
  updateAnkiUiVisibility();
}

function buildSentenceContext(detail?: EntryDetail | null): {
  sentence: string;
  translation: string;
  sourceLabel: string;
  sourceUrl: string;
} {
  let sent: SubtitleSentence | undefined;
  if (activeTab === 'watch' && episodeIndex?.sentences[activeCueIdx]) {
    sent = episodeIndex.sentences[activeCueIdx];
  } else if (detail) {
    const stat = wordByTerm.get(detail.term);
    if (stat && episodeIndex?.sentences[stat.sentence]) {
      sent = episodeIndex.sentences[stat.sentence];
    }
  }
  if (sent) {
    const timeStr = formatTime(sent.time);
    const sourceLabel = episodeTitle ? `${episodeTitle} · ${timeStr}` : timeStr;
    const sourceUrl =
      activeVideoId && sent.startSec !== undefined
        ? `https://youtu.be/${activeVideoId}?t=${Math.floor(sent.startSec)}`
        : '';
    const translation = findTranslationAtRange(englishSentences, sent.startSec, sent.endSec);
    return { sentence: sent.text, translation, sourceLabel, sourceUrl };
  }
  const ex = detail?.senses.find((s) => s.examples.length > 0)?.examples[0]?.split(' / ')[0] ?? '';
  return { sentence: ex, translation: '', sourceLabel: episodeTitle, sourceUrl: '' };
}

async function sendCardToAnki(
  btn: HTMLButtonElement,
  cardType: AnkiCardType,
  detail: EntryDetail | null,
  meaningFallback = '',
): Promise<void> {
  if (!ankiClient || !ankiConnected) return;
  const ctx = buildSentenceContext(detail);
  if (cardType === 'sentence' && !ctx.sentence) return;
  if (cardType === 'word' && !detail) return;
  const orig = btn.textContent || '+ Anki';
  btn.disabled = true;
  btn.textContent = 'Adding…';
  try {
    let sentence = ctx.sentence;
    let breakdown = sentence ? ((await requestAnalyzeOne(sentence))[0] ?? null) : null;
    if (cardType === 'word' && detail && sentence) {
      const single = pickSentenceForTerm(sentence, detail.term, breakdown);
      if (single && single !== sentence) {
        sentence = single;
        breakdown = (await requestAnalyzeOne(sentence))[0] ?? null;
      }
    }
    let translation = ctx.translation;
    if (!translation && sentence && (translatorReady || translatorCached)) {
      translation = await requestTranslate(sentence);
    }
    const res = await ankiClient.addCard(cardType, ankiSettings.deck, {
      detail,
      meaning: meaningFallback,
      sentence,
      breakdown,
      translation,
      sourceLabel: ctx.sourceLabel,
      sourceUrl: ctx.sourceUrl,
      josaUrl: josaWebLink(sentence || detail?.term || ''),
      videoId: activeVideoId || undefined,
    });
    btn.textContent = res === 'duplicate' ? 'In Anki ✓' : 'Added ✓';
    btn.classList.add('is-known');
  } catch (err) {
    btn.disabled = false;
    btn.textContent = orig;
    showError(err instanceof Error ? `AnkiConnect: ${err.message}` : 'Failed to add Anki card.');
  }
}

function makeAnkiDetailButton(detail: EntryDetail): HTMLButtonElement {
  const btn = el('button', 'inspector-know-btn', '+ Anki');
  btn.type = 'button';
  btn.title = `Add ${ankiSettings.cardType} card to Anki (${ankiSettings.deck})`;
  btn.onclick = (e) => {
    e.stopPropagation();
    void sendCardToAnki(btn, ankiSettings.cardType, detail);
  };
  return btn;
}

interface DesktopSettings {
  schemaVersion?: number;
  voiceId?: string;
  useJosaApp?: boolean | null;
  ankiDeck?: string;
  ankiCardType?: string;
  checkUpdatesOnStartup?: boolean;
  lastUpdateCheckMs?: number;
  skippedVersion?: string;
}

interface UpdateCheckResponse {
  currentVersion?: string;
  latestVersion?: string | null;
  updateAvailable?: boolean;
  releaseUrl?: string | null;
  checked?: boolean;
  error?: string;
}

let isDesktopApp = false;

function patchDesktopSettings(patch: Partial<DesktopSettings>): void {
  if (!isDesktopApp) return;
  void fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).catch(() => {});
}

function enableNativeTts(
  voices: { id: string; label: string }[],
  diskVoiceId?: string,
  settingsExists?: boolean,
): void {
  const localSaved = localStorage.getItem(TTS_VOICE_KEY) || '';
  const preferred = settingsExists ? diskVoiceId || '' : diskVoiceId || localSaved;
  selectedTtsVoice = voices.some((v) => v.id === preferred) ? preferred : (voices[0]?.id ?? '');
  setCustomSpeaker((text, slow) => {
    void fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        slow,
        voice: selectedTtsVoice || undefined,
      }),
    }).catch(() => {});
    return true;
  });
  if (voices.length > 0) {
    helpTtsVoice.replaceChildren(
      ...voices.map((v) => {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = v.label;
        return opt;
      }),
    );
    helpTtsVoice.value = selectedTtsVoice;
    helpTtsVoiceWrap.classList.remove('hidden');
    helpTtsVoice.onchange = () => {
      selectedTtsVoice = helpTtsVoice.value;
      try {
        localStorage.setItem(TTS_VOICE_KEY, selectedTtsVoice);
      } catch {
        // ignore storage errors
      }
      patchDesktopSettings({ voiceId: selectedTtsVoice });
    };
    helpTtsTest.onclick = () => {
      speakKorean('안녕하세요. 한국어 발음 테스트입니다.', false);
    };
  }
}

function setupDesktopUpdates(appVersion: string, settings?: DesktopSettings): void {
  let skippedVersion = settings?.skippedVersion || '';
  let latestBannerVersion = '';

  updateCurrentVersion.textContent = appVersion ? `Installed: v${appVersion}` : '';
  updateAutoCheck.checked = Boolean(settings?.checkUpdatesOnStartup);

  updateAutoCheck.onchange = () => {
    patchDesktopSettings({ checkUpdatesOnStartup: updateAutoCheck.checked });
  };

  updatePillDismiss.onclick = () => {
    if (latestBannerVersion) {
      skippedVersion = latestBannerVersion;
      patchDesktopSettings({ skippedVersion });
    }
    updatePill.classList.add('hidden');
  };

  const renderUpdateStatus = (res: UpdateCheckResponse, manual: boolean) => {
    if (res.error) {
      if (manual) {
        updateStatus.textContent = res.error;
        updateStatus.classList.remove('hidden');
      }
      return;
    }
    if (res.updateAvailable && res.latestVersion && res.releaseUrl) {
      latestBannerVersion = res.latestVersion;
      updateStatus.replaceChildren(
        document.createTextNode(`Banchan v${res.latestVersion} is available — `),
      );
      const link = el('a', '', 'View release ↗');
      link.href = res.releaseUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      updateStatus.appendChild(link);
      updateStatus.classList.remove('hidden');

      if (manual || res.latestVersion !== skippedVersion) {
        updatePillLink.textContent = `Update v${res.latestVersion} ↗`;
        updatePillLink.href = res.releaseUrl;
        updatePill.classList.remove('hidden');
      }
    } else if (manual && res.checked) {
      updateStatus.textContent = `Up to date (v${res.currentVersion}).`;
      updateStatus.classList.remove('hidden');
    }
  };

  const runCheck = async (force: boolean) => {
    if (force) {
      updateCheckBtn.disabled = true;
      updateStatus.textContent = 'Checking GitHub Releases…';
      updateStatus.classList.remove('hidden');
    }
    try {
      const resp = await fetch('/api/update-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }),
      });
      const data = (await resp.json()) as UpdateCheckResponse;
      renderUpdateStatus(data, force);
    } catch (err) {
      if (force) {
        updateStatus.textContent =
          err instanceof Error ? err.message : 'Update check failed.';
        updateStatus.classList.remove('hidden');
      }
    } finally {
      if (force) updateCheckBtn.disabled = false;
    }
  };

  updateCheckBtn.onclick = () => {
    void runCheck(true);
  };

  if (settings?.checkUpdatesOnStartup) {
    void runCheck(false);
  }
}

async function detectCapabilities(): Promise<void> {
  let hasAnkiProxy = false;
  let kiwiUrl: string | undefined;
  try {
    const resp = await fetch('/api/capabilities');
    if (resp.ok) {
      const data = (await resp.json()) as {
        desktop?: boolean;
        appVersion?: string;
        youtubeFetch?: boolean;
        knownFile?: boolean;
        videos?: boolean;
        ankiProxy?: boolean;
        nativeTts?: boolean;
        ttsVoices?: { id: string; label: string }[];
        translatorCached?: boolean;
        josaApp?: boolean;
        kiwiUrl?: string | null;
        settings?: DesktopSettings;
        settingsExists?: boolean;
      };
      isDesktopApp = Boolean(data.desktop);
      canFetchYoutube = Boolean(data.youtubeFetch);
      hasDesktopVideos = Boolean(data.videos);
      hasAnkiProxy = Boolean(data.ankiProxy);
      if (isDesktopApp) {
        document.querySelectorAll('.web-only').forEach((n) => n.classList.add('hidden'));
        document.querySelectorAll('.desktop-only').forEach((n) => n.classList.remove('hidden'));
      }
      if (typeof data.kiwiUrl === 'string' && data.kiwiUrl) {
        kiwiUrl = data.kiwiUrl;
      }
      if (data.translatorCached) {
        translatorCached = true;
      }
      const disk = data.settings;
      if (isDesktopApp && data.settingsExists && disk) {
        if (disk.ankiDeck || disk.ankiCardType) {
          ankiSettings = {
            deck: disk.ankiDeck?.trim() || ankiSettings.deck,
            cardType: disk.ankiCardType === 'sentence' ? 'sentence' : 'word',
          };
          saveAnkiSettings(ankiSettings);
        }
      }
      if (data.josaApp) {
        const localPref = localStorage.getItem(JOSA_APP_KEY);
        if (isDesktopApp && data.settingsExists && typeof disk?.useJosaApp === 'boolean') {
          useJosaApp = disk.useJosaApp;
        } else {
          useJosaApp = localPref === null ? true : localPref === '1';
        }
        helpJosaApp.checked = useJosaApp;
        helpJosaAppWrap.classList.remove('hidden');
      }
      if (data.nativeTts) {
        enableNativeTts(data.ttsVoices ?? [], disk?.voiceId, data.settingsExists);
      }
      if (isDesktopApp) {
        if (!data.settingsExists) {
          patchDesktopSettings({
            voiceId: selectedTtsVoice,
            useJosaApp: data.josaApp ? useJosaApp : undefined,
            ankiDeck: ankiSettings.deck,
            ankiCardType: ankiSettings.cardType,
          });
        }
        setupDesktopUpdates(data.appVersion || '', disk);
      }
      if (data.knownFile) {
        knownItems = await enableKnownFileSync();
        knownStorageNote.textContent = "Saved in the app's data folder (banchan-known.json), sorted by most recent first.";
        onKnownChanged(false, false);
      }
    }
  } catch {
    canFetchYoutube = false;
  }
  startEngineWorker(kiwiUrl);
  updateTranslatorUi();
  ankiClient = new AnkiClient(hasAnkiProxy ? '/api/anki' : 'http://127.0.0.1:8765');
  void refreshAnkiConnection();
  ytHint.textContent = canFetchYoutube
    ? 'Local yt-dlp detected: pasting a YouTube URL fetches Korean captions automatically.'
    : 'Fetches Korean captions via public Invidious (best-effort), or paste YouTube\'s "Show transcript" text.';

  const initialV = new URLSearchParams(window.location.search).get('v');
  if (initialV) {
    const vid = parseYouTubeId(initialV);
    if (vid) {
      setTab('watch');
      ytUrlInput.value = `https://www.youtube.com/watch?v=${vid}`;
      void handleYouTubeSubmit(vid);
      return;
    }
  }
  if (activeTab === 'videos') {
    void refreshVideos();
  }
}

void detectCapabilities();

function setTab(tab: Tab): void {
  activeTab = tab;
  const map = {
    watch: [tabWatch, viewWatch],
    words: [tabWords, viewWords],
    review: [tabReview, viewReview],
    known: [tabKnown, viewKnown],
    videos: [tabVideos, viewVideos],
  } as const;
  for (const [k, [btn, view]] of Object.entries(map)) {
    const active = k === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    view.classList.toggle('hidden', !active);
  }
  if (tab === 'watch') {
    updateWatchVisibility();
    void renderWatchCue();
    if (activeVideoId && !yt.isLoaded()) {
      void mountYouTube(activeVideoId);
    }
  }
  if (tab === 'review') renderReview();
  if (tab === 'known') renderKnownList();
  if (tab === 'videos') void refreshVideos();
}

async function mountYouTube(videoId: string, startSec = 0): Promise<void> {
  activeVideoId = videoId;
  ytPlaceholder.classList.add('hidden');
  updateWatchVisibility();
  try {
    await yt.load(videoId, startSec);
    if (episodeIndex) {
      const sent = episodeIndex.sentences[activeCueIdx];
      watchReplayBtn.disabled = !yt.isLoaded() || sent?.startSec === undefined;
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
}

function linkYouTubeVideo(videoId: string): void {
  clearError();
  ytUrlInput.value = `https://www.youtube.com/watch?v=${videoId}`;
  ytLinkInput.value = '';
  const startSec = episodeIndex?.sentences[activeCueIdx]?.startSec ?? 0;
  setTab('watch');
  updateSourceBar(true);
  if (!hasDesktopVideos && lastRawSource) {
    void saveWebVideo({ videoId, ...lastRawSource });
  }
  void mountYouTube(videoId, startSec);
}

async function handleYouTubeSubmit(videoId: string): Promise<void> {
  clearError();
  activeVideoId = videoId;
  updateWatchVisibility();

  ytLoadBtn.disabled = true;
  ytLoadBtn.textContent = 'Fetching…';
  try {
    if (canFetchYoutube) {
      const resp = await fetch(`/api/youtube?v=${encodeURIComponent(videoId)}`);
      const data = (await resp.json()) as {
        videoId?: string;
        title?: string;
        srt?: string;
        enSrt?: string;
        auto?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.srt) {
        throw new Error(data.error || 'Failed to fetch YouTube subtitles.');
      }
      const label = data.auto ? `${data.title || videoId} (auto)` : data.title || videoId;
      loadSource(data.srt, `youtube-${videoId}.ko.srt`, label, data.enSrt, Boolean(data.auto));
    } else {
      const fetched = await fetchYouTubeCaptionsViaInvidious(videoId);
      const label = fetched.auto ? `${fetched.title} (auto)` : fetched.title;
      loadSource(fetched.vtt, `youtube-${videoId}.ko.vtt`, label, fetched.enVtt, fetched.auto);
    }
    if (activeTab === 'watch') {
      void mountYouTube(videoId);
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    showError(
      canFetchYoutube
        ? reason
        : `${reason} Video is loaded in Watch mode — paste YouTube's "Show transcript" text or drop an .srt file.`,
    );
    if (!canFetchYoutube) {
      setTab('watch');
      void mountYouTube(videoId);
    }
  } finally {
    ytLoadBtn.disabled = false;
    ytLoadBtn.textContent = 'Load YouTube';
  }
}

function loadSource(rawText: string, filename = '', customTitle = '', enRaw = '', auto = false): void {
  clearError();
  const sentences = parseSubtitles(rawText, filename);
  if (sentences.length === 0) {
    showError('No Korean lines found in that input.');
    return;
  }
  englishSentences = enRaw ? parseSubtitles(enRaw, 'en.vtt') : [];
  const title = customTitle.trim() || titleFromFilename(filename || 'Episode');
  const cleanTitle = title.replace(/\s*\(auto\)$/, '');
  lastRawSource = { srt: rawText, enSrt: enRaw, title: cleanTitle, auto };
  if (!hasDesktopVideos && activeVideoId) {
    void saveWebVideo({ videoId: activeVideoId, ...lastRawSource });
  }
  if (activeTab === 'videos') {
    setTab('watch');
  }
  if (!engineReady) {
    pendingSource = { title, sentences };
    statusEl.classList.remove('hidden');
    statusEl.textContent = `Loading… (${sentences.length} lines queued)`;
    return;
  }
  startAnalyze(title, sentences);
}

function startAnalyze(title: string, sentences: SubtitleSentence[]): void {
  episodeTitle = title;
  currentAnalyzeId = ++reqSeq;
  progressBar.classList.remove('hidden');
  progressFill.style.width = '5%';
  progressText.textContent = `Analyzing ${sentences.length} lines…`;
  worker.postMessage({ type: 'analyze', id: currentAnalyzeId, sentences });
}

function recomputeSheet(resetReview = false, preserveInspector = false): void {
  if (!episodeIndex) return;
  const knownSet = knownTermSet(knownItems);
  currentSheet = buildSheet(episodeIndex, knownSet, {
    size: Number(optSize.value) || 25,
    order: (optOrder.value as SortOrder) || 'appearance',
    skipLevel: optSkip3.checked ? 3 : 0,
  });

  if (resetReview) {
    reviewQueue = [...currentSheet.reviewQueue];
    reviewPos = 0;
    reviewHistory = [];
  } else {
    reviewQueue = reviewQueue.filter((w, idx) => idx < reviewPos || !knownSet.has(w.term));
  }

  updateBadges();
  renderSheet();
  updateWatchVisibility();
  renderWatchTranscript();
  if (preserveInspector) {
    const highlights = unknownHighlightTerms();
    syncInspectorKnowButtons();
    watchInspector.setHighlightTerms(highlights);
    if (sentenceDialog.open) modalInspector.setHighlightTerms(highlights);
  } else {
    if (activeTab === 'watch') void renderWatchCue();
    if (sentenceDialog.open && modalSentence && modalBreakdowns.length > 0) {
      modalInspector.setSentence(modalSentence, modalBreakdowns, {
        highlightTerms: unknownHighlightTerms(),
      });
    }
  }
  if (activeTab === 'review') renderReview();
}

function pushKnownToExtension(): void {
  if (!extensionSyncActive) return;
  window.postMessage({ type: 'banchan-ext-save', items: knownItems }, window.location.origin);
}

function onKnownChanged(preserveInspector = false, syncToExt = true): void {
  if (syncToExt) pushKnownToExtension();
  updateBadges();
  if (episodeIndex) recomputeSheet(false, preserveInspector);
  else if (preserveInspector) syncInspectorKnowButtons();
  if (activeTab === 'known') renderKnownList();
}

function updateBadges(): void {
  knownBadge.textContent = String(knownItems.length);
  const remaining = Math.max(0, reviewQueue.length - reviewPos);
  reviewBadge.textContent = String(remaining);
  reviewBadge.classList.toggle('hidden', !episodeIndex || remaining === 0);
}

function jumpToSentenceInWatch(sentenceIdx: number): void {
  if (!episodeIndex) return;
  const sent = episodeIndex.sentences[sentenceIdx];
  setTab('watch');
  setActiveCue(sentenceIdx, true);
  if (sent?.startSec !== undefined && activeVideoId) {
    if (yt.isLoaded()) {
      yt.seekTo(sent.startSec, true);
    } else {
      void mountYouTube(activeVideoId, sent.startSec);
    }
  }
}

function buildQuoteCell(
  sentences: SubtitleSentence[],
  sentenceIdx: number,
  start: number,
  end: number,
  width?: number,
): HTMLTableCellElement {
  const td = el('td', 'col-quote');
  const sent = sentences[sentenceIdx];
  if (!sent) return td;

  if (activeVideoId && sent.startSec !== undefined) {
    const jump = el('button', 'jump-time-btn', `▶ ${formatTime(sent.time)}`);
    jump.type = 'button';
    jump.title = 'Jump to this line in Watch tab';
    jump.onclick = () => jumpToSentenceInWatch(sentenceIdx);
    td.appendChild(jump);
  } else {
    td.appendChild(el('span', 'time', `${formatTime(sent.time)} `));
  }

  const btn = el('button', 'quote-btn');
  btn.type = 'button';
  btn.title = 'Inspect full sentence breakdown';
  btn.onclick = () => void openSentenceModal(sent.text, `${formatTime(sent.time)} · ${episodeTitle}`);

  const ex = excerpt(sent.text, start, end, width);
  if (ex.before) btn.append(document.createTextNode(ex.before));
  if (ex.word) btn.appendChild(el('mark', '', ex.word));
  if (ex.after) btn.append(document.createTextNode(ex.after));

  td.appendChild(btn);
  return td;
}

async function openEntryDetail(entryId: number, pushHistory = false): Promise<void> {
  const detail = await requestDetail(entryId);
  if (!detail) return;
  if (pushHistory) {
    if (sentenceDialog.open && modalSentence) {
      modalStack.push({ kind: 'sentence', sentence: modalSentence, label: modalLabel });
    } else if (detailDialog.open && activeDetailEntry && activeDetailEntry.id !== detail.id) {
      modalStack.push({ kind: 'detail', detail: activeDetailEntry });
    }
  } else {
    modalStack = [];
  }
  activeDetailEntry = detail;
  if (sentenceDialog.open) sentenceDialog.close();
  renderDetailDialog(detail);
}

function markOneKnown(term: string): void {
  const { all } = addKnownTerms(knownItems, [term]);
  knownItems = all;
  onKnownChanged();
}

function renderSheet(): void {
  if (!currentSheet) {
    wordsEmpty.classList.remove('hidden');
    sheetToolbar.classList.add('hidden');
    sheetDoc.classList.add('hidden');
    return;
  }

  wordsEmpty.classList.add('hidden');
  sheetToolbar.classList.remove('hidden');
  sheetDoc.classList.remove('hidden');

  const s = currentSheet;
  const pct =
    s.coverage.totalOccurrences > 0
      ? Math.round((s.coverage.coveredOccurrences / s.coverage.totalOccurrences) * 100)
      : 0;

  const frag = document.createDocumentFragment();
  frag.appendChild(el('h1', '', episodeTitle));
  frag.appendChild(
    el(
      'p',
      'meta',
      `${s.picked.length} of ${s.coverage.newWords} new words, ` +
        `${s.coverage.coveredOccurrences} of their ${s.coverage.totalOccurrences} occurrences (${pct}%)`,
    ),
  );

  if (s.coverage.allDictOccurrences > 0) {
    const banner = el('div', 'comp-banner');
    const textWrap = el('div');
    const before = s.coverage.comprehensionBefore;
    const after = s.coverage.comprehensionAfter;
    textWrap.innerHTML =
      after > before
        ? `Comprehension: <strong>${before}%</strong> → <strong>${after}%</strong> after these ${s.picked.length} words`
        : `Comprehension: <strong>${before}%</strong> of dictionary words known`;
    banner.appendChild(textWrap);

    const barWrap = el('div', 'comp-bar-wrap');
    const barKnown = el('div', 'comp-bar-known');
    barKnown.style.width = `${before}%`;
    const barGain = el('div', 'comp-bar-gain');
    barGain.style.width = `${Math.max(0, after - before)}%`;
    barWrap.append(barKnown, barGain);
    banner.appendChild(barWrap);
    frag.appendChild(banner);
  }

  // Main word table
  const table = el('table');
  const thead = el('thead');
  const headRow = el('tr');
  for (const label of ['', 'Word', 'Meaning', '', 'First seen', '']) {
    headRow.appendChild(el('th', '', label));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el('tbody');
  for (const w of s.picked) {
    const tr = el('tr');

    const tdLevel = el('td');
    tdLevel.appendChild(el('span', `level lv-${w.level}`, stars(w.level)));
    tr.appendChild(tdLevel);

    const tdWord = el('td', 'col-word');
    const ulCls = w.role ? ` word-ul-${w.role}` : '';
    const wordBtn = el('button', `word-btn${ulCls}`, w.term);
    wordBtn.type = 'button';
    wordBtn.title = `${w.pos || 'Word'} — open KRDict entry`;
    wordBtn.onclick = () => void openEntryDetail(w.entryId);
    tdWord.appendChild(wordBtn);
    if (w.hanja) {
      tdWord.append(document.createTextNode(' '), el('span', 'hanja', w.hanja));
    }
    tr.appendChild(tdWord);

    const tdMeaning = el('td', 'col-meaning');
    tdMeaning.appendChild(el('span', '', w.gloss));
    tr.appendChild(tdMeaning);

    const tdCount = el('td');
    tdCount.appendChild(el('span', 'count', `${w.count}x`));
    tr.appendChild(tdCount);

    tr.appendChild(buildQuoteCell(s.sentences, w.sentence, w.start, w.end));

    const tdAct = el('td', 'col-action');
    const knowBtn = el('button', 'know-btn', '✓');
    knowBtn.type = 'button';
    knowBtn.title = `Mark "${w.term}" as known`;
    knowBtn.onclick = () => markOneKnown(w.term);
    tdAct.appendChild(knowBtn);
    tr.appendChild(tdAct);

    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  frag.appendChild(table);

  // Good lines
  if (s.goodLines.length > 0) {
    frag.appendChild(el('h2', '', 'Good lines'));
    const glTable = el('table');
    const glBody = el('tbody');
    for (const line of s.goodLines) {
      const tr = el('tr');
      tr.appendChild(buildQuoteCell(s.sentences, line.sentence, line.start, line.end, GOOD_LINE_MAX));
      glBody.appendChild(tr);
    }
    glTable.appendChild(glBody);
    frag.appendChild(glTable);
  }

  // Grammar patterns
  if (s.patterns.length > 0) {
    frag.appendChild(el('h2', '', 'Grammar patterns'));
    const pTable = el('table');
    const pBody = el('tbody');
    for (const pat of s.patterns as PatternStat[]) {
      const tr = el('tr');
      const tdLevel = el('td');
      tdLevel.appendChild(el('span', `level lv-${pat.level}`, stars(pat.level)));
      tr.appendChild(tdLevel);

      const tdTerm = el('td', 'col-word');
      const btn = el('button', 'word-btn word-ul-ending', pat.term);
      btn.type = 'button';
      btn.onclick = () => void openEntryDetail(pat.entryId);
      tdTerm.appendChild(btn);
      tr.appendChild(tdTerm);

      tr.appendChild(el('td', 'col-meaning', pat.gloss));

      const tdCount = el('td');
      tdCount.appendChild(el('span', 'count', `${pat.count}x`));
      tr.appendChild(tdCount);

      tr.appendChild(buildQuoteCell(s.sentences, pat.sentence, pat.start, pat.end));

      const tdAct = el('td', 'col-action');
      const knowBtn = el('button', 'know-btn', '✓');
      knowBtn.type = 'button';
      knowBtn.title = `Mark "${pat.term}" as known`;
      knowBtn.onclick = () => markOneKnown(pat.term);
      tdAct.appendChild(knowBtn);
      tr.appendChild(tdAct);

      pBody.appendChild(tr);
    }
    pTable.appendChild(pBody);
    frag.appendChild(pTable);
  }

  // Not in KRDict
  if (s.noEntry.length > 0) {
    frag.appendChild(el('h2', '', 'Not in the dictionary'));
    const neTable = el('table');
    const neBody = el('tbody');
    for (const w of s.noEntry) {
      const tr = el('tr');
      const tdTerm = el('td', 'col-word');
      tdTerm.appendChild(el('span', 'word-plain', w.term));
      tr.appendChild(tdTerm);

      const tdCount = el('td');
      tdCount.appendChild(el('span', 'count', `${w.count}x`));
      tr.appendChild(tdCount);

      tr.appendChild(buildQuoteCell(s.sentences, w.sentence, w.start, w.end));

      const tdAct = el('td', 'col-action');
      const knowBtn = el('button', 'know-btn', '✓');
      knowBtn.type = 'button';
      knowBtn.title = `Mark "${w.term}" as known`;
      knowBtn.onclick = () => markOneKnown(w.term);
      tdAct.appendChild(knowBtn);
      tr.appendChild(tdAct);

      neBody.appendChild(tr);
    }
    neTable.appendChild(neBody);
    frag.appendChild(neTable);
  }

  const footer = el('footer');
  footer.innerHTML = CREDIT_HTML;
  frag.appendChild(footer);

  sheetDoc.replaceChildren(frag);
}

// WATCH TAB
function updateWatchVisibility(): void {
  const hasAnything = Boolean(episodeIndex || activeVideoId);
  watchEmpty.classList.toggle('hidden', hasAnything);
  watchLayout.classList.toggle('hidden', !hasAnything);
  ytPlaceholder.classList.toggle('hidden', Boolean(activeVideoId));
}

function setActiveCue(idx: number, scrollSidebar = false): void {
  if (!episodeIndex || episodeIndex.sentences.length === 0) return;
  const clamped = Math.max(0, Math.min(episodeIndex.sentences.length - 1, idx));
  const prevRow = transcriptRows[activeCueIdx];
  if (prevRow) prevRow.classList.remove('active');
  activeCueIdx = clamped;
  const nextRow = transcriptRows[activeCueIdx];
  if (nextRow) {
    nextRow.classList.add('active');
    if (scrollSidebar) {
      nextRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }
  void renderWatchCue();
}

function renderWatchTranscript(): void {
  transcriptRows = [];
  if (!episodeIndex) {
    watchTranscriptMeta.textContent = '';
    watchTranscript.replaceChildren();
    return;
  }
  const knownSet = knownTermSet(knownItems);
  const skip3 = optSkip3.checked;
  const timing = lastAnalyzeMs > 0 ? ` · ${lastAnalyzeMs}ms` : '';
  watchTranscriptMeta.textContent = `${episodeIndex.sentences.length} lines${timing}`;

  const frag = document.createDocumentFragment();
  episodeIndex.sentences.forEach((sent, idx) => {
    const row = el('button', idx === activeCueIdx ? 'transcript-row active' : 'transcript-row');
    row.type = 'button';
    row.appendChild(el('span', 'transcript-time', formatTime(sent.time)));
    row.appendChild(el('span', 'transcript-text', sent.text));

    let unknownCount = 0;
    for (const term of episodeIndex!.termsPerSentence[idx].keys()) {
      if (knownSet.has(term)) continue;
      const stat = wordByTerm.get(term);
      if (skip3 && stat && stat.entryId >= 0 && stat.level >= 3) continue;
      unknownCount += 1;
    }
    if (unknownCount > 0) {
      row.appendChild(el('span', 'transcript-unknown', `${unknownCount}`));
    }

    row.onclick = () => {
      setActiveCue(idx, false);
      if (sent.startSec !== undefined && yt.isLoaded()) {
        yt.seekTo(sent.startSec, true);
      }
    };
    transcriptRows.push(row);
    frag.appendChild(row);
  });
  watchTranscript.replaceChildren(frag);
}

async function renderWatchCue(): Promise<void> {
  const seq = ++watchRenderSeq;
  if (!episodeIndex || episodeIndex.sentences.length === 0) {
    watchCueTime.textContent = '';
    watchCueEmpty.textContent = activeVideoId
      ? 'Drop a subtitle file or paste YouTube\'s transcript above to see synced Korean lines here.'
      : '';
    watchCueEmpty.classList.toggle('hidden', !activeVideoId);
    watchInspector.clear();
    watchJosaLink.classList.add('hidden');
    watchTranslationBox.open = false;
    watchTranslationBox.classList.add('hidden');
    watchAnkiBtn.classList.add('hidden');
    watchPrevBtn.disabled = true;
    watchNextBtn.disabled = true;
    watchReplayBtn.disabled = true;
    return;
  }

  watchCueEmpty.classList.add('hidden');
  const sent = episodeIndex.sentences[activeCueIdx];
  watchCueTime.textContent = `${formatTime(sent.time)} · ${activeCueIdx + 1} / ${episodeIndex.sentences.length}`;
  watchPrevBtn.disabled = activeCueIdx <= 0;
  watchNextBtn.disabled = activeCueIdx >= episodeIndex.sentences.length - 1;
  watchReplayBtn.disabled = !yt.isLoaded() || sent.startSec === undefined;
  watchJosaLink.href = josaLink(sent.text);
  watchJosaLink.classList.remove('hidden');
  watchAnkiBtn.disabled = false;
  watchAnkiBtn.textContent = '+ Anki';
  watchAnkiBtn.classList.remove('is-known');
  watchAnkiBtn.classList.toggle('hidden', !ankiConnected);

  watchTranslationBox.open = false;
  renderWatchTranslation();

  const breakdowns = await requestAnalyzeOne(sent.text);
  if (seq !== watchRenderSeq) return;
  watchInspector.setSentence(sent.text, breakdowns, {
    highlightTerms: unknownHighlightTerms(),
  });
}

function stepWatchCue(delta: -1 | 1): void {
  if (!episodeIndex) return;
  const next = Math.max(0, Math.min(episodeIndex.sentences.length - 1, activeCueIdx + delta));
  setActiveCue(next, true);
  const sent = episodeIndex.sentences[next];
  if (sent?.startSec !== undefined && yt.isLoaded()) {
    yt.seekTo(sent.startSec, true);
  }
}

function replayWatchCue(): void {
  if (!episodeIndex) return;
  const sent = episodeIndex.sentences[activeCueIdx];
  if (sent?.startSec !== undefined && yt.isLoaded()) {
    yt.seekTo(sent.startSec, true);
  }
}

// REVIEW SCREEN
function renderReview(): void {
  if (!episodeIndex || reviewQueue.length === 0) {
    reviewEmpty.classList.remove('hidden');
    reviewEmpty.innerHTML = episodeIndex
      ? 'No unknown words left in this episode.'
      : 'Load a video or subtitle file above to review its unknown words here.';
    reviewCard.classList.add('hidden');
    return;
  }

  if (reviewPos >= reviewQueue.length) {
    reviewEmpty.classList.remove('hidden');
    reviewEmpty.innerHTML =
      'Done reviewing this episode! Switch to <strong>Words</strong> or <strong>Watch</strong> to see your updated list.';
    reviewCard.classList.add('hidden');
    return;
  }

  reviewEmpty.classList.add('hidden');
  reviewCard.classList.remove('hidden');

  const w = reviewQueue[reviewPos];
  reviewProgress.textContent = `${reviewPos + 1} / ${reviewQueue.length}`;
  reviewAnkiBtn.disabled = false;
  reviewAnkiBtn.textContent = '+ Anki';
  reviewAnkiBtn.classList.remove('is-known');
  reviewAnkiBtn.classList.toggle('hidden', !ankiConnected);
  reviewCount.textContent = `seen ${w.count}x`;

  reviewBadges.replaceChildren();
  if (w.pos) {
    const roleCls = w.role ? ` role-${w.role}` : '';
    reviewBadges.appendChild(el('span', `pos-pill${roleCls}`, w.pos));
  }
  if (w.level > 0) {
    reviewBadges.appendChild(el('span', `lv-pill lv-bg-${w.level}`, stars(w.level)));
  }

  reviewTerm.textContent = w.term;
  reviewTerm.className = w.role ? `review-term word-ul-${w.role}` : 'review-term';
  reviewTts.classList.toggle('hidden', !hasTts);
  reviewSpeakBtn.onclick = () => {
    if (!speakKorean(w.term, false)) showError('No Korean TTS voice available in this browser.');
  };
  reviewSpeakSlowBtn.onclick = () => {
    if (!speakKorean(w.term, true)) showError('No Korean TTS voice available in this browser.');
  };

  reviewHanja.textContent = w.hanja;
  reviewGloss.textContent = w.entryId >= 0 ? w.gloss : 'not in KRDict';

  const sent = episodeIndex.sentences[w.sentence];
  reviewQuote.replaceChildren();
  if (sent) {
    reviewQuote.appendChild(el('span', 'time', formatTime(sent.time)));
    const ex = excerpt(sent.text, w.start, w.end, 60);
    if (ex.before) reviewQuote.append(document.createTextNode(ex.before));
    if (ex.word) reviewQuote.appendChild(el('mark', '', ex.word));
    if (ex.after) reviewQuote.append(document.createTextNode(ex.after));
  }

  reviewBackBtn.disabled = reviewHistory.length === 0;
}

function reviewMarkKnown(): void {
  if (reviewPos >= reviewQueue.length) return;
  const w = reviewQueue[reviewPos];
  reviewHistory.push({ word: w, markedKnown: true });
  reviewPos += 1;
  const { all } = addKnownTerms(knownItems, [w.term]);
  knownItems = all;
  pushKnownToExtension();
  recomputeSheet(false);
  renderReview();
}

function reviewMarkUnknown(): void {
  if (reviewPos >= reviewQueue.length) return;
  const w = reviewQueue[reviewPos];
  reviewHistory.push({ word: w, markedKnown: false });
  reviewPos += 1;
  updateBadges();
  renderReview();
}

function reviewBack(): void {
  const prev = reviewHistory.pop();
  if (!prev) return;
  reviewPos = Math.max(0, reviewPos - 1);
  if (prev.markedKnown) {
    knownItems = removeKnownTerm(knownItems, prev.word.term);
    pushKnownToExtension();
    recomputeSheet(false);
  }
  renderReview();
}

function formatKnownDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(
    [],
    sameYear
      ? { month: 'short', day: 'numeric' }
      : { year: 'numeric', month: 'short', day: 'numeric' },
  );
}

// KNOWN LIST
function renderKnownList(): void {
  const q = knownFilter.value.trim().toLowerCase();
  setStarredFilterBtn(knownStarredBtn, knownStarredOnly, knownItems.filter((item) => item.starred).length);

  const filtered = knownItems.filter((item) => {
    if (knownStarredOnly && !item.starred) return false;
    if (q && !item.term.toLowerCase().includes(q)) return false;
    return true;
  });

  knownSummary.textContent =
    q || knownStarredOnly
      ? `${filtered.length} of ${knownItems.length} words`
      : `${knownItems.length} known words`;

  const frag = document.createDocumentFragment();
  for (const item of filtered) {
    const row = starredRow(
      item.starred,
      el('span', 'known-term', item.term),
      formatKnownDate(item.date),
      new Date(item.date).toLocaleString(),
      `Remove ${item.term}`,
    );
    row.star.onclick = () => {
      knownItems = toggleKnownStar(knownItems, item.term);
      pushKnownToExtension();
      renderKnownList();
    };
    row.remove.onclick = () => {
      knownItems = removeKnownTerm(knownItems, item.term);
      onKnownChanged();
    };
    frag.appendChild(row.row);
  }
  if (filtered.length === 0) {
    const emptyMsg = knownStarredOnly
      ? 'No starred known words yet.'
      : knownItems.length
        ? 'No matches.'
        : 'No known words yet.';
    frag.appendChild(el('span', 'muted small', emptyMsg));
  }
  knownList.replaceChildren(frag);
}

async function refreshVideos(): Promise<void> {
  if (hasDesktopVideos) {
    const resp = await fetch('/api/videos');
    savedVideos = resp.ok ? ((await resp.json()) as SavedVideo[]) : [];
  } else {
    savedVideos = await listWebVideos();
  }
  renderVideoList();
}

async function openSavedWebVideo(videoId: string): Promise<void> {
  const saved = await getWebVideo(videoId);
  if (!saved) {
    void handleYouTubeSubmit(videoId);
    return;
  }
  activeVideoId = saved.videoId;
  const label = saved.auto ? `${saved.title} (auto)` : saved.title;
  loadSource(saved.srt, `youtube-${saved.videoId}.ko.vtt`, label, saved.enSrt ?? '', saved.auto);
  void mountYouTube(saved.videoId);
}

function renderVideoList(): void {
  const q = videosFilter.value.trim().toLowerCase();
  const starredCount = savedVideos.filter((v) => v.starred).length;
  setStarredFilterBtn(videosStarredBtn, videosStarredOnly, starredCount);
  videosClearBtn.disabled = starredCount === savedVideos.length;

  const filtered = savedVideos.filter(
    (v) => (!videosStarredOnly || v.starred) && (!q || v.title.toLowerCase().includes(q)),
  );
  videosSummary.textContent =
    q || videosStarredOnly
      ? `${filtered.length} of ${savedVideos.length} videos`
      : `${savedVideos.length} saved videos`;

  const frag = document.createDocumentFragment();
  for (const video of filtered) {
    const openBtn = el('button', 'video-open');
    openBtn.type = 'button';
    openBtn.title = `Load ${video.title}`;
    openBtn.onclick = () => {
      ytUrlInput.value = `https://www.youtube.com/watch?v=${video.videoId}`;
      setTab('watch');
      if (hasDesktopVideos) {
        void handleYouTubeSubmit(video.videoId);
      } else {
        void openSavedWebVideo(video.videoId);
      }
    };
    const thumb = el('img', 'video-thumb');
    thumb.src = hasDesktopVideos
      ? `/api/thumb?v=${video.videoId}`
      : `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`;
    thumb.alt = '';
    thumb.width = 64;
    thumb.height = 36;
    thumb.loading = 'lazy';
    thumb.onerror = () => thumb.classList.add('hidden');
    openBtn.append(thumb, el('span', 'video-title', video.title));
    const row = starredRow(
      video.starred,
      openBtn,
      `${video.auto ? 'auto · ' : ''}${formatKnownDate(new Date(video.openedMs).toISOString())}`,
      video.auto ? 'Korean auto-captions' : 'Uploader subtitles',
      `Delete saved subtitles of ${video.title}`,
    );
    row.star.onclick = async () => {
      video.starred = !video.starred;
      if (hasDesktopVideos) {
        await fetch(`/api/videos?v=${video.videoId}&starred=${video.starred ? 1 : 0}`, { method: 'POST' });
      } else {
        await starWebVideo(video.videoId, video.starred);
      }
      renderVideoList();
    };
    row.remove.onclick = async () => {
      if (hasDesktopVideos) {
        await fetch(`/api/videos?v=${video.videoId}`, { method: 'DELETE' });
      } else {
        await deleteWebVideo(video.videoId);
      }
      savedVideos = savedVideos.filter((v) => v !== video);
      renderVideoList();
    };
    frag.appendChild(row.row);
  }
  if (filtered.length === 0) {
    const emptyMsg = videosStarredOnly
      ? 'No starred videos yet.'
      : savedVideos.length
        ? 'No matches.'
        : 'No saved videos yet.';
    frag.appendChild(el('span', 'muted small', emptyMsg));
  }
  videosList.replaceChildren(frag);
}

/** Known and Videos list row: star, label, date, remove. */
function starredRow(starred: boolean, label: HTMLElement, date: string, dateTitle: string, removeTitle: string) {
  const row = el('div', 'known-row');
  const star = el('button', starred ? 'known-star-btn is-starred' : 'known-star-btn', starred ? '★' : '☆');
  star.type = 'button';
  star.title = starred ? 'Unstar' : 'Star';
  star.setAttribute('aria-label', `${star.title} ${label.textContent}`);
  const dateSpan = el('span', 'known-date', date);
  dateSpan.title = dateTitle;
  const remove = el('button', 'known-rm-btn', '✕');
  remove.type = 'button';
  remove.title = removeTitle;
  row.append(star, label, dateSpan, remove);
  return { row, star, remove };
}

function setStarredFilterBtn(btn: HTMLButtonElement, active: boolean, starredCount: number): void {
  btn.classList.toggle('active', active);
  btn.setAttribute('aria-pressed', String(active));
  btn.textContent = starredCount > 0 ? `★ Starred (${starredCount})` : '★ Starred';
}

function disarmVideosClear(): void {
  clearTimeout(videosClearArmTimer);
  videosClearArmTimer = 0;
  videosClearBtn.textContent = 'Delete unstarred';
}

function popModalHistory(): void {
  const prev = modalStack.pop();
  if (!prev) return;
  if (prev.kind === 'sentence') {
    void openSentenceModal(prev.sentence, prev.label, 'keep');
  } else {
    if (sentenceDialog.open) sentenceDialog.close();
    activeDetailEntry = prev.detail;
    renderDetailDialog(prev.detail);
  }
}

// DETAIL DIALOG (rendered directly by josa-inspector)
function renderDetailDialog(detail: EntryDetail | null): void {
  if (!detail) return;
  detailDialog.classList.add('detail-dialog-plain');
  renderEntryDetail(detailContent, detail, {
    lang: 'en',
    onClose: () => detailDialog.close(),
    onBack: modalStack.length > 0 ? popModalHistory : undefined,
    onSelectEntry: (id) => void openEntryDetail(id, true),
    findByHanja: requestHanja,
    onExampleClick: (ex) => {
      modalStack.push({ kind: 'detail', detail });
      void openSentenceModal(ex, `Example for ${detail.term}`, 'keep');
    },
    onTtsError: showError,
    headerAction: ankiConnected
      ? (() => {
          const wrap = el('span', 'detail-header-actions');
          wrap.append(makeAnkiDetailButton(detail), makeKnownToggleButton(detail.term));
          return wrap;
        })()
      : makeKnownToggleButton(detail.term),
  });
  if (!detailDialog.open) detailDialog.showModal();
}

// CROSS-WINDOW RECEIVER (YouTube extension subtitles + extension storage sync)
const ALLOWED_MESSAGE_ORIGIN = /^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be)$/;

window.addEventListener('message', (ev: MessageEvent) => {
  if (ev.origin !== window.location.origin && !ALLOWED_MESSAGE_ORIGIN.test(ev.origin)) return;
  const data = ev.data;
  if (!data || typeof data !== 'object') return;

  if (ev.origin === window.location.origin && data.type === 'banchan-ext-known' && Array.isArray(data.items)) {
    extensionSyncActive = true;
    knownStorageNote.textContent =
      'Synced with Banchan extension storage (survives clearing browsing data).';
    const incoming = (data.items as unknown[])
      .filter(
        (x): x is KnownWord =>
          Boolean(x) &&
          typeof x === 'object' &&
          typeof (x as KnownWord).term === 'string' &&
          typeof (x as KnownWord).date === 'string',
      )
      .map((x) => ({ term: x.term, date: x.date, starred: Boolean(x.starred) }));

    if (data.replace) {
      // Live update from another Banchan tab via chrome.storage.onChanged
      knownItems = sortKnown(incoming);
      saveKnown(knownItems);
      onKnownChanged(true, false);
    } else {
      // Initial handshake: merge extension backup with localStorage, then push back if local had extra
      const hadLocal = knownItems.length;
      const { all } = mergeKnownLists(knownItems, incoming);
      knownItems = all;
      if (hadLocal > 0 && JSON.stringify(all) !== JSON.stringify(incoming)) {
        pushKnownToExtension();
      }
      onKnownChanged(false, false);
    }
    return;
  }

  if (data.type !== 'banchan-subs' || typeof data.subtitles !== 'string') return;
  const vid = typeof data.videoId === 'string' ? parseYouTubeId(data.videoId) : null;
  if (vid) {
    activeVideoId = vid;
    ytUrlInput.value = `https://www.youtube.com/watch?v=${vid}`;
  }
  const filename = typeof data.filename === 'string' ? data.filename : 'youtube.ko.vtt';
  const title = typeof data.title === 'string' ? data.title : '';
  const enSubtitles = typeof data.enSubtitles === 'string' ? data.enSubtitles : '';
  const isAuto = Boolean(data.auto) || /\(auto\)$/.test(title);
  loadSource(data.subtitles, filename, title, enSubtitles, isAuto);
});

window.postMessage({ type: 'banchan-ext-hello' }, window.location.origin);

if (window.opener && window.opener !== window) {
  try {
    window.opener.postMessage({ type: 'banchan-ready' }, '*');
  } catch {
    // Ignore if opener is unreachable
  }
}

// EVENT LISTENERS
tabWatch.onclick = () => setTab('watch');
tabWords.onclick = () => setTab('words');
tabReview.onclick = () => setTab('review');
tabKnown.onclick = () => setTab('known');
tabVideos.onclick = () => setTab('videos');
videosFilter.oninput = renderVideoList;
videosStarredBtn.onclick = () => {
  videosStarredOnly = !videosStarredOnly;
  renderVideoList();
};
// Two-step confirm since native confirm() dialogs are unreliable in app webviews
videosClearBtn.onclick = async () => {
  if (!videosClearArmTimer) {
    const unstarred = savedVideos.filter((v) => !v.starred).length;
    videosClearBtn.textContent = `Delete ${unstarred} unstarred?`;
    videosClearArmTimer = window.setTimeout(disarmVideosClear, 3000);
    return;
  }
  disarmVideosClear();
  if (hasDesktopVideos) {
    await fetch('/api/videos', { method: 'DELETE' });
  } else {
    await deleteWebVideo();
  }
  await refreshVideos();
};

toggleSourceBtn.onclick = () => {
  const hidden = sourceBar.classList.toggle('hidden');
  toggleSourceBtn.textContent = hidden ? 'Load new' : 'Close';
  toggleSourceBtn.classList.toggle('active', !hidden);
};

pickFileBtn.onclick = () => fileInput.click();
fileInput.onchange = async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  loadSource(await file.text(), file.name);
  fileInput.value = '';
};

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('drag-over');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
dropzone.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (file) loadSource(await file.text(), file.name);
});

ytForm.onsubmit = (e) => {
  e.preventDefault();
  const vid = parseYouTubeId(ytUrlInput.value);
  if (!vid) {
    showError('Enter a valid YouTube URL or 11-character video ID.');
    return;
  }
  void handleYouTubeSubmit(vid);
};

ytLinkOnlyBtn.onclick = () => {
  const vid = parseYouTubeId(ytUrlInput.value);
  if (!vid) {
    showError('Enter a valid YouTube URL or 11-character video ID.');
    return;
  }
  linkYouTubeVideo(vid);
};

ytLinkForm.onsubmit = (e) => {
  e.preventDefault();
  const vid = parseYouTubeId(ytLinkInput.value);
  if (!vid) {
    showError('Enter a valid YouTube URL or 11-character video ID.');
    return;
  }
  linkYouTubeVideo(vid);
};

togglePasteBtn.onclick = () => {
  pastePanel.classList.toggle('hidden');
  if (!pastePanel.classList.contains('hidden')) pasteInput.focus();
};
pasteCancelBtn.onclick = () => pastePanel.classList.add('hidden');
pasteRunBtn.onclick = () => {
  const text = pasteInput.value.trim();
  if (!text) return;
  pastePanel.classList.add('hidden');
  loadSource(text, '', pasteTitle.value);
};

sampleBtn.onclick = () => loadSource(SAMPLE_SRT, 'sample-drama-ep01.ko.srt');

optOrder.onchange = () => recomputeSheet(false);
optSize.onchange = () => recomputeSheet(false);
optSkip3.onchange = () => recomputeSheet(false);

markSheetKnownBtn.onclick = () => {
  if (!currentSheet || currentSheet.picked.length === 0) return;
  const terms = currentSheet.picked.map((w) => w.term);
  const { all } = addKnownTerms(knownItems, terms);
  knownItems = all;
  onKnownChanged();
};

watchPrevBtn.onclick = () => stepWatchCue(-1);
watchNextBtn.onclick = () => stepWatchCue(1);
watchReplayBtn.onclick = () => replayWatchCue();
watchTranslationDl.onclick = () => void ensureTranslator();
watchTranslationUnload.onclick = unloadTranslator;
watchTranslationBox.addEventListener('toggle', () => {
  if (!watchTranslationBox.open) return;
  const sent = episodeIndex?.sentences[activeCueIdx];
  if (!sent) return;
  if (findTranslationAtRange(englishSentences, sent.startSec, sent.endSec)) {
    renderWatchTranslation();
    return;
  }
  if (translationCache.has(sent.text.trim())) {
    renderWatchTranslation();
  } else if (translatorReady || translatorCached) {
    void translateCurrentWatchLine();
  } else {
    renderWatchTranslation();
  }
});
watchAnkiBtn.onclick = () => void sendCardToAnki(watchAnkiBtn, 'sentence', null);
reviewAnkiBtn.onclick = async () => {
  const w = reviewQueue[reviewPos];
  if (!w) return;
  const detail = w.entryId >= 0 ? await requestDetail(w.entryId) : null;
  void sendCardToAnki(reviewAnkiBtn, ankiSettings.cardType, detail, w.gloss);
};

reviewKnownBtn.onclick = reviewMarkKnown;
reviewUnknownBtn.onclick = reviewMarkUnknown;
reviewBackBtn.onclick = reviewBack;

document.addEventListener('keydown', (e) => {
  if (helpDialog.open || settingsDialog.open) return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  if (detailDialog.open) {
    if (activeDetailEntry && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      setTermKnown(activeDetailEntry.term, true, true);
    } else if (activeDetailEntry && (e.key === 'u' || e.key === 'U')) {
      e.preventDefault();
      setTermKnown(activeDetailEntry.term, false, true);
    }
    return;
  }

  if (sentenceDialog.open) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      modalInspector.stepWord(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      modalInspector.stepWord(1);
    } else if (e.shiftKey && e.key === 'ArrowUp') {
      e.preventDefault();
      modalInspector.stepEntry(-1);
    } else if (e.shiftKey && e.key === 'ArrowDown') {
      e.preventDefault();
      modalInspector.stepEntry(1);
    } else if (e.key === 'Enter') {
      if (modalInspector.stepEntry(1)) e.preventDefault();
    } else if (e.key === 'k' || e.key === 'K') {
      const term = activeInspectorTerm(sentenceInspectorSlot);
      if (term) {
        e.preventDefault();
        setTermKnown(term, true, true);
      }
    } else if (e.key === 'u' || e.key === 'U') {
      const term = activeInspectorTerm(sentenceInspectorSlot);
      if (term) {
        e.preventDefault();
        setTermKnown(term, false, true);
      }
    } else if (e.key === 'Escape' && modalInspector.closeDetail()) {
      e.preventDefault();
    }
    return;
  }

  if (activeTab === 'review') {
    if (e.key === 'k' || e.key === 'K') reviewMarkKnown();
    else if (e.key === 'u' || e.key === 'U') reviewMarkUnknown();
    else if (e.key === 'b' || e.key === 'B') reviewBack();
  } else if (activeTab === 'watch') {
    if (e.key === ' ') {
      e.preventDefault();
      yt.togglePlay();
    } else if (e.key === 'r' || e.key === 'R') {
      replayWatchCue();
    } else if (e.key === 't' || e.key === 'T') {
      if (!watchTranslationBox.classList.contains('hidden')) {
        e.preventDefault();
        watchTranslationBox.open = !watchTranslationBox.open;
      }
    } else if (e.key === 'k' || e.key === 'K') {
      const term = activeInspectorTerm(watchWordSlot);
      if (term) {
        e.preventDefault();
        setTermKnown(term, true, true);
      }
    } else if (e.key === 'u' || e.key === 'U') {
      const term = activeInspectorTerm(watchWordSlot);
      if (term) {
        e.preventDefault();
        setTermKnown(term, false, true);
      }
    } else if (e.key === 'Escape') {
      if (watchInspector.closeDetail()) e.preventDefault();
    } else if (e.shiftKey && e.key === 'ArrowUp') {
      e.preventDefault();
      watchInspector.stepEntry(-1);
    } else if (e.shiftKey && e.key === 'ArrowDown') {
      e.preventDefault();
      watchInspector.stepEntry(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      yt.pause();
      watchInspector.stepWord(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      yt.pause();
      watchInspector.stepWord(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepWatchCue(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepWatchCue(1);
    } else if (e.key === 'Enter') {
      if (watchInspector.stepEntry(1)) e.preventDefault();
    }
  }
});

knownAddForm.onsubmit = (e) => {
  e.preventDefault();
  const raw = knownAddInput.value
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (raw.length === 0) return;
  if (engineReady) {
    knownAddStatus.textContent = 'Normalizing…';
    worker.postMessage({ type: 'normalize', id: ++reqSeq, words: raw });
  } else {
    const { all, added } = addKnownTerms(knownItems, raw);
    knownItems = all;
    knownAddStatus.textContent = added.length ? `Added as typed: ${added.join(', ')}` : 'Already known.';
    knownAddInput.value = '';
    onKnownChanged();
  }
};

knownFilter.oninput = renderKnownList;
knownStarredBtn.onclick = () => {
  knownStarredOnly = !knownStarredOnly;
  renderKnownList();
};

knownImportBtn.onclick = () => knownImportInput.click();
knownImportInput.onchange = async () => {
  const file = knownImportInput.files?.[0];
  if (!file) return;
  try {
    const incoming = parseKnownJson(await file.text());
    const { all, added } = mergeKnownLists(knownItems, incoming);
    knownItems = all;
    knownAddStatus.textContent = `Imported ${added} new words (${incoming.length} in file).`;
    onKnownChanged();
  } catch (err) {
    showError(err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON file.');
  } finally {
    knownImportInput.value = '';
  }
};

knownExportBtn.onclick = () => {
  const blob = new Blob([formatKnownJson(knownItems)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'banchan-known.json';
  a.click();
  URL.revokeObjectURL(url);
};

function clearModalStackIfIdle(): void {
  if (!detailDialog.open && !sentenceDialog.open) {
    modalStack = [];
    activeDetailEntry = null;
    sentenceDialogBack.classList.add('hidden');
  }
}

detailDialog.addEventListener('close', clearModalStackIfIdle);
detailDialog.addEventListener('click', (e) => {
  if (e.target === detailDialog) detailDialog.close();
});

sentenceDialogBack.onclick = popModalHistory;
sentenceDialogClose.onclick = () => sentenceDialog.close();
sentenceDialog.addEventListener('close', clearModalStackIfIdle);
sentenceDialog.addEventListener('click', (e) => {
  if (e.target === sentenceDialog) sentenceDialog.close();
});

settingsBtn.onclick = () => settingsDialog.showModal();
settingsCloseBtn.onclick = () => settingsDialog.close();
settingsDialog.addEventListener('click', (e) => {
  if (e.target === settingsDialog) settingsDialog.close();
});

helpBtn.onclick = () => helpDialog.showModal();
helpCloseBtn.onclick = () => helpDialog.close();
helpTranslateBtn.onclick = () => void ensureTranslator();
helpTranslateUnloadBtn.onclick = unloadTranslator;
helpJosaApp.onchange = () => {
  useJosaApp = helpJosaApp.checked;
  try {
    localStorage.setItem(JOSA_APP_KEY, useJosaApp ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  patchDesktopSettings({ useJosaApp });
  const sent = episodeIndex?.sentences[activeCueIdx];
  if (sent) watchJosaLink.href = josaLink(sent.text);
};
helpAnkiRefresh.onclick = () => void refreshAnkiConnection();
helpAnkiDeck.onchange = () => {
  ankiSettings = { ...ankiSettings, deck: helpAnkiDeck.value };
  saveAnkiSettings(ankiSettings);
  patchDesktopSettings({ ankiDeck: ankiSettings.deck });
};
helpAnkiType.onchange = () => {
  ankiSettings = { ...ankiSettings, cardType: helpAnkiType.value === 'sentence' ? 'sentence' : 'word' };
  saveAnkiSettings(ankiSettings);
  patchDesktopSettings({ ankiCardType: ankiSettings.cardType });
};
helpDialog.addEventListener('click', (e) => {
  if (e.target === helpDialog) helpDialog.close();
});

updateBadges();
renderKnownList();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
