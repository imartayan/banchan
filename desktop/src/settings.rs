use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const SETTINGS_SCHEMA_VERSION: u32 = 1;
const SETTINGS_FILE: &str = "settings.json";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub schema_version: u32,
    pub voice_id: String,
    pub use_josa_app: Option<bool>,
    pub anki_deck: String,
    pub anki_card_type: String,
    pub check_updates_on_startup: bool,
    pub last_update_check_ms: u64,
    pub skipped_version: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            voice_id: String::new(),
            use_josa_app: None,
            anki_deck: "Banchan".into(),
            anki_card_type: "word".into(),
            check_updates_on_startup: false,
            last_update_check_ms: 0,
            skipped_version: String::new(),
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub voice_id: Option<String>,
    pub use_josa_app: Option<bool>,
    pub anki_deck: Option<String>,
    pub anki_card_type: Option<String>,
    pub check_updates_on_startup: Option<bool>,
    pub last_update_check_ms: Option<u64>,
    pub skipped_version: Option<String>,
}

impl Settings {
    pub fn apply_patch(&mut self, patch: SettingsPatch) {
        if let Some(v) = patch.voice_id {
            self.voice_id = v;
        }
        if let Some(v) = patch.use_josa_app {
            self.use_josa_app = Some(v);
        }
        if let Some(v) = patch.anki_deck {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                self.anki_deck = trimmed.to_owned();
            }
        }
        if let Some(v) = patch.anki_card_type
            && matches!(v.as_str(), "word" | "sentence")
        {
            self.anki_card_type = v;
        }
        if let Some(v) = patch.check_updates_on_startup {
            self.check_updates_on_startup = v;
        }
        if let Some(v) = patch.last_update_check_ms {
            self.last_update_check_ms = v;
        }
        if let Some(v) = patch.skipped_version {
            self.skipped_version = v;
        }
        self.schema_version = SETTINGS_SCHEMA_VERSION;
    }
}

pub fn load_settings(data_dir: &Path) -> (Settings, bool) {
    let path = data_dir.join(SETTINGS_FILE);
    let Ok(raw) = fs::read_to_string(&path) else {
        return (Settings::default(), false);
    };
    match serde_json::from_str::<Settings>(&raw) {
        Ok(mut s) => {
            s.schema_version = SETTINGS_SCHEMA_VERSION;
            (s, true)
        }
        Err(err) => {
            eprintln!("banchan: corrupt settings.json ({err}), backing up");
            let _ = fs::rename(&path, data_dir.join("settings.json.corrupt"));
            (Settings::default(), false)
        }
    }
}

pub fn save_settings(data_dir: &Path, settings: &Settings) -> Result<(), String> {
    let mut normalized = settings.clone();
    normalized.schema_version = SETTINGS_SCHEMA_VERSION;
    let body = serde_json::to_string_pretty(&normalized).map_err(|e| e.to_string())?;
    atomic_write(&data_dir.join(SETTINGS_FILE), body.as_bytes())
}

fn atomic_write(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = tmp_path(dest);
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    if let Err(err) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(err.to_string());
    }
    Ok(())
}

fn tmp_path(dest: &Path) -> PathBuf {
    let name = dest.file_name().unwrap_or_default().to_string_lossy();
    dest.with_file_name(format!("{name}.{}.tmp", std::process::id()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_handles_forward_backward_compat() {
        let root =
            std::env::temp_dir().join(format!("banchan-settings-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);

        let (s, exists) = load_settings(&root);
        assert!(!exists);
        assert_eq!(s, Settings::default());

        // Partial older JSON + unknown future field both deserialize cleanly.
        fs::create_dir_all(&root).unwrap();
        fs::write(
            root.join(SETTINGS_FILE),
            r#"{"voiceId":"yuna","ankiDeck":"Korean","futureFlag":true}"#,
        )
        .unwrap();
        let (mut loaded, exists) = load_settings(&root);
        assert!(exists);
        assert_eq!(loaded.voice_id, "yuna");
        assert_eq!(loaded.anki_deck, "Korean");
        assert_eq!(loaded.anki_card_type, "word");
        assert!(!loaded.check_updates_on_startup);
        assert_eq!(loaded.schema_version, SETTINGS_SCHEMA_VERSION);

        loaded.apply_patch(SettingsPatch {
            use_josa_app: Some(true),
            anki_card_type: Some("sentence".into()),
            check_updates_on_startup: Some(true),
            skipped_version: Some("1.1.0".into()),
            ..Default::default()
        });
        save_settings(&root, &loaded).unwrap();
        let (reloaded, _) = load_settings(&root);
        assert_eq!(reloaded, loaded);

        // Corrupt JSON is backed up rather than crashing.
        fs::write(root.join(SETTINGS_FILE), "{not json").unwrap();
        let (fallback, exists) = load_settings(&root);
        assert!(!exists);
        assert_eq!(fallback, Settings::default());
        assert!(root.join("settings.json.corrupt").is_file());

        let _ = fs::remove_dir_all(&root);
    }
}
