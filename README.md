# <img src="web/public/icon.svg" alt="Banchan" width="40" align="absmiddle"> Banchan

Offline Korean video and subtitle study app using [Kiwi](https://github.com/bab2min/Kiwi), [KRDict](https://krdict.korean.go.kr), and [Josa](https://github.com/imartayan/josa). *반찬* are the small side dishes served alongside a Korean meal.

## Install

| Platform | Where | Extras |
| --- | --- | --- |
| **Web** | [imartayan.github.io/banchan](https://imartayan.github.io/banchan/) | Installable offline PWA, `?v=...` links, drops `.srt`/`.vtt`/`.ass` or YouTube transcripts |
| **Desktop** | [GitHub Releases](https://github.com/imartayan/banchan/releases) (`.dmg`, `.deb`, `.rpm`, `.AppImage`, `.exe`) | [Tauri 2](https://v2.tauri.app/) app, automatic YouTube captions via [yt-dlp](https://github.com/yt-dlp/yt-dlp), on-disk storage, macOS voices, shared cache and `josa://` links with [Josa](https://github.com/imartayan/josa) Desktop |

Desktop builds are unsigned: on macOS run `xattr -cr /Applications/Banchan.app` once if Gatekeeper blocks launch.

## What it does

- Syncs YouTube playback with live [Josa](https://github.com/imartayan/josa) sentence breakdowns, color-coded grammar underlines, and highlights on words not yet in your known list.
- Shows spoiler-free English subtitles (`t` to toggle), optional offline KO->EN translation via [Firefox Translations / Bergamot](https://github.com/mozilla/translations), and [Papago](https://papago.naver.com) links.
- Opens full KRDict entries inline (meanings, level stars, Hanja, related words, conjugations, clickable examples) and speaks text offline via system TTS.
- Builds an episode vocabulary list (top unknown words, single-unknown "good lines", recurring grammar patterns) with quick keyboard review (`k` known, `u` don't know, `b` back).
- Keeps a local **Videos** history and **Known** word list with stars, filtering, lemma normalization (`걱정돼` -> `걱정되다`), and JSON export/import.
- Optional [Anki](https://apps.ankiweb.net/) export via [AnkiConnect](https://ankiweb.net/shared/info/2055492159) (Word and Sentence cards with Josa underlines, breakdown/conjugation hints, translation, and timestamped video links).

## Build from source

<details>
<summary>Web and desktop build commands</summary>

### 1. Web

Requires Node.js and a built [Josa](https://github.com/imartayan/josa) checkout at `../josa` (or `josa-engine.{mjs,d.ts}` and `josa-inspector.{mjs,d.ts,css}` in `web/vendor/josa-engine/`). Uses [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/), [kiwi-nlp](https://www.npmjs.com/package/kiwi-nlp), and [sql.js](https://github.com/sql-js/sql.js).

```bash
cd web
npm install
npm test
npm run typecheck
npm run dev
```

`npm run build` outputs the static site to `web/dist/`.

### 2. Desktop

Requires [Rust](https://www.rust-lang.org/), the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/), and the web setup above:

```bash
cd desktop
npm --prefix ../web run build && cargo run
npx --yes @tauri-apps/cli@2 build --bundles app
```

</details>

## License

Dictionary data from the National Institute of Korean Language (국립국어원), [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/). [Kiwi](https://github.com/bab2min/Kiwi) is Apache 2.0, optional [Firefox Translations / Bergamot](https://github.com/mozilla/translations) assets are MPL-2.0, and this repository is MIT.
