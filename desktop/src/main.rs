#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod kiwid;
mod settings;
#[cfg(target_os = "macos")]
mod tts_macos;
mod updater;

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[cfg(target_os = "macos")]
use tauri::AppHandle;
use tauri::webview::NewWindowResponse;
use tauri::{AssetResolver, Manager, WebviewUrl, WebviewWindowBuilder, Wry};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

// Fixed so the origin (and its localStorage) stays the same across launches.
const PORT: u16 = 41837;
const JOSA_ORIGIN: &str = "https://imartayan.github.io/josa/";
const JOSA_IDENTIFIER: &str = "io.github.imartayan.josa";
const YT_THUMB_ORIGIN: &str = "https://i.ytimg.com/vi/";
const ANKI_CONNECT_URL: &str = "http://127.0.0.1:8765/";
const YTDLP_RELEASE: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/";
#[cfg(target_os = "macos")]
const YTDLP_ASSET: &str = "yt-dlp_macos";
#[cfg(target_os = "windows")]
const YTDLP_ASSET: &str = "yt-dlp.exe";
#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
const YTDLP_ASSET: &str = "yt-dlp_linux_aarch64";
#[cfg(all(target_os = "linux", not(target_arch = "aarch64")))]
const YTDLP_ASSET: &str = "yt-dlp_linux";
const KNOWN_FILE: &str = "banchan-known.json";
const MAX_JSON_BODY_BYTES: usize = 1024 * 1024;

static DOWNLOAD_SEQ: AtomicU64 = AtomicU64::new(0);

struct Ctx {
    assets: AssetResolver<Wry>,
    data_dir: PathBuf,
    app_version: String,
    kiwid: Arc<kiwid::KiwidState>,
    settings: Mutex<settings::Settings>,
    #[cfg(target_os = "macos")]
    app: AppHandle<Wry>,
}

enum Reply {
    Data(u16, String, Vec<u8>),
    Stream(Box<dyn Read + Send>, Option<usize>, &'static str),
}

/// Copies the upstream body to `part` while serving it, then renames it to `dest` on EOF.
struct TeeToFile {
    upstream: Box<dyn Read + Send>,
    file: File,
    part: PathBuf,
    dest: PathBuf,
}

impl Read for TeeToFile {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.upstream.read(buf)?;
        if n > 0 {
            self.file.write_all(&buf[..n])?;
        } else if fs::rename(&self.part, &self.dest).is_err() {
            // Another request finished the same file first (rename can't overwrite on Windows)
            let _ = fs::remove_file(&self.part);
        }
        Ok(n)
    }
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--kiwid") {
        std::process::exit(josa_kiwid::run(std::env::args().skip(2)));
    }
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let app_version = app.package_info().version.to_string();
            let (initial_settings, _) = settings::load_settings(&data_dir);
            let kiwid = kiwid::KiwidState::start(data_dir.clone());
            let ctx = Arc::new(Ctx {
                assets: app.asset_resolver(),
                data_dir,
                app_version,
                kiwid,
                settings: Mutex::new(initial_settings),
                #[cfg(target_os = "macos")]
                app: app.handle().clone(),
            });
            let server = Server::http(("127.0.0.1", PORT))
                .map_err(|e| format!("cannot listen on 127.0.0.1:{PORT}: {e}"))?;
            update_yt_dlp(&ctx.data_dir);
            let server_ctx = ctx.clone();
            thread::spawn(move || {
                for request in server.incoming_requests() {
                    let ctx = server_ctx.clone();
                    thread::spawn(move || handle(request, &ctx));
                }
            });
            let url = format!("http://127.0.0.1:{PORT}/").parse()?;
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Banchan")
                .inner_size(1280.0, 860.0)
                .on_navigation(|url| {
                    if url.scheme() == "josa" {
                        open_in_browser(url.as_str());
                        return false;
                    }
                    true
                })
                .on_new_window(|url, _| {
                    open_in_browser(url.as_str());
                    NewWindowResponse::Deny
                })
                .on_download(|_, _| true)
                .build()?;
            #[cfg(target_os = "macos")]
            win.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    stop_native_tts(&ctx);
                }
            });
            #[cfg(not(target_os = "macos"))]
            let _ = win;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Banchan");
}

