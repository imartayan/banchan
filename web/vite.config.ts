import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { defineConfig, type Plugin } from 'vite';

const execFileAsync = promisify(execFile);

const vendorDir = path.resolve(import.meta.dirname, 'vendor/josa-engine');
const siblingDir = path.resolve(import.meta.dirname, '../../josa/web/dist-engine');
const siblingPublic = path.resolve(import.meta.dirname, '../../josa/web/public');
const subsCacheDir = path.join(os.homedir(), '.cache', 'banchan', 'subs');

function resolveJosaFile(filename: string): string {
  if (process.env.JOSA_ENGINE_DIR) {
    return path.resolve(process.env.JOSA_ENGINE_DIR, filename);
  }
  const vendored = path.join(vendorDir, filename);
  if (fs.existsSync(vendored)) return vendored;
  return path.join(siblingDir, filename);
}

function resolveYtDlp(): string {
  if (process.env.YTDLP_BIN) return process.env.YTDLP_BIN;
  const localBin = path.join(os.homedir(), '.local', 'bin', 'yt-dlp');
  if (fs.existsSync(localBin)) return localBin;
  return 'yt-dlp';
}

const MIME: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.gz': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.dict': 'application/octet-stream',
  '.mdl': 'application/octet-stream',
  '.morph': 'application/octet-stream',
};

function sendJson(res: any, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(Buffer.byteLength(payload)));
  res.end(payload);
}

async function fetchYoutubeSubs(videoId: string): Promise<{
  videoId: string;
  title: string;
  srt: string;
  enSrt?: string;
  auto: boolean;
}> {
  fs.mkdirSync(subsCacheDir, { recursive: true });
  const uploaderPath = path.join(subsCacheDir, `youtube-${videoId}.ko.srt`);
  const autoPath = path.join(subsCacheDir, `youtube-${videoId}.auto.ko.srt`);
  const enPath = path.join(subsCacheDir, `youtube-${videoId}.en.srt`);
  const enCheckedPath = path.join(subsCacheDir, `youtube-${videoId}.en.checked`);
  const metaPath = path.join(subsCacheDir, `youtube-${videoId}.title.txt`);

  const ytDlp = resolveYtDlp();
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const readTitle = () =>
    fs.existsSync(metaPath) ? fs.readFileSync(metaPath, 'utf8').trim() : `YouTube ${videoId}`;
  const readEn = () => (fs.existsSync(enPath) ? fs.readFileSync(enPath, 'utf8') : undefined);

  // Backfill English subtitles once for videos cached before EN support was added
  async function ensureEnChecked() {
    if (fs.existsSync(enPath) || fs.existsSync(enCheckedPath)) return;
    const template = path.join(subsCacheDir, `youtube-${videoId}`);
    try {
      await execFileAsync(
        ytDlp,
        [
          '--skip-download',
          '--write-subs',
          '--sub-langs',
          'en',
          '--convert-subs',
          'srt',
          '-o',
          template,
          watchUrl,
        ],
        { timeout: 30_000 },
      );
    } catch {
      // Ignore if EN captions aren't available
    }
    fs.writeFileSync(enCheckedPath, '1', 'utf8');
  }

  if (fs.existsSync(uploaderPath)) {
    await ensureEnChecked();
    return {
      videoId,
      title: readTitle(),
      srt: fs.readFileSync(uploaderPath, 'utf8'),
      enSrt: readEn(),
      auto: false,
    };
  }
  if (fs.existsSync(autoPath)) {
    await ensureEnChecked();
    return {
      videoId,
      title: readTitle(),
      srt: fs.readFileSync(autoPath, 'utf8'),
      enSrt: readEn(),
      auto: true,
    };
  }

  for (const [flag, suffix, subLangs, isAuto] of [
    ['--write-subs', '', 'ko,en', false],
    ['--write-auto-subs', '.auto', 'ko', true],
  ] as const) {
    const template = path.join(subsCacheDir, `youtube-${videoId}${suffix}`);
    const { stdout } = await execFileAsync(
      ytDlp,
      [
        '--skip-download',
        '--no-simulate',
        '--print',
        'title',
        flag,
        '--sub-langs',
        subLangs,
        '--convert-subs',
        'srt',
        '-o',
        template,
        watchUrl,
      ],
      { timeout: 60_000 },
    );
    const title = stdout.trim().split('\n')[0] || `YouTube ${videoId}`;
    const outPath = `${template}.ko.srt`;
    if (fs.existsSync(outPath)) {
      fs.writeFileSync(metaPath, title, 'utf8');
      if (!isAuto) fs.writeFileSync(enCheckedPath, '1', 'utf8');
      else await ensureEnChecked();
      return {
        videoId,
        title,
        srt: fs.readFileSync(outPath, 'utf8'),
        enSrt: readEn(),
        auto: isAuto,
      };
    }
  }

  throw new Error('No Korean subtitles found for this YouTube video.');
}

/**
 * In local dev/preview:
 * 1. Serve `/josa/{kiwi_model,data,wasm}/*` from sibling `../josa/web/public/`
 * 2. Expose `/api/capabilities` and `/api/youtube?v=<id>` backed by local `yt-dlp`
 */
function localDevPlugin(): Plugin {
  const attach = (middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void }) => {
    middlewares.use(async (req, res, next) => {
      const rawUrl: string | undefined = req.url;
      if (!rawUrl) return next();

      if (rawUrl.startsWith('/api/capabilities')) {
        return sendJson(res, 200, { youtubeFetch: true });
      }

      if (rawUrl.startsWith('/api/youtube')) {
        try {
          const parsed = new URL(rawUrl, 'http://localhost');
          const videoId = parsed.searchParams.get('v') ?? '';
          if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
            return sendJson(res, 400, { error: 'Invalid YouTube video ID' });
          }
          const result = await fetchYoutubeSubs(videoId);
          return sendJson(res, 200, result);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return sendJson(res, 502, { error: msg });
        }
      }

      if (!rawUrl.startsWith('/josa/')) return next();
      const relPath = decodeURIComponent(rawUrl.split('?')[0].slice('/josa/'.length));
      if (relPath.includes('..')) return next();
      const filePath = path.join(siblingPublic, relPath);
      if (!filePath.startsWith(siblingPublic) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        return next();
      }
      const stat = fs.statSync(filePath);
      const ext = path.extname(filePath);
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
      res.setHeader('Content-Length', String(stat.size));
      fs.createReadStream(filePath).pipe(res);
    });
  };
  return {
    name: 'banchan-local-dev',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [localDevPlugin()],
  resolve: {
    alias: {
      'josa-engine': resolveJosaFile('josa-engine.mjs'),
      'josa-inspector/style.css': resolveJosaFile('josa-inspector.css'),
      'josa-inspector': resolveJosaFile('josa-inspector.mjs'),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(import.meta.dirname, '../..')],
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
});
