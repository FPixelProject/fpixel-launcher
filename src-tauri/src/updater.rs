use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{Emitter, Manager};
use tokio::io::AsyncWriteExt;

#[derive(Debug, Deserialize)]
struct RuntimeAssetEntry {
    sha256: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct RuntimeManifest {
    assets: HashMap<String, RuntimeAssetEntry>,
}

pub fn normalize_runtime_channel(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "stable" => "stable",
        "beta" => "beta",
        _ => "canary",
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub async fn sync_runtime_asset(channel: &str, asset_key: &str, dest_path: &Path) -> bool {
    let norm_channel = normalize_runtime_channel(channel);
    let manifest_url = format!(
        "https://github.com/FPixelProject/fpixel-launcher/releases/download/runtime-{norm_channel}/runtime-manifest.json"
    );

    let Ok(client) = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(15))
        .user_agent("FPixel-v3-Launcher-OTA")
        .build()
    else {
        return false;
    };

    let Ok(resp) = client.get(&manifest_url).send().await else {
        return false;
    };
    if !resp.status().is_success() {
        return false;
    }
    let Ok(manifest) = resp.json::<RuntimeManifest>().await else {
        return false;
    };
    let Some(entry) = manifest.assets.get(asset_key) else {
        return false;
    };

    let expected_sha = entry.sha256.trim().to_ascii_lowercase();
    if expected_sha.len() != 64 {
        return false;
    }

    if let Ok(existing_bytes) = tokio::fs::read(dest_path).await {
        if sha256_hex(&existing_bytes) == expected_sha {
            return true;
        }
    }

    let Ok(asset_url) = validate_release_download_url(&entry.url) else {
        return false;
    };

    let Ok(asset_resp) = client.get(asset_url).send().await else {
        return false;
    };
    if !asset_resp.status().is_success() {
        return false;
    }
    let Ok(bytes) = asset_resp.bytes().await else {
        return false;
    };
    if sha256_hex(&bytes) != expected_sha {
        eprintln!("[updater] SHA-256 mismatch for OTA asset '{asset_key}', keeping bundled copy");
        return false;
    }

    if let Some(parent) = dest_path.parent() {
        if tokio::fs::create_dir_all(parent).await.is_err() {
            return false;
        }
    }
    let tmp_path = dest_path.with_extension("ota.tmp");
    if tokio::fs::write(&tmp_path, &bytes).await.is_err() {
        return false;
    }
    if tokio::fs::rename(&tmp_path, dest_path).await.is_err() {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return false;
    }
    eprintln!("[updater] Synced OTA runtime asset '{asset_key}' ({norm_channel})");
    true
}

#[tauri::command]
pub async fn sync_runtime_packages(
    app: tauri::AppHandle,
    channel: String,
) -> Result<Vec<String>, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let instance_dir = app_data_dir
        .join("minecraft")
        .join("instances")
        .join("fpixel-v3");

    let targets: [(&str, PathBuf); 3] = [
        (
            "package_loader",
            instance_dir.join("loader").join("fpixel-package-loader.jar"),
        ),
        (
            "default_resource_pack",
            instance_dir
                .join("resourcepacks")
                .join("FPixel-Default-Dark-26.3.zip"),
        ),
        (
            "server_runtime",
            app_data_dir
                .join("server-cache")
                .join("fpixel-server-runtime.jar"),
        ),
    ];

    let mut synced = Vec::new();
    for (key, dest) in targets {
        if sync_runtime_asset(&channel, key, &dest).await {
            synced.push(key.to_string());
        }
    }
    Ok(synced)
}

#[derive(Debug, Clone, Serialize)]
pub struct LauncherUpdateProgress {
    pub stage: String,
    pub message: String,
    pub progress: u8,
}

fn emit_progress(app: &tauri::AppHandle, stage: &str, message: &str, progress: u8) {
    let _ = app.emit(
        "launcher-update-progress",
        LauncherUpdateProgress {
            stage: stage.to_string(),
            message: message.to_string(),
            progress,
        },
    );
}