fn handle(mut request: Request, ctx: &Ctx) {
    let url = request.url().to_owned();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));
    // Rejects DNS-rebinding pages that resolve their own host to 127.0.0.1
    let host_ok = request
        .headers()
        .iter()
        .any(|h| h.field.equiv("Host") && h.value.as_str() == format!("127.0.0.1:{PORT}"));
    let reply = match path {
        _ if !host_ok => Ok(Reply::Data(403, "text/plain".into(), b"Forbidden".to_vec())),
        "/api/capabilities" => {
            let kiwi_url = ctx.kiwid.wait_url(Duration::from_secs(4));
            let (disk_settings, settings_exists) = settings::load_settings(&ctx.data_dir);
            if let Ok(mut slot) = ctx.settings.lock() {
                *slot = disk_settings.clone();
            }
            Ok(json(
                200,
                serde_json::json!({
                    "desktop": true,
                    "appVersion": ctx.app_version,
                    "youtubeFetch": true,
                    "knownFile": true,
                    "videos": true,
                    "ankiProxy": true,
                    "nativeTts": native_tts_available(),
                    "ttsVoices": native_tts_voices_json(),
                    "josaApp": has_josa_app(&ctx.data_dir),
                    "kiwiUrl": kiwi_url,
                    "settings": disk_settings,
                    "settingsExists": settings_exists,
                })
                .to_string(),
            ))
        }
        "/api/translator-cached" if *request.method() == Method::Post => {
            translator_cached_reply(&mut request, &ctx.data_dir)
        }
        "/api/settings" if *request.method() == Method::Get => {
            let current = ctx
                .settings
                .lock()
                .map(|s| s.clone())
                .unwrap_or_else(|_| settings::load_settings(&ctx.data_dir).0);
            Ok(json(
                200,
                serde_json::to_string(&current).unwrap_or_else(|_| "{}".into()),
            ))
        }
        "/api/settings" if *request.method() == Method::Put => update_settings(&mut request, ctx),
        "/api/update-check" if *request.method() == Method::Post => {
            handle_update_check(&mut request, ctx)
        }
        "/api/youtube" => youtube_subs(query_param(query, "v"), &ctx.data_dir),
        "/api/thumb" => youtube_thumb(query_param(query, "v"), &ctx.data_dir),
        "/api/anki" if *request.method() == Method::Post => proxy_anki(&mut request),
        "/api/tts" if *request.method() == Method::Post => speak_native(&mut request, ctx),
        "/api/tts" if *request.method() == Method::Delete => {
            stop_native_tts(ctx);
            Ok(json(200, "{}".into()))
        }
        "/api/videos" if *request.method() == Method::Post => star_video(
            query_param(query, "v"),
            query_param(query, "starred") == Some("1"),
            &ctx.data_dir,
        ),
        "/api/videos" if *request.method() == Method::Delete => {
            delete_videos(query_param(query, "v"), &ctx.data_dir)
        }
        "/api/videos" => list_videos(&ctx.data_dir),
        "/api/known" if *request.method() == Method::Put => save_known(&mut request, &ctx.data_dir),
        "/api/known" => Ok(fs::read(ctx.data_dir.join(KNOWN_FILE)).map_or_else(
            |_| json(404, r#"{"error":"No known words file yet"}"#.into()),
            |body| Reply::Data(200, "application/json".into(), body),
        )),
        _ => path.strip_prefix("/josa/").map_or_else(
            || Ok(static_asset(&ctx.assets, path)),
            |rel| josa_file(rel, query_param(query, "v"), &ctx.data_dir),
        ),
    };
    let reply =
        reply.unwrap_or_else(|err| json(502, serde_json::json!({ "error": err }).to_string()));
    let _ = match reply {
        Reply::Data(status, mime, body) => request.respond(
            Response::from_data(body)
                .with_status_code(status)
                .with_header(content_type(&mime)),
        ),
        Reply::Stream(body, len, mime) => request.respond(Response::new(
            StatusCode(200),
            vec![content_type(mime)],
            body,
            len,
            None,
        )),
    };
}

