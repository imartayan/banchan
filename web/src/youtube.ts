interface YTPlayer {
  loadVideoById(videoId: string, startSeconds?: number): void;
  cueVideoById(videoId: string, startSeconds?: number): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  destroy(): void;
}

interface YTGlobal {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: () => void;
        onStateChange?: (ev: { data: number }) => void;
      };
    },
  ) => YTPlayer;
  PlayerState: { PLAYING: number; PAUSED: number; ENDED: number };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeApi(): Promise<YTGlobal> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube IFrame API failed to initialize'));
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => reject(new Error('Could not load YouTube player (offline?)'));
    document.head.appendChild(script);
  });
  return apiPromise;
}

export interface FetchedCaptions {
  title: string;
  vtt: string;
  enVtt?: string;
  auto: boolean;
}

let invidiousInstancesCache: string[] | null = null;

async function getInvidiousInstances(): Promise<string[]> {
  if (invidiousInstancesCache && invidiousInstancesCache.length > 0) {
    return invidiousInstancesCache;
  }
  const resp = await fetch('https://api.invidious.io/instances.json?sort_by=health', {
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) throw new Error('Could not reach Invidious instance directory.');
  const rows = (await resp.json()) as [string, { type?: string; api?: boolean; uri?: string }][];
  const apis = rows
    .filter((r) => r[1]?.type === 'https' && r[1]?.api && r[1]?.uri)
    .map((r) => r[1].uri!.replace(/\/$/, ''))
    .slice(0, 5);
  invidiousInstancesCache = apis;
  return apis;
}

export async function fetchYouTubeCaptionsViaInvidious(videoId: string): Promise<FetchedCaptions> {
  const instances = await getInvidiousInstances();
  if (instances.length === 0) {
    throw new Error('No public Invidious API instances are currently available.');
  }

  let lastErr = 'Could not fetch Korean captions from public Invidious instances.';
  for (const base of instances) {
    try {
      const capResp = await fetch(`${base}/api/v1/captions/${encodeURIComponent(videoId)}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!capResp.ok) continue;
      const data = (await capResp.json()) as {
        captions?: { label?: string; languageCode?: string; url?: string }[];
      };
      const koTracks = (data.captions ?? []).filter(
        (c) => c.url && (c.languageCode ?? '').toLowerCase().startsWith('ko'),
      );
      if (koTracks.length === 0) {
        lastErr = 'No Korean captions found for this YouTube video.';
        continue;
      }
      const uploader = koTracks.find((c) => !/auto/i.test(c.label ?? ''));
      const chosen = uploader ?? koTracks[0];
      const enTracks = (data.captions ?? []).filter(
        (c) => c.url && (c.languageCode ?? '').toLowerCase().startsWith('en'),
      );
      const chosenEn = enTracks.find((c) => !/auto/i.test(c.label ?? '')) ?? enTracks[0];

      const vttUrl = new URL(chosen.url!, base).href;
      const [vttResp, enVtt] = await Promise.all([
        fetch(vttUrl, { signal: AbortSignal.timeout(10000) }),
        chosenEn
          ? fetch(new URL(chosenEn.url!, base).href, { signal: AbortSignal.timeout(8000) })
              .then((r) => (r.ok ? r.text() : ''))
              .catch(() => '')
          : Promise.resolve(''),
      ]);
      if (!vttResp.ok) continue;
      const vtt = await vttResp.text();
      if (!vtt.trim()) continue;

      let title = `YouTube ${videoId}`;
      try {
        const metaResp = await fetch(
          `${base}/api/v1/videos/${encodeURIComponent(videoId)}?fields=title`,
          { signal: AbortSignal.timeout(4000) },
        );
        if (metaResp.ok) {
          const meta = (await metaResp.json()) as { title?: string };
          if (meta.title) title = meta.title;
        }
      } catch {
        // Title is optional
      }

      return { title, vtt, enVtt: enVtt.trim() || undefined, auto: !uploader };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(lastErr);
}

export interface YouTubeController {
  load(videoId: string, startSec?: number): Promise<void>;
  seekTo(sec: number, autoPlay?: boolean): void;
  pause(): void;
  togglePlay(): void;
  getCurrentTime(): number;
  isLoaded(): boolean;
  destroy(): void;
}

export function createYouTubeController(
  container: HTMLElement,
  onTimeUpdate: (sec: number) => void,
): YouTubeController {
  let player: YTPlayer | null = null;
  let ready = false;
  let playing = false;
  let currentId = '';
  let pollTimer: number | null = null;

  const stopPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    stopPolling();
    pollTimer = window.setInterval(() => {
      if (player && ready) {
        onTimeUpdate(player.getCurrentTime());
      }
    }, 200);
  };

  async function load(videoId: string, startSec = 0): Promise<void> {
    if (player && ready && videoId === currentId) {
      if (startSec > 0) player.seekTo(startSec, true);
      return;
    }
    const YT = await loadYouTubeApi();
    currentId = videoId;

    if (player && ready) {
      player.cueVideoById(videoId, startSec);
      return;
    }

    container.replaceChildren();
    const mount = document.createElement('div');
    container.appendChild(mount);

    await new Promise<void>((resolve) => {
      player = new YT.Player(mount, {
        videoId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          cc_load_policy: 0, // we render our own synced Korean subtitles
          start: Math.floor(startSec),
        },
        events: {
          onReady: () => {
            ready = true;
            resolve();
          },
          onStateChange: (ev) => {
            playing = ev.data === YT.PlayerState.PLAYING;
            if (playing) {
              startPolling();
            } else {
              stopPolling();
              if (player && ready) onTimeUpdate(player.getCurrentTime());
            }
          },
        },
      });
    });
  }

  return {
    load,
    seekTo(sec: number, autoPlay = true) {
      if (!player || !ready) return;
      player.seekTo(Math.max(0, sec), true);
      if (autoPlay) player.playVideo();
      onTimeUpdate(Math.max(0, sec));
    },
    pause() {
      if (player && ready) player.pauseVideo();
    },
    togglePlay() {
      if (!player || !ready) return;
      if (playing) player.pauseVideo();
      else player.playVideo();
    },
    getCurrentTime() {
      return player && ready ? player.getCurrentTime() : 0;
    },
    isLoaded() {
      return ready && currentId.length > 0;
    },
    destroy() {
      stopPolling();
      player?.destroy();
      player = null;
      ready = false;
      currentId = '';
    },
  };
}
