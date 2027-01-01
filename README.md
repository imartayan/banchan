# <img src="web/public/icon.svg" alt="Banchan" width="42" align="absmiddle"> Banchan

Offline Korean video and subtitle study web app, powered by [Kiwi](https://github.com/bab2min/Kiwi), [한국어기초사전 (KRDict)](https://krdict.korean.go.kr) and [Josa](https://github.com/imartayan/josa). *반찬* are the small side dishes served before and alongside a Korean meal.

- **Web:** [imartayan.github.io/banchan](https://imartayan.github.io/banchan/) (installable PWA, supports `?v=...` YouTube URL queries)
- **Desktop:** [Tauri](https://tauri.app) app on [GitHub Releases](https://github.com/imartayan/banchan/releases) (macOS, Windows, Linux) that keeps the model, dictionary, subtitles and known words on disk, and fetches YouTube captions with [yt-dlp](https://github.com/yt-dlp/yt-dlp) (unsigned; on macOS run `xattr -cr /Applications/Banchan.app` once)

Load a YouTube video, drop a subtitle file (`.srt`, `.vtt`, `.ass`) or paste a YouTube transcript to get:

- synced YouTube playback with live Josa sentence breakdowns: color-coded underlines for nouns, verbs, adjectives, particles and endings, soft highlights on words not yet in your known list, spoiler-free English subtitles or optional offline KO -> EN translation ([Firefox Translations](https://github.com/mozilla/firefox-translations-models) / Bergamot WASM, `t` to toggle) and [Papago](https://papago.naver.com) links
- tap-through to full KRDict entries (definitions, Hanja families, related words, pronunciation, level stars, conjugation tables and clickable example sentences)
- episode vocabulary list: top unknown words with comprehension estimate, "good lines" (sentences with a single unknown word), recurring grammar patterns and words not in KRDict
- quick keyboard review (`k` known, `u` don't know, `b` back) to triage unknown words most frequent first
- saved Videos list (on both web via `IndexedDB` and desktop on disk) with thumbnails, stars, filtering, one-click reload and deletion of unstarred ones
- local known-words list (`localStorage` on web, `banchan-known.json` on desktop) with stars, filtering, JSON export/import and automatic lemma normalization (`걱정돼` -> `걱정되다`)
- optional [Anki](https://apps.ankiweb.net/) export via [AnkiConnect](https://ankiweb.net/shared/info/2055492159) (Word and Sentence cards with Josa underlines, breakdown/conjugation hints, offline translation and timestamped YouTube links)
- shared browser cache with [Josa](https://github.com/imartayan/josa) on GitHub Pages, and on desktop shared on-disk models, native macOS voices, `josa://` deep links and shared native `josa-kiwid` daemon when [Josa](https://github.com/imartayan/josa) Desktop is installed

## Subtitles

- Paste a YouTube URL to fetch Korean captions via public [Invidious](https://invidious.io) instances (best-effort), or paste YouTube's built-in "Show transcript" panel (timestamps preserved) or drop an `.srt`/`.vtt`/`.ass` file.
- In local dev, pasting a YouTube URL fetches Korean and English captions automatically via [yt-dlp](https://github.com/yt-dlp/yt-dlp).
- The desktop app downloads the official standalone yt-dlp on first use, updates it on each launch, and caches every video's captions on disk.

## Build

Requires Node.js and a built [Josa](https://github.com/imartayan/josa) checkout at `../josa` (providing `josa-engine`, `josa-inspector`, and `/josa/{kiwi_model,data,wasm}/*` for local dev). Uses [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/), [kiwi-nlp](https://www.npmjs.com/package/kiwi-nlp) and [sql.js](https://github.com/sql-js/sql.js).

```bash
cd web
npm install
npm test
npm run typecheck
npm run dev
```

`npm run build` outputs a static site in `web/dist/` for GitHub Pages. To build without a sibling Josa checkout, place `josa-engine.{mjs,d.ts}` and `josa-inspector.{mjs,d.ts,css}` in `web/vendor/josa-engine/` (or set `JOSA_ENGINE_DIR`).

### Desktop app

Requires [Rust](https://www.rust-lang.org/tools/install) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/), plus `web/vendor/josa-engine/` as above.

```bash
cd desktop
npm --prefix ../web run build && cargo run   # dev build embedding web/dist
npx @tauri-apps/cli@2 build --bundles app    # target/release/bundle/macos/Banchan.app
```

The app serves the web UI on `http://127.0.0.1:41837` inside a native webview, so YouTube embeds work and storage survives browser cleanups. Data lives in the platform app data folder (`~/Library/Application Support/io.github.imartayan.banchan` on macOS): `josa/` (Kiwi model, KRDict DB, WASM and optional Bergamot translation model, downloaded once from Josa's GitHub Pages or reused from Josa Desktop), `subs/`, `yt-dlp_*` and `banchan-known.json`.

## License

Dictionary data is provided by the National Institute of Korean Language (국립국어원) under [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/). [Kiwi](https://github.com/bab2min/Kiwi) is licensed under Apache 2.0, and the code in this repository is under the MIT license.