fn static_asset(assets: &AssetResolver<Wry>, path: &str) -> Reply {
    match assets.get(path.to_owned()) {
        Some(asset) => Reply::Data(200, asset.mime_type, asset.bytes),
        None => Reply::Data(404, "text/plain".into(), b"Not found".to_vec()),
    }
}

fn save_known(request: &mut Request, data_dir: &Path) -> Result<Reply, String> {
    let mut body = Vec::new();
    request
        .as_reader()
        .read_to_end(&mut body)
        .map_err(|e| e.to_string())?;
    if serde_json::from_slice::<Vec<serde_json::Value>>(&body).is_err() {
        return Ok(json(400, r#"{"error":"Expected a JSON array"}"#.into()));
    }
    fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let part = data_dir.join(format!("{KNOWN_FILE}.part"));
    fs::write(&part, body).map_err(|e| e.to_string())?;
    fs::rename(&part, data_dir.join(KNOWN_FILE)).map_err(|e| e.to_string())?;
    Ok(json(200, "{}".into()))
}

fn josa_app_dir(data_dir: &Path) -> Option<PathBuf> {
    Some(data_dir.parent()?.join(JOSA_IDENTIFIER))
}

fn find_josa_file(data_dir: &Path, version: &str, rel: &str) -> Option<PathBuf> {
    let own = data_dir.join("josa").join(version).join(rel);
    if own.is_file() {
        return Some(own);
    }
    if let Some(shared) = josa_app_dir(data_dir).map(|d| d.join("cache").join(version).join(rel))
        && shared.is_file()
    {
        return Some(shared);
    }
    None
}

#[derive(serde::Deserialize)]
struct TranslatorCacheReq {
    version: String,
    files: Vec<String>,
}

fn translator_cached_reply(request: &mut Request, data_dir: &Path) -> Result<Reply, String> {
    let body = read_json_body(request)?;
    let req: TranslatorCacheReq =
        serde_json::from_slice(&body).map_err(|e| format!("invalid JSON: {e}"))?;
    let cached = is_safe_path(&req.version)
        && !req.files.is_empty()
        && req
            .files
            .iter()
            .all(|rel| is_safe_path(rel) && find_josa_file(data_dir, &req.version, rel).is_some());
    Ok(json(
        200,
        serde_json::json!({ "cached": cached }).to_string(),
    ))
}

fn has_josa_app(data_dir: &Path) -> bool {
    #[cfg(target_os = "macos")]
    {
        if Path::new("/Applications/Josa.app").exists() {
            return true;
        }
        if let Some(home) = std::env::var_os("HOME")
            && PathBuf::from(home).join("Applications/Josa.app").exists()
        {
            return true;
        }
    }
    josa_app_dir(data_dir).is_some_and(|d| d.exists())
}

/// Serves Josa's model, DB, WASM and optional Bergamot files from disk, sharing Josa Desktop's cache when present.
/// Files are keyed by the engine's `?v=` cache key, or by the app version when absent.
fn josa_file(rel: &str, version: Option<&str>, data_dir: &Path) -> Result<Reply, String> {
    let version = version.unwrap_or(env!("CARGO_PKG_VERSION"));
    if !is_safe_path(rel) || !is_safe_path(version) {
        return Ok(Reply::Data(404, "text/plain".into(), b"Not found".to_vec()));
    }
    let mime = if rel.ends_with(".js") {
        "application/javascript; charset=utf-8"
    } else if rel.ends_with(".wasm") {
        "application/wasm"
    } else {
        "application/octet-stream"
    };
    if let Some(hit) = find_josa_file(data_dir, version, rel)
        && let Ok(file) = File::open(&hit)
    {
        let len = file.metadata().ok().map(|m| m.len() as usize);
        return Ok(Reply::Stream(Box::new(file), len, mime));
    }
    let josa_dir = data_dir.join("josa");
    let dest = josa_dir.join(version).join(rel);
    prune_stale_versions(&josa_dir, version);
    let resp = ureq::get(format!("{JOSA_ORIGIN}{rel}"))
        .call()
        .map_err(|e| e.to_string())?;
    // ureq transparently gunzips Content-Encoding: gzip, so the upstream length only holds without it
    let len = match resp.headers().get("content-encoding") {
        Some(_) => None,
        None => resp
            .headers()
            .get("content-length")
            .and_then(|v| v.to_str().ok()?.parse().ok()),
    };
    fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
    let seq = DOWNLOAD_SEQ.fetch_add(1, Ordering::Relaxed);
    let part = dest.with_file_name(format!(
        "{}.{seq}.part",
        dest.file_name().unwrap().to_string_lossy()
    ));
    let file = File::create(&part).map_err(|e| e.to_string())?;
    let upstream = Box::new(resp.into_body().into_reader());
    Ok(Reply::Stream(
        Box::new(TeeToFile {
            upstream,
            file,
            part,
            dest,
        }),
        len,
        mime,
    ))
}

/// A new cache key (e.g. `josa-kiwi-v0.27.0`) makes older keys of the same family stale.
fn prune_stale_versions(josa_dir: &Path, version: &str) {
    let family = |name: &str| {
        name.trim_end_matches(|c: char| c.is_ascii_digit() || c == '.')
            .to_owned()
    };
    let Ok(entries) = fs::read_dir(josa_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name != version && family(&name) == family(version) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// Fetches Korean (+ English) subtitles in one yt-dlp run, uploader tracks first, then
/// Korean auto-captions. Cached on disk forever; WebVTT avoids needing ffmpeg.
fn youtube_subs(video_id: Option<&str>, data_dir: &Path) -> Result<Reply, String> {
    let Some(video_id) = video_id.filter(|v| is_video_id(v)) else {
        return Ok(invalid_video_id());
    };
    let dir = data_dir.join("subs");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = |ext: &str| dir.join(format!("{video_id}.{ext}"));
    let info_path = file("info.txt");
    if !info_path.exists() {
        let (info, error) = run_yt_dlp(&find_yt_dlp(data_dir)?, video_id, &dir.join(video_id))?;
        // yt-dlp also fails when only the optional English track is refused
        if !file("ko.vtt").exists() {
            return Err(
                error.unwrap_or_else(|| "No Korean subtitles found for this YouTube video.".into())
            );
        }
        fs::write(&info_path, info).map_err(|e| e.to_string())?;
    }
    // The mtime orders the video list by last opened
    let _ = File::options()
        .write(true)
        .open(&info_path)
        .and_then(|f| f.set_modified(SystemTime::now()));
    if !file("jpg").exists() {
        let vid = video_id.to_owned();
        let data = data_dir.to_path_buf();
        thread::spawn(move || {
            let _ = fetch_and_cache_thumb(&vid, &data);
        });
    }
    let info = fs::read_to_string(&info_path).map_err(|e| e.to_string())?;
    let (title, auto, has_en) = parse_info(&info, video_id);
    let read = |ext: &str| fs::read_to_string(file(ext)).ok();
    let body = serde_json::json!({
        "videoId": video_id,
        "title": title,
        "srt": read("ko.vtt"),
        // Auto "en" captions are machine translations of the Korean track
        "enSrt": if has_en { read("en.vtt") } else { None },
        "auto": auto,
    });
    Ok(json(200, body.to_string()))
}

/// `info.txt` line 1: title, line 2: "<ko ext> <en ext>", non-empty only for uploader tracks.
/// Returns the title, whether Korean is auto-captions, and whether uploader English exists.
fn parse_info<'a>(info: &'a str, video_id: &'a str) -> (&'a str, bool, bool) {
    let mut lines = info.lines();
    let title = lines.next().unwrap_or(video_id);
    let (ko_ext, en_ext) = lines
        .next()
        .unwrap_or_default()
        .split_once(' ')
        .unwrap_or_default();
    (title, ko_ext.is_empty(), !en_ext.is_empty())
}

/// Cached videos, most recently opened first.
fn list_videos(data_dir: &Path) -> Result<Reply, String> {
    let dir = data_dir.join("subs");
    let mut videos = Vec::new();
    for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(video_id) = name.strip_suffix(".info.txt") else {
            continue;
        };
        let Ok(info) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let opened_ms = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as u64);
        let (title, auto, _) = parse_info(&info, video_id);
        let starred = dir.join(format!("{video_id}.starred")).exists();
        let video = serde_json::json!({
            "videoId": video_id, "title": title, "auto": auto, "starred": starred, "openedMs": opened_ms,
        });
        videos.push((opened_ms, video));
    }
    videos.sort_by_key(|(opened_ms, _)| std::cmp::Reverse(*opened_ms));
    let list: Vec<_> = videos.into_iter().map(|(_, video)| video).collect();
    Ok(json(200, serde_json::Value::from(list).to_string()))
}

fn star_video(video_id: Option<&str>, starred: bool, data_dir: &Path) -> Result<Reply, String> {
    let Some(video_id) = video_id.filter(|v| is_video_id(v)) else {
        return Ok(invalid_video_id());
    };
    let marker = data_dir.join("subs").join(format!("{video_id}.starred"));
    let _ = if starred {
        fs::write(marker, "")
    } else {
        fs::remove_file(marker)
    };
    Ok(json(200, "{}".into()))
}

/// Deletes one video's cached files, or those of every unstarred video when `video_id` is absent.
fn delete_videos(video_id: Option<&str>, data_dir: &Path) -> Result<Reply, String> {
    if video_id.is_some_and(|v| !is_video_id(v)) {
        return Ok(invalid_video_id());
    }
    let dir = data_dir.join("subs");
    for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some((id, _)) = name.split_once('.') else {
            continue;
        };
        let delete = video_id.map_or_else(
            || !dir.join(format!("{id}.starred")).exists(),
            |video_id| id == video_id,
        );
        if delete {
            let _ = fs::remove_file(entry.path());
        }
    }
    Ok(json(200, "{}".into()))
}