pub fn validate_release_download_url(raw: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(raw.trim()).map_err(|e| format!("Invalid update URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("Update URL must use HTTPS.".to_string());
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    if host != "github.com" {
        return Err(format!("Disallowed update host: {host}"));
    }
    if !parsed
        .path()
        .starts_with("/FPixelProject/fpixel-launcher/releases/download/")
    {
        return Err("Update URL does not point to FPixel launcher releases.".to_string());
    }
    Ok(parsed)
}

pub fn sanitize_asset_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.contains('\0')
    {
        return Err("Invalid update asset filename.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
    {
        return Err("Update asset filename contains unsafe characters.".to_string());
    }
    Ok(trimmed.to_string())
}

#[cfg(target_os = "macos")]
fn resolve_macos_app_bundle() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors() {
            if ancestor.extension().and_then(|e| e.to_str()) == Some("app") {
                return ancestor.to_path_buf();
            }
        }
    }
    PathBuf::from("/Applications/FPixel v3 Launcher.app")
}

#[cfg(target_os = "windows")]
fn escape_ps_single_quoted(value: &str) -> String {
    value.replace('\'', "''")
}

#[tauri::command]
pub async fn install_launcher_update(
    app: tauri::AppHandle,
    download_url: String,
    asset_name: String,
) -> Result<String, String> {
    let url = validate_release_download_url(&download_url)?;
    let safe_name = sanitize_asset_name(&asset_name)?;

    let temp_dir = std::env::temp_dir().join("fpixel-updater");
    tokio::fs::create_dir_all(&temp_dir)
        .await
        .map_err(|e| format!("Failed to create updater temp dir: {e}"))?;
    let target_file: PathBuf = temp_dir.join(&safe_name);

    emit_progress(&app, "downloading", &format!("Downloading {safe_name}..."), 5);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .user_agent("FPixel-v3-Launcher-Updater")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to download update: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Update download failed (HTTP {}).", response.status()));
    }

    let total_bytes = response.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 5;

    let mut file = tokio::fs::File::create(&target_file)
        .await
        .map_err(|e| format!("Failed to create installer file: {e}"))?;

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Download interrupted: {e}"))?
    {
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Failed to write update chunk: {e}"))?;
        downloaded += chunk.len() as u64;
        if total_bytes > 0 {
            let pct = (5 + ((downloaded.saturating_mul(80)) / total_bytes)).min(85) as u8;
            if pct >= last_pct.saturating_add(2) || pct == 85 {
                last_pct = pct;
                let mb_done = downloaded as f64 / (1024.0 * 1024.0);
                let mb_total = total_bytes as f64 / (1024.0 * 1024.0);
                emit_progress(
                    &app,
                    "downloading",
                    &format!("Downloading {safe_name} ({mb_done:.1} / {mb_total:.1} MB)..."),
                    pct,
                );
            }
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Failed to flush installer file: {e}"))?;
    drop(file);

    emit_progress(&app, "installing", "Preparing installer...", 90);

    #[cfg(target_os = "windows")]
    {
        let current_exe = std::env::current_exe()
            .map_err(|e| format!("Failed to resolve launcher path: {e}"))?;
        let installer_ps = escape_ps_single_quoted(&target_file.to_string_lossy());
        let exe_ps = escape_ps_single_quoted(&current_exe.to_string_lossy());
        let ps_cmd = format!(
            "Start-Sleep -Seconds 1; Start-Process -FilePath '{installer_ps}' -ArgumentList '/S' -Wait; Start-Process -FilePath '{exe_ps}'"
        );
        std::process::Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_cmd])
            .spawn()
            .map_err(|e| format!("Failed to launch Windows updater: {e}"))?;

        emit_progress(&app, "restarting", "Installing update and restarting...", 100);
        let app_handle = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(300)).await;
            app_handle.exit(0);
        });
        return Ok("installing".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let target_app = resolve_macos_app_bundle();
        let dmg_str = target_file.to_string_lossy().to_string();
        let app_str = target_app.to_string_lossy().to_string();
        let script = r#"
sleep 1
DMG="$1"
TARGET_APP="$2"
MNT="$(mktemp -d /tmp/fpixel-update-XXXXXX)"
hdiutil attach -nobrowse -quiet -mountpoint "$MNT" "$DMG" || { rmdir "$MNT" 2>/dev/null; exit 1; }
SRC_APP="$(find "$MNT" -maxdepth 1 -name '*.app' | head -n 1)"
if [ -n "$SRC_APP" ]; then
  rm -rf "$TARGET_APP"
  ditto "$SRC_APP" "$TARGET_APP"
  xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
fi
hdiutil detach "$MNT" -quiet 2>/dev/null || hdiutil detach "$MNT" -force -quiet 2>/dev/null || true
rmdir "$MNT" 2>/dev/null || true
rm -f "$DMG" 2>/dev/null || true
open -n "$TARGET_APP"
"#;
        std::process::Command::new("/bin/sh")
            .args(["-c", script, "fpixel-updater", &dmg_str, &app_str])
            .spawn()
            .map_err(|e| format!("Failed to launch macOS updater: {e}"))?;

        emit_progress(&app, "restarting", "Installing update and restarting...", 100);
        let app_handle = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(300)).await;
            app_handle.exit(0);
        });
        return Ok("installing".to_string());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let path_str = target_file.to_string_lossy().to_string();
        emit_progress(
            &app,
            "downloaded",
            &format!("Downloaded update to {path_str}"),
            100,
        );
        return Ok(path_str);
    }
}

fn client_packages_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    Ok(app_data_dir
        .join("minecraft")
        .join("instances")
        .join("fpixel-v3")
        .join("fpixel-data")
        .join("client-packages.properties"))
}

fn validate_client_package_id(raw: &str) -> Result<String, String> {
    let id = raw.trim().to_ascii_lowercase();
    if id.is_empty()
        || !id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
    {
        return Err(format!("Invalid client package id: '{raw}'"));
    }
    Ok(id)
}

