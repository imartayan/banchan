use std::env;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const KIWID_PORT: u16 = 41839;
const IDLE_SECS: &str = "1800";
const KIWI_CACHE_VERSION: &str = "josa-kiwi-v0.26.0";
const JOSA_IDENTIFIER: &str = "io.github.imartayan.josa";
const REQUIRED_MODEL_FILES: &[&str] = &[
    "combiningRule.txt",
    "cong.mdl",
    "contraction.dict",
    "default.dict",
    "dialect.dict",
    "extract.mdl",
    "multi.dict",
    "nounchr.mdl",
    "sj.morph",
    "typo.dict",
];

#[cfg(target_os = "macos")]
const LIB_FILENAME: &str = "libkiwi.0.26.0.dylib";
#[cfg(target_os = "linux")]
const LIB_FILENAME: &str = "libkiwi.so.0.26.0";
#[cfg(target_os = "windows")]
const LIB_FILENAME: &str = "kiwi.dll";

pub struct KiwidState {
    // None = probing/starting, Some(Some(url)) = healthy, Some(None) = fall back to WASM.
    ready: Mutex<Option<Option<String>>>,
    cvar: Condvar,
}

impl KiwidState {
    pub fn start(data_dir: PathBuf) -> Arc<Self> {
        let state = Arc::new(Self {
            ready: Mutex::new(None),
            cvar: Condvar::new(),
        });
        let bg = state.clone();
        thread::spawn(move || bg.init(&data_dir));
        state
    }

    pub fn wait_url(&self, timeout: Duration) -> Option<String> {
        let deadline = Instant::now() + timeout;
        let Ok(mut guard) = self.ready.lock() else {
            return None;
        };
        while guard.is_none() {
            let rem = deadline.checked_duration_since(Instant::now())?;
            let Ok((g, res)) = self.cvar.wait_timeout(guard, rem) else {
                return None;
            };
            guard = g;
            if res.timed_out() {
                return None;
            }
        }
        let url = guard.clone().flatten()?;
        drop(guard);
        if is_healthy(&url, Duration::from_millis(200)) {
            Some(url)
        } else {
            None
        }
    }

    fn finish(&self, url: Option<String>) {
        if let Ok(mut guard) = self.ready.lock() {
            *guard = Some(url);
            self.cvar.notify_all();
        }
    }

    fn init(&self, data_dir: &Path) {
        let url = format!("http://127.0.0.1:{KIWID_PORT}");
        if is_healthy(&url, Duration::from_millis(250)) {
            self.finish(Some(url));
            return;
        }

        let (Some(exe), Some(lib_path), Some(model_dir)) = (
            find_josa_exe(),
            find_cached_lib(data_dir),
            find_cached_model_dir(data_dir),
        ) else {
            self.finish(None);
            return;
        };

        let spawned = Command::new(exe)
            .args([
                "--kiwid",
                "--port",
                &KIWID_PORT.to_string(),
                "--idle-secs",
                IDLE_SECS,
            ])
            .arg("--model-dir")
            .arg(&model_dir)
            .arg("--lib")
            .arg(&lib_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        if spawned.is_err() {
            self.finish(None);
            return;
        }

        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            if is_healthy(&url, Duration::from_millis(150)) {
                self.finish(Some(url));
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        self.finish(None);
    }
}

fn is_healthy(base_url: &str, timeout: Duration) -> bool {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .build()
        .new_agent();
    let Ok(mut resp) = agent.get(format!("{base_url}/health")).call() else {
        return false;
    };
    resp.status() == 200
        && resp
            .body_mut()
            .read_to_string()
            .ok()
            .is_some_and(|s| s.contains("\"ok\":true"))
}

fn josa_cache_dir(data_dir: &Path) -> Option<PathBuf> {
    Some(
        data_dir
            .parent()?
            .join(JOSA_IDENTIFIER)
            .join("cache")
            .join(KIWI_CACHE_VERSION),
    )
}

fn find_cached_lib(data_dir: &Path) -> Option<PathBuf> {
    if let Some(env_path) = env::var_os("JOSA_KIWI_LIB").map(PathBuf::from)
        && env_path.is_file()
    {
        return Some(env_path);
    }
    if let Some(shared) = josa_cache_dir(data_dir).map(|d| d.join("lib").join(LIB_FILENAME))
        && shared.is_file()
    {
        return Some(shared);
    }
    let own = data_dir
        .join("josa")
        .join(KIWI_CACHE_VERSION)
        .join("lib")
        .join(LIB_FILENAME);
    if own.is_file() {
        return Some(own);
    }
    None
}

fn has_all_model_files(dir: &Path) -> bool {
    REQUIRED_MODEL_FILES.iter().all(|f| dir.join(f).is_file())
}

fn find_cached_model_dir(data_dir: &Path) -> Option<PathBuf> {
    if let Some(env_dir) = env::var_os("JOSA_KIWI_MODEL_DIR").map(PathBuf::from)
        && has_all_model_files(&env_dir)
    {
        return Some(env_dir);
    }
    let own = data_dir
        .join("josa")
        .join(KIWI_CACHE_VERSION)
        .join("kiwi_model");
    if has_all_model_files(&own) {
        return Some(own);
    }
    if let Some(shared) = josa_cache_dir(data_dir).map(|d| d.join("kiwi_model"))
        && has_all_model_files(&shared)
    {
        return Some(shared);
    }
    None
}

#[cfg(target_os = "macos")]
fn find_josa_exe() -> Option<PathBuf> {
    let mut bundles = vec![PathBuf::from("/Applications/Josa.app")];
    if let Some(home) = env::var_os("HOME") {
        bundles.push(PathBuf::from(home).join("Applications/Josa.app"));
    }
    for bundle in bundles {
        for bin in ["josa", "Josa"] {
            let exe = bundle.join("Contents/MacOS").join(bin);
            if exe.is_file() {
                return Some(exe);
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn find_josa_exe() -> Option<PathBuf> {
    let local = env::var_os("LOCALAPPDATA")?;
    let exe = PathBuf::from(local).join("Josa/josa.exe");
    exe.is_file().then_some(exe)
}

#[cfg(target_os = "linux")]
fn find_josa_exe() -> Option<PathBuf> {
    for dir in env::split_paths(&env::var_os("PATH")?) {
        let exe = dir.join("josa");
        if exe.is_file() {
            return Some(exe);
        }
    }
    None
}