/// Returns stdout and the last error line, if any.
fn run_yt_dlp(
    yt_dlp: &Path,
    video_id: &str,
    output: &Path,
) -> Result<(String, Option<String>), String> {
    let out = command(yt_dlp)
        .args(["--skip-download", "--no-simulate", "--print", "title"])
        .args(["--print", "%(subtitles.ko.0.ext|)s %(subtitles.en.0.ext|)s"])
        .args([
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs",
            "ko,en",
            "--sub-format",
            "vtt",
        ])
        .args(["--socket-timeout", "20", "-o"])
        .arg(output)
        .arg(format!("https://www.youtube.com/watch?v={video_id}"))
        .output()
        .map_err(|e| format!("cannot run yt-dlp: {e}"))?;
    let stderr = String::from_utf8_lossy(&out.stderr);
    let error = stderr
        .lines()
        .rfind(|l| l.starts_with("ERROR"))
        .map(str::to_owned);
    Ok((String::from_utf8_lossy(&out.stdout).into_owned(), error))
}

/// Downloads the official standalone yt-dlp on first use, kept fresh by `update_yt_dlp`.
fn find_yt_dlp(data_dir: &Path) -> Result<PathBuf, String> {
    let managed = data_dir.join(YTDLP_ASSET);
    if managed.exists() {
        return Ok(managed);
    }
    let resp = ureq::get(format!("{YTDLP_RELEASE}{YTDLP_ASSET}"))
        .call()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let part = data_dir.join(format!("{YTDLP_ASSET}.part"));
    let mut file = File::create(&part).map_err(|e| e.to_string())?;
    io::copy(&mut resp.into_body().into_reader(), &mut file).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&part, fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
    }
    fs::rename(&part, &managed).map_err(|e| e.to_string())?;
    Ok(managed)
}