fn parse_client_packages_props(content: &str) -> Vec<String> {
    let mut ids = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('!') {
            continue;
        }
        let Some((key, val)) = trimmed.split_once('=') else {
            continue;
        };
        if val.trim().eq_ignore_ascii_case("true") {
            let k = key.trim().to_ascii_lowercase();
            if !k.is_empty() && !ids.contains(&k) {
                ids.push(k);
            }
        }
    }
    ids.sort();
    ids
}

fn update_client_packages_props(content: &str, package_id: &str, installed: bool) -> String {
    let mut entries: Vec<(String, String)> = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('!') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            let key = k.trim().to_ascii_lowercase();
            if key != package_id && !key.is_empty() {
                entries.push((key, v.trim().to_string()));
            }
        }
    }
    if installed {
        entries.push((package_id.to_string(), "true".to_string()));
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let mut out = String::from("# FPixel v3 client package settings\n");
    for (k, v) in entries {
        out.push_str(&format!("{k}={v}\n"));
    }
    out
}

#[tauri::command]
pub async fn list_client_packages(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let path = client_packages_path(&app)?;
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let content = tokio::fs::read_to_string(&path)
        .await
        .map_err(|e| format!("Failed to read client packages config: {e}"))?;
    Ok(parse_client_packages_props(&content))
}

#[tauri::command]
pub async fn set_client_package_installed(
    app: tauri::AppHandle,
    package_id: String,
    installed: bool,
) -> Result<Vec<String>, String> {
    let clean_id = validate_client_package_id(&package_id)?;
    let path = client_packages_path(&app)?;
    let existing = if path.is_file() {
        tokio::fs::read_to_string(&path).await.unwrap_or_default()
    } else {
        String::new()
    };
    let next = update_client_packages_props(&existing, &clean_id, installed);
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create fpixel-data directory: {e}"))?;
    }
    tokio::fs::write(&path, &next)
        .await
        .map_err(|e| format!("Failed to write client packages config: {e}"))?;
    Ok(parse_client_packages_props(&next))
}

#[cfg(test)]
mod tests {
    use super::{
        normalize_runtime_channel, parse_client_packages_props, sanitize_asset_name, sha256_hex,
        update_client_packages_props, validate_client_package_id, validate_release_download_url,
    };

    #[test]
    fn normalizes_runtime_channels() {
        assert_eq!(normalize_runtime_channel("stable"), "stable");
        assert_eq!(normalize_runtime_channel("BETA"), "beta");
        assert_eq!(normalize_runtime_channel("canary"), "canary");
        assert_eq!(normalize_runtime_channel("unknown"), "canary");
    }

    #[test]
    fn computes_sha256_hex() {
        assert_eq!(
            sha256_hex(b"fpixel"),
            "18809a2a837e701417d6cc41215d297138b98ddca7ab00d5ff57d75cbb9f9970"
        );
    }

    #[test]
    fn validates_github_release_urls() {
        assert!(validate_release_download_url(
            "https://github.com/FPixelProject/fpixel-launcher/releases/download/v1.0.0-canary.4/FPixel.v3.Launcher_1.0.0-canary.4_x64-setup.exe"
        )
        .is_ok());
        assert!(validate_release_download_url(
            "http://github.com/FPixelProject/fpixel-launcher/releases/download/v1.0.0/app.dmg"
        )
        .is_err());
        assert!(validate_release_download_url(
            "https://evil.example/FPixelProject/fpixel-launcher/releases/download/v1.0.0/app.dmg"
        )
        .is_err());
        assert!(validate_release_download_url(
            "https://github.com/other/repo/releases/download/v1.0.0/app.dmg"
        )
        .is_err());
    }

    #[test]
    fn sanitizes_asset_filenames() {
        assert_eq!(
            sanitize_asset_name("FPixel.v3.Launcher_1.0.0-canary.4_x64-setup.exe").unwrap(),
            "FPixel.v3.Launcher_1.0.0-canary.4_x64-setup.exe"
        );
        assert!(sanitize_asset_name("../evil.exe").is_err());
        assert!(sanitize_asset_name("sub/evil.dmg").is_err());
        assert!(sanitize_asset_name("bad;name.dmg").is_err());
        assert!(sanitize_asset_name("").is_err());
    }

    #[test]
    fn manages_client_packages_properties() {
        assert_eq!(validate_client_package_id("FPixel-Minimap").unwrap(), "fpixel-minimap");
        assert!(validate_client_package_id("../bad").is_err());
        assert!(validate_client_package_id("bad=val").is_err());

        let empty = "";
        let added = update_client_packages_props(empty, "fpixel-minimap", true);
        assert_eq!(parse_client_packages_props(&added), vec!["fpixel-minimap"]);

        let both = update_client_packages_props(&added, "fpixel-other", true);
        assert_eq!(
            parse_client_packages_props(&both),
            vec!["fpixel-minimap", "fpixel-other"]
        );

        let removed = update_client_packages_props(&both, "fpixel-minimap", false);
        assert_eq!(parse_client_packages_props(&removed), vec!["fpixel-other"]);
    }
}