/// YouTube breaks old yt-dlp releases within weeks, so self-update on every launch.
fn update_yt_dlp(data_dir: &Path) {
    let managed = data_dir.join(YTDLP_ASSET);
    if managed.exists() {
        thread::spawn(move || command(&managed).arg("-U").output());
    }
}

fn command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn open_in_browser(url: &str) {
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let _ = Command::new("explorer").arg(url).spawn();
    #[cfg(target_os = "linux")]
    let _ = Command::new("xdg-open").arg(url).spawn();
}

fn read_json_body(request: &mut Request) -> Result<Vec<u8>, String> {
    let mut body = Vec::new();
    let n = request
        .as_reader()
        .take((MAX_JSON_BODY_BYTES + 1) as u64)
        .read_to_end(&mut body)
        .map_err(|e| e.to_string())?;
    if n > MAX_JSON_BODY_BYTES {
        return Err("request body too large".into());
    }
    Ok(body)
}

fn update_settings(request: &mut Request, ctx: &Ctx) -> Result<Reply, String> {
    let body = read_json_body(request)?;
    let patch: settings::SettingsPatch =
        serde_json::from_slice(&body).map_err(|e| format!("invalid settings JSON: {e}"))?;
    let updated = {
        let mut guard = ctx
            .settings
            .lock()
            .map_err(|_| "settings lock poisoned".to_owned())?;
        guard.apply_patch(patch);
        settings::save_settings(&ctx.data_dir, &guard)?;
        guard.clone()
    };
    let out = serde_json::to_string(&updated).map_err(|e| e.to_string())?;
    Ok(json(200, out))
}

fn handle_update_check(request: &mut Request, ctx: &Ctx) -> Result<Reply, String> {
    let body = read_json_body(request)?;
    let force = if body.is_empty() {
        false
    } else {
        serde_json::from_slice::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v.get("force").and_then(serde_json::Value::as_bool))
            .unwrap_or(false)
    };
    let now = updater::now_ms();
    if !force {
        let allowed = ctx.settings.lock().ok().is_some_and(|s| {
            s.check_updates_on_startup && updater::should_auto_check(s.last_update_check_ms, now)
        });
        if !allowed {
            let skipped = updater::UpdateCheckResult {
                current_version: ctx.app_version.clone(),
                latest_version: None,
                update_available: false,
                release_url: None,
                checked: false,
            };
            return Ok(json(
                200,
                serde_json::to_string(&skipped).map_err(|e| e.to_string())?,
            ));
        }
    }

    let result = updater::check_latest(&ctx.app_version)?;
    if let Ok(mut guard) = ctx.settings.lock() {
        guard.last_update_check_ms = now;
        let _ = settings::save_settings(&ctx.data_dir, &guard);
    }
    Ok(json(
        200,
        serde_json::to_string(&result).map_err(|e| e.to_string())?,
    ))
}

fn json(status: u16, body: String) -> Reply {
    Reply::Data(
        status,
        "application/json; charset=utf-8".into(),
        body.into_bytes(),
    )
}

fn content_type(mime: &str) -> Header {
    Header::from_bytes("Content-Type", mime).unwrap()
}

fn query_param<'a>(query: &'a str, key: &str) -> Option<&'a str> {
    query
        .split('&')
        .find_map(|pair| pair.strip_prefix(key)?.strip_prefix('='))
}

fn is_video_id(video_id: &str) -> bool {
    video_id.len() == 11
        && video_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn invalid_video_id() -> Reply {
    json(400, r#"{"error":"Invalid YouTube video ID"}"#.into())
}

fn is_safe_path(path: &str) -> bool {
    !path.is_empty()
        && !path.contains("..")
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-/".contains(&b))
}

fn youtube_thumb(video_id: Option<&str>, data_dir: &Path) -> Result<Reply, String> {
    let Some(video_id) = video_id.filter(|v| is_video_id(v)) else {
        return Ok(invalid_video_id());
    };
    let bytes = fetch_and_cache_thumb(video_id, data_dir)?;
    Ok(Reply::Data(200, "image/jpeg".into(), bytes))
}

fn proxy_anki(request: &mut Request) -> Result<Reply, String> {
    let mut body = Vec::new();
    request
        .as_reader()
        .read_to_end(&mut body)
        .map_err(|e| e.to_string())?;
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(3)))
        .build();
    let agent: ureq::Agent = config.into();
    let resp_bytes = agent
        .post(ANKI_CONNECT_URL)
        .header("Content-Type", "application/json")
        .send(body.as_slice())
        .map_err(|_| "AnkiConnect not reachable on 127.0.0.1:8765".to_owned())?
        .into_body()
        .read_to_vec()
        .map_err(|e| e.to_string())?;
    Ok(Reply::Data(
        200,
        "application/json; charset=utf-8".into(),
        resp_bytes,
    ))
}

fn fetch_and_cache_thumb(video_id: &str, data_dir: &Path) -> Result<Vec<u8>, String> {
    let dir = data_dir.join("subs");
    let dest = dir.join(format!("{video_id}.jpg"));
    if let Ok(bytes) = fs::read(&dest) {
        return Ok(bytes);
    }
    let bytes = ureq::get(format!("{YT_THUMB_ORIGIN}{video_id}/mqdefault.jpg"))
        .call()
        .map_err(|e| e.to_string())?
        .into_body()
        .read_to_vec()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let seq = DOWNLOAD_SEQ.fetch_add(1, Ordering::Relaxed);
    let part = dir.join(format!("{video_id}.{seq}.jpg.part"));
    fs::write(&part, &bytes).map_err(|e| e.to_string())?;
    if fs::rename(&part, &dest).is_err() {
        let _ = fs::remove_file(&part);
    }
    Ok(bytes)
}

#[cfg(target_os = "macos")]
fn native_tts_available() -> bool {
    !tts_macos::korean_voices().is_empty()
}

#[cfg(not(target_os = "macos"))]
const fn native_tts_available() -> bool {
    false
}

#[cfg(target_os = "macos")]
fn native_tts_voices_json() -> Vec<serde_json::Value> {
    tts_macos::korean_voices()
        .iter()
        .map(|v| serde_json::json!({ "id": v.id, "label": v.label }))
        .collect()
}

#[cfg(not(target_os = "macos"))]
const fn native_tts_voices_json() -> Vec<serde_json::Value> {
    Vec::new()
}

#[cfg(target_os = "macos")]
fn speak_native(request: &mut Request, ctx: &Ctx) -> Result<Reply, String> {
    let mut body = Vec::new();
    request
        .as_reader()
        .read_to_end(&mut body)
        .map_err(|e| e.to_string())?;
    let payload: serde_json::Value =
        serde_json::from_slice(&body).map_err(|e| format!("invalid JSON: {e}"))?;
    let text = payload
        .get("text")
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if text.is_empty() {
        return Ok(json(400, r#"{"error":"Empty text"}"#.into()));
    }
    let slow = payload
        .get("slow")
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(false);
    let voice_id = payload.get("voice").and_then(serde_json::Value::as_str);
    if !tts_macos::speak(&ctx.app, text, slow, voice_id) {
        return Ok(json(
            404,
            r#"{"error":"No macOS Korean voice installed"}"#.into(),
        ));
    }
    Ok(json(200, "{}".into()))
}

#[cfg(not(target_os = "macos"))]
fn speak_native(_request: &mut Request, _ctx: &Ctx) -> Result<Reply, String> {
    Ok(json(404, r#"{"error":"Native TTS unavailable"}"#.into()))
}

#[cfg(target_os = "macos")]
fn stop_native_tts(ctx: &Ctx) {
    tts_macos::stop(&ctx.app);
}

#[cfg(not(target_os = "macos"))]
fn stop_native_tts(_ctx: &Ctx) {}
