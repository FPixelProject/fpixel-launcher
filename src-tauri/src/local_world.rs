use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tauri::{AppHandle, Manager, State};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::Mutex;
use tokio::time::{Duration, Instant};

use crate::tunnel::{self, TunnelState};

const SERVER_TARGET_VERSION: &str = "26.3";
const MOJANG_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const VOID_GENERATOR_SETTINGS: &str = r#"{"biome":"minecraft:the_void","layers":[{"block":"minecraft:air","height":1}],"features":false,"lakes":false,"structure_overrides":[]}"#;

#[derive(Debug, Clone, Deserialize)]
pub struct LocalWorldStartRequest {
    pub world_id: String,
    pub template_id: Option<String>,
    pub seed: Option<String>,
    pub gamemode: Option<String>,
    pub difficulty: Option<String>,
    pub pvp: Option<bool>,
    pub packages: Option<Vec<String>>,
    pub runtime_image: Option<String>,
    pub engine_ws_url: Option<String>,
    pub access_token: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalWorldEndpoint {
    pub world_id: String,
    pub container_name: String,
    pub connect_host: String,
    pub connect_port: u16,
    pub connect_address: String,
    pub world_dir: String,
    pub tunnel_active: bool,
    pub relay_port: Option<u16>,
    pub tunnel_error: Option<String>,
}

struct RunningLocalWorld {
    port: u16,
    pid: u32,
    world_dir: String,
    forwarding_secret: String,
    packages: Vec<String>,
    runtime_sha256: String,
    stdin: Option<ChildStdin>,
    child: Child,
}

#[derive(Default)]
pub struct LocalWorldState {
    inner: Mutex<HashMap<String, RunningLocalWorld>>,
}

#[derive(Debug, Deserialize)]
struct MojangVersionManifest {
    versions: Vec<MojangVersionSummary>,
}

#[derive(Debug, Deserialize)]
struct MojangVersionSummary {
    id: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct MojangVersionDetail {
    downloads: MojangServerDownloads,
}

#[derive(Debug, Deserialize)]
struct MojangServerDownloads {
    server: MojangServerArtifact,
}

#[derive(Debug, Deserialize)]
struct MojangServerArtifact {
    url: String,
    sha1: Option<String>,
}

pub fn render_server_properties(request: &LocalWorldStartRequest, port: u16) -> String {
    let template = request.template_id.as_deref().unwrap_or("survival_base");
    let gamemode = request
        .gamemode
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase)
        .unwrap_or_else(|| {
            if template == "creative_plot" || template == "void_arena" {
                "creative".to_string()
            } else {
                "survival".to_string()
            }
        });
    let difficulty = request
        .difficulty
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase)
        .unwrap_or_else(|| "normal".to_string());
    let pvp = request.pvp.unwrap_or(true);

    let mut lines = vec![
        "server-ip=127.0.0.1".to_string(),
        format!("server-port={port}"),
        "online-mode=false".to_string(),
        "enforce-secure-profile=false".to_string(),
        "white-list=false".to_string(),
        "enforce-whitelist=false".to_string(),
        "level-name=world".to_string(),
        "enable-rcon=false".to_string(),
        "view-distance=8".to_string(),
        "simulation-distance=6".to_string(),
        "spawn-protection=0".to_string(),
        format!("gamemode={gamemode}"),
        format!("difficulty={difficulty}"),
        format!("pvp={}", if pvp { "true" } else { "false" }),
        format!("motd=FPixel v3 Local World ({})", request.world_id.trim()),
    ];

    if template == "creative_plot" {
        lines.push("level-type=minecraft:flat".to_string());
    } else if template == "void_arena" {
        lines.push("level-type=minecraft:flat".to_string());
        lines.push(format!("generator-settings={VOID_GENERATOR_SETTINGS}"));
        lines.push("generate-structures=false".to_string());
        lines.push("allow-flight=true".to_string());
        lines.push("force-gamemode=true".to_string());
        lines.push("spawn-monsters=false".to_string());
        lines.push("spawn-animals=false".to_string());
    }

    if let Some(seed) = request.seed.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        lines.push(format!("level-seed={seed}"));
    }

    lines.push(String::new());
    lines.join("\n")
}

fn pick_free_local_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to pick free local TCP port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read bound port: {e}"))?
        .port();
    Ok(port)
}

async fn ensure_java_available(app: &AppHandle) -> Result<PathBuf, String> {
    let java_bin = crate::launcher::resolve_java_binary(app);
    let mut cmd = Command::new(&java_bin);
    cmd.arg("-version");
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(0x08000000);
    }
    let out = cmd.output().await.map_err(|_| {
        "Java is not installed or not in PATH. Install Java 25 (or update FPixel Launcher with bundled JRE 25) to host local singleplayer worlds."
            .to_string()
    })?;
    if !out.status.success() {
        return Err(format!("Java runtime failed to execute ({} -version).", java_bin.display()));
    }
    Ok(java_bin)
}

fn collect_jar_paths(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_jar_paths(&path, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("jar") {
            out.push(path);
        }
    }
}

fn strip_windows_verbatim_prefix(raw: &str) -> String {
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        raw.to_string()
    }
}

pub fn clean_path_for_jvm(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    PathBuf::from(strip_windows_verbatim_prefix(&raw))
}

fn jvm_arg_path(path: &Path) -> String {
    let cleaned = clean_path_for_jvm(path);
    let raw = cleaned.to_string_lossy();
    if cfg!(target_os = "windows") || raw.contains('\\') {
        raw.replace('\\', "/")
    } else {
        raw.to_string()
    }
}

pub fn render_classpath_argfile(classpath: &str) -> String {
    let escaped = classpath.replace('"', r#"\""#);
    format!("-cp\n\"{escaped}\"\n")
}

fn read_startup_log_tail(log_path: &Path) -> Option<String> {
    let content = std::fs::read_to_string(log_path).ok()?;
    let lines: Vec<&str> = content
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    if lines.is_empty() {
        return None;
    }
    let start = lines.len().saturating_sub(8);
    let joined = lines[start..].join(" | ");
    let tail = if joined.chars().count() > 600 {
        let skip = joined.chars().count() - 600;
        joined.chars().skip(skip).collect::<String>()
    } else {
        joined
    };
    Some(tail)
}

async fn resolve_server_runtime_agent(app: &AppHandle, app_data_dir: &Path) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join("fpixel-server-runtime.jar"));
        candidates.push(res_dir.join("fpixel-server-runtime.jar"));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("fpixel-server-runtime.jar"),
    );

    let mut found: Option<PathBuf> = None;
    for src in candidates {
        if src.is_file() {
            found = Some(src);
            break;
        }
    }
    let src = found.ok_or_else(|| "Bundled fpixel-server-runtime.jar was not found.".to_string())?;

    let cache_dir = app_data_dir.join("server-cache");
    std::fs::create_dir_all(&cache_dir)
        .map_err(|e| format!("Failed to create server-cache directory: {e}"))?;
    let dest = cache_dir.join("fpixel-server-runtime.jar");

    let needs_copy = matches!(std::fs::metadata(&dest), Ok(dm) if dm.len() == 0) || !dest.is_file();
    if needs_copy {
        std::fs::copy(&src, &dest)
            .map_err(|e| format!("Failed to copy fpixel-server-runtime.jar to cache: {e}"))?;
    }

    let channel = option_env!("VITE_UPDATE_CHANNEL").unwrap_or("canary");
    let _ = crate::updater::sync_runtime_asset(channel, "server_runtime", &dest).await;

    Ok(clean_path_for_jvm(&dest))
}

async fn ensure_mojang_server_classpath(app_data_dir: &Path) -> Result<String, String> {
    let cache_dir = app_data_dir
        .join("server-cache")
        .join(format!("fpixel-server-{SERVER_TARGET_VERSION}"));
    let extracted_dir = cache_dir.join("extracted");
    std::fs::create_dir_all(&extracted_dir)
        .map_err(|e| format!("Failed to create FPixel server cache directory: {e}"))?;

    let jar_path = cache_dir.join("mojang-server.jar");
    let inner_jar = extracted_dir
        .join("META-INF")
        .join("versions")
        .join(SERVER_TARGET_VERSION)
        .join(format!("server-{SERVER_TARGET_VERSION}.jar"));

    if !matches!(std::fs::metadata(&jar_path), Ok(m) if m.len() > 0) {
        let client = reqwest::Client::builder()
            .user_agent("FPixel-v3-Launcher/1.0")
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

        let manifest: MojangVersionManifest = client
            .get(MOJANG_MANIFEST_URL)
            .send()
            .await
            .map_err(|e| format!("Failed to fetch Mojang version manifest: {e}"))?
            .error_for_status()
            .map_err(|e| format!("Mojang manifest returned error: {e}"))?
            .json()
            .await
            .map_err(|e| format!("Invalid Mojang manifest JSON: {e}"))?;

        let summary = manifest
            .versions
            .into_iter()
            .find(|v| v.id == SERVER_TARGET_VERSION)
            .ok_or_else(|| format!("Minecraft {SERVER_TARGET_VERSION} not found in Mojang manifest."))?;

        let detail: MojangVersionDetail = client
            .get(&summary.url)
            .send()
            .await
            .map_err(|e| format!("Failed fetching Mojang {SERVER_TARGET_VERSION}.json: {e}"))?
            .error_for_status()
            .map_err(|e| format!("Mojang version metadata error: {e}"))?
            .json()
            .await
            .map_err(|e| format!("Invalid Mojang version JSON: {e}"))?;

        let bytes = client
            .get(&detail.downloads.server.url)
            .send()
            .await
            .map_err(|e| format!("Failed downloading Mojang {SERVER_TARGET_VERSION} server.jar: {e}"))?
            .error_for_status()
            .map_err(|e| format!("Mojang server.jar download error: {e}"))?
            .bytes()
            .await
            .map_err(|e| format!("Failed reading Mojang server.jar bytes: {e}"))?;

        if let Some(expected_sha1) = detail
            .downloads
            .server
            .sha1
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty())
        {
            let mut hasher = Sha1::new();
            hasher.update(&bytes);
            let actual_sha1 = hex::encode(hasher.finalize());
            if actual_sha1 != expected_sha1 {
                return Err(format!(
                    "Mojang server.jar SHA-1 mismatch (expected {expected_sha1}, got {actual_sha1})"
                ));
            }
        }

        let tmp_path = cache_dir.join("mojang-server.jar.tmp");
        tokio::fs::write(&tmp_path, &bytes)
            .await
            .map_err(|e| format!("Failed writing cached mojang-server.jar: {e}"))?;
        tokio::fs::rename(&tmp_path, &jar_path)
            .await
            .map_err(|e| format!("Failed finalizing cached mojang-server.jar: {e}"))?;
    }

    if !matches!(std::fs::metadata(&inner_jar), Ok(m) if m.len() > 0) {
        let mut jar_cmd = Command::new("jar");
        jar_cmd
            .args(["xf"])
            .arg(&jar_path)
            .args(["META-INF/versions", "META-INF/libraries"])
            .current_dir(&extracted_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(target_os = "windows")]
        {
            jar_cmd.creation_flags(0x08000000);
        }
        let mut extracted = jar_cmd
            .status()
            .await
            .map(|s| s.success())
            .unwrap_or(false);

        if !extracted {
            let mut tar_cmd = Command::new("tar");
            tar_cmd
                .args(["-xf"])
                .arg(&jar_path)
                .args(["META-INF/versions", "META-INF/libraries"])
                .current_dir(&extracted_dir)
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(target_os = "windows")]
            {
                tar_cmd.creation_flags(0x08000000);
            }
            extracted = tar_cmd
                .status()
                .await
                .map(|s| s.success())
                .unwrap_or(false);
        }

        #[cfg(target_os = "windows")]
        if !extracted {
            let tmp_extract = cache_dir.join("extract-tmp");
            let _ = std::fs::remove_dir_all(&tmp_extract);
            let jar_ps = clean_path_for_jvm(&jar_path)
                .to_string_lossy()
                .replace('\'', "''");
            let tmp_ps = clean_path_for_jvm(&tmp_extract)
                .to_string_lossy()
                .replace('\'', "''");
            let dst_meta_ps = clean_path_for_jvm(&extracted_dir.join("META-INF"))
                .to_string_lossy()
                .replace('\'', "''");
            let ps_script = format!(
                "Add-Type -AssemblyName System.IO.Compression.FileSystem; \
                 [System.IO.Compression.ZipFile]::ExtractToDirectory('{jar_ps}', '{tmp_ps}'); \
                 New-Item -ItemType Directory -Force -Path '{dst_meta_ps}' | Out-Null; \
                 if (Test-Path '{dst_meta_ps}\\versions') {{ Remove-Item -Recurse -Force '{dst_meta_ps}\\versions' }}; \
                 if (Test-Path '{dst_meta_ps}\\libraries') {{ Remove-Item -Recurse -Force '{dst_meta_ps}\\libraries' }}; \
                 Move-Item -Force '{tmp_ps}\\META-INF\\versions' '{dst_meta_ps}\\versions'; \
                 Move-Item -Force '{tmp_ps}\\META-INF\\libraries' '{dst_meta_ps}\\libraries'; \
                 Remove-Item -Recurse -Force '{tmp_ps}'"
            );
            let mut ps_cmd = Command::new("powershell");
            ps_cmd
                .args(["-NoProfile", "-Command", &ps_script])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(0x08000000);
            extracted = ps_cmd
                .status()
                .await
                .map(|s| s.success())
                .unwrap_or(false);
        }

        if !extracted || !matches!(std::fs::metadata(&inner_jar), Ok(m) if m.len() > 0) {
            return Err("Failed extracting Mojang server.jar contents (tried jar, tar, and zip fallback).".to_string());
        }
    }

    let mut jars: Vec<PathBuf> = vec![inner_jar];
    let mut libs: Vec<PathBuf> = Vec::new();
    collect_jar_paths(&extracted_dir.join("META-INF").join("libraries"), &mut libs);
    libs.sort();
    jars.extend(libs);

    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    Ok(jars
        .into_iter()
        .map(|p| jvm_arg_path(&p))
        .collect::<Vec<_>>()
        .join(sep))
}

async fn wait_for_local_tcp(
    port: u16,
    child: &mut Child,
    timeout_secs: u64,
    startup_log_path: &Path,
) -> Result<(), String> {
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    while Instant::now() < deadline {
        if let Ok(Some(status)) = child.try_wait() {
            let tail = read_startup_log_tail(startup_log_path)
                .map(|t| format!(" Log: {t}"))
                .unwrap_or_default();
            return Err(format!(
                "Local FPixel Server {SERVER_TARGET_VERSION} exited early while starting (status: {status}).{tail}"
            ));
        }
        if let Ok(Ok(_)) =
            tokio::time::timeout(Duration::from_millis(800), TcpStream::connect(("127.0.0.1", port)))
                .await
        {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    Err(format!(
        "Timed out waiting for local FPixel Server {SERVER_TARGET_VERSION} on 127.0.0.1:{port} ({timeout_secs}s)."
    ))
}

async fn cleanup_orphaned_world_process(world_dir: &Path) {
    let pid_path = world_dir.join("server.pid");
    let Ok(raw) = tokio::fs::read_to_string(&pid_path).await else {
        return;
    };
    let Ok(pid) = raw.trim().parse::<u32>() else {
        let _ = tokio::fs::remove_file(&pid_path).await;
        return;
    };
    if pid > 0 {
        #[cfg(unix)]
        {
            let pid_str = pid.to_string();
            let alive = Command::new("kill")
                .args(["-0", &pid_str])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .await
                .map(|s| s.success())
                .unwrap_or(false);
            if alive {
                eprintln!("[local_world] terminating orphaned Paper process PID {pid}");
                let _ = Command::new("kill")
                    .args(["-TERM", &pid_str])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                    .await;
                let deadline = Instant::now() + Duration::from_secs(5);
                let mut still_alive = true;
                while Instant::now() < deadline {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    still_alive = Command::new("kill")
                        .args(["-0", &pid_str])
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .status()
                        .await
                        .map(|s| s.success())
                        .unwrap_or(false);
                    if !still_alive {
                        break;
                    }
                }
                if still_alive {
                    let _ = Command::new("kill")
                        .args(["-KILL", &pid_str])
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .status()
                        .await;
                    tokio::time::sleep(Duration::from_millis(300)).await;
                }
            }
        }
        #[cfg(target_os = "windows")]
        {
            let pid_str = pid.to_string();
            let ok = Command::new("taskkill")
                .args(["/PID", &pid_str, "/T"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .await
                .map(|s| s.success())
                .unwrap_or(false);
            if !ok {
                let _ = Command::new("taskkill")
                    .args(["/PID", &pid_str, "/T", "/F"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                    .await;
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }
    let _ = tokio::fs::remove_file(&pid_path).await;
}

async fn shutdown_world_process(mut entry: RunningLocalWorld) {
    if let Some(mut stdin) = entry.stdin.take() {
        let _ = stdin.write_all(b"save-all\nstop\n").await;
        let _ = stdin.flush().await;
    }
    match tokio::time::timeout(Duration::from_secs(15), entry.child.wait()).await {
        Ok(_) => {}
        Err(_) => {
            let _ = entry.child.kill().await;
            let _ = entry.child.wait().await;
        }
    }
    let _ = tokio::fs::remove_file(Path::new(&entry.world_dir).join("server.pid")).await;
}

/// Migrate Paper 26.3's per-dimension `world_gen_settings.dat` to vanilla 26.3's root path.
fn migrate_legacy_world_gen_settings(world_dir: &Path) {
    let dst = world_dir
        .join("world")
        .join("data")
        .join("minecraft")
        .join("world_gen_settings.dat");
    let src = world_dir
        .join("world")
        .join("dimensions")
        .join("minecraft")
        .join("overworld")
        .join("data")
        .join("minecraft")
        .join("world_gen_settings.dat");
    if !dst.exists() && src.exists() {
        if let Some(parent) = dst.parent() {
            if let Err(err) = std::fs::create_dir_all(parent) {
                eprintln!("[local_world] failed creating {}: {err}", parent.display());
                return;
            }
        }
        match std::fs::copy(&src, &dst) {
            Ok(_) => eprintln!(
                "[local_world] migrated world_gen_settings.dat into {}",
                dst.display()
            ),
            Err(err) => eprintln!(
                "[local_world] failed migrating world_gen_settings.dat: {err}"
            ),
        }
    }
}

#[derive(Debug, Deserialize)]
struct RegistryIndex {
    packages: Vec<RegistryPkgEntry>,
}

#[derive(Debug, Deserialize)]
struct RegistryPkgEntry {
    id: String,
    sha256: String,
    download_url: Option<String>,
}

const DEFAULT_PACKAGES_REGISTRY_URL: &str =
    "https://raw.githubusercontent.com/FPixelProject/fpixel-packages-registry/main/registry.json";

async fn sync_world_lua_packages(world_dir: &Path, enabled_ids: &[String]) {
    let lua_dir = world_dir.join("mods").join("lua");
    let _ = tokio::fs::create_dir_all(&lua_dir).await;

    let clean_ids: Vec<String> = enabled_ids
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| {
            !s.is_empty()
                && s.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        })
        .collect();

    if let Ok(mut rd) = tokio::fs::read_dir(&lua_dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("lua") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    if !clean_ids.iter().any(|id| id == stem) {
                        let _ = tokio::fs::remove_file(&path).await;
                    }
                }
            }
        }
    }

    if clean_ids.is_empty() {
        return;
    }

    let Ok(client) = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(15))
        .user_agent("FPixel-v3-Launcher/1.0")
        .build()
    else {
        return;
    };

    let Ok(resp) = client.get(DEFAULT_PACKAGES_REGISTRY_URL).send().await else {
        return;
    };
    if !resp.status().is_success() {
        return;
    }
    let Ok(registry) = resp.json::<RegistryIndex>().await else {
        return;
    };

    for pkg_id in clean_ids {
        let Some(pkg) = registry.packages.iter().find(|p| p.id.eq_ignore_ascii_case(&pkg_id)) else {
            continue;
        };
        let Some(url_str) = pkg.download_url.as_deref().filter(|u| u.ends_with(".lua")) else {
            continue;
        };
        let Ok(url) = reqwest::Url::parse(url_str) else {
            continue;
        };
        if url.scheme() != "https"
            || !matches!(
                url.host_str().unwrap_or(""),
                "raw.githubusercontent.com" | "github.com"
            )
        {
            continue;
        }
        let dest = lua_dir.join(format!("{pkg_id}.lua"));
        let expected_sha = pkg.sha256.trim().to_ascii_lowercase();
        if let Ok(existing) = tokio::fs::read(&dest).await {
            if expected_sha.len() == 64 && crate::updater::sha256_hex(&existing) == expected_sha {
                continue;
            }
        }
        if let Ok(file_resp) = client.get(url).send().await {
            if file_resp.status().is_success() {
                if let Ok(bytes) = file_resp.bytes().await {
                    if expected_sha.len() != 64 || crate::updater::sha256_hex(&bytes) == expected_sha {
                        let _ = tokio::fs::write(&dest, &bytes).await;
                    }
                }
            }
        }
    }
}

fn normalize_package_ids(packages: Option<&[String]>) -> Vec<String> {
    let mut ids: Vec<String> = packages
        .unwrap_or(&[])
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| {
            !s.is_empty()
                && s.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        })
        .collect();
    ids.sort();
    ids.dedup();
    ids
}

#[tauri::command]
pub async fn start_local_singleplayer_world(
    app: AppHandle,
    local_state: State<'_, LocalWorldState>,
    tunnel_state: State<'_, TunnelState>,
    request: LocalWorldStartRequest,
) -> Result<LocalWorldEndpoint, String> {
    let world_id = request.world_id.trim().to_string();
    if world_id.is_empty() {
        return Err("world_id is required".to_string());
    }
    let java_bin = ensure_java_available(&app).await?;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let runtime_agent = resolve_server_runtime_agent(&app, &app_data_dir).await?;
    let desired_runtime_sha256 = tokio::fs::read(&runtime_agent)
        .await
        .map(|b| crate::updater::sha256_hex(&b))
        .unwrap_or_default();
    let desired_packages = normalize_package_ids(request.packages.as_deref());

    let mut preopened_tunnel: Option<tunnel::OpenedTunnel> = None;
    let mut tunnel_error: Option<String> = None;

    // Reuse an already-running local FPixel server runtime subprocess for this world when its Velocity
    // forwarding mode, server runtime JAR, and enabled packages match; restart cleanly if any changed.
    {
        let existing_info = {
            let mut map = local_state.inner.lock().await;
            if let Some(entry) = map.get_mut(&world_id) {
                if matches!(entry.child.try_wait(), Ok(None)) {
                    Some((
                        entry.port,
                        entry.pid,
                        entry.world_dir.clone(),
                        entry.forwarding_secret.clone(),
                        entry.packages.clone(),
                        entry.runtime_sha256.clone(),
                    ))
                } else {
                    map.remove(&world_id);
                    None
                }
            } else {
                None
            }
        };

        if let Some((port, pid, world_dir, existing_secret, existing_packages, existing_runtime_sha256)) = existing_info {
            let opened = match (
                request.engine_ws_url.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                request.access_token.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            ) {
                (Some(ws_url), Some(token)) => {
                    match tunnel::open_singleplayer_tunnel(&tunnel_state, ws_url, token, &world_id).await {
                        Ok(t) => Some(t),
                        Err(err) => {
                            eprintln!("[local_world] reverse tunnel unavailable while reusing {world_id}: {err}");
                            tunnel_error = Some(err);
                            None
                        }
                    }
                }
                _ => None,
            };

            let desired_secret = opened
                .as_ref()
                .map(|t| t.velocity_forwarding_secret.as_str())
                .unwrap_or("");

            let secret_changed = opened.is_some() && desired_secret != existing_secret.as_str();
            let packages_changed = desired_packages != existing_packages;
            let runtime_changed = desired_runtime_sha256 != existing_runtime_sha256;

            if secret_changed || packages_changed || runtime_changed {
                eprintln!(
                    "[local_world] restarting {world_id} to apply updated state (secret_changed={secret_changed}, packages_changed={packages_changed}, runtime_changed={runtime_changed})"
                );
                let removed = local_state.inner.lock().await.remove(&world_id);
                if let Some(entry) = removed {
                    shutdown_world_process(entry).await;
                }
                preopened_tunnel = opened;
            } else {
                let (tunnel_active, relay_port) = if let Some(ref t) = opened {
                    t.set_local_port(port);
                    (true, Some(t.relay_port))
                } else {
                    (false, None)
                };

                return Ok(LocalWorldEndpoint {
                    world_id,
                    container_name: format!("fpixel-srv-pid-{pid}"),
                    connect_host: "127.0.0.1".to_string(),
                    connect_port: port,
                    connect_address: format!("127.0.0.1:{port}"),
                    world_dir,
                    tunnel_active,
                    relay_port,
                    tunnel_error,
                });
            }
        }
    }

    let server_classpath = ensure_mojang_server_classpath(&app_data_dir).await?;

    let world_dir = app_data_dir.join("singleplayer-worlds").join(&world_id);
    std::fs::create_dir_all(world_dir.join("mods").join("lua"))
        .map_err(|e| format!("Failed to create local singleplayer directory: {e}"))?;
    sync_world_lua_packages(&world_dir, request.packages.as_deref().unwrap_or(&[])).await;
    cleanup_orphaned_world_process(&world_dir).await;
    migrate_legacy_world_gen_settings(&world_dir);
    let world_dir_str = world_dir.display().to_string();

    // Open outbound reverse WebSocket tunnel to fpixel.nl so invited 1x Guests (and host)
    // connect via Velocity (fpixel.nl:25565) with zero port-forwarding and zero Docker.
    let opened_tunnel = if preopened_tunnel.is_some() {
        preopened_tunnel
    } else if tunnel_error.is_some() {
        None
    } else {
        match (
            request.engine_ws_url.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            request.access_token.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        ) {
            (Some(ws_url), Some(token)) => {
                match tunnel::open_singleplayer_tunnel(&tunnel_state, ws_url, token, &world_id).await {
                    Ok(t) => Some(t),
                    Err(err) => {
                        eprintln!("[local_world] reverse tunnel unavailable, running offline direct join: {err}");
                        tunnel_error = Some(err);
                        None
                    }
                }
            }
            _ => None,
        }
    };

    let port = pick_free_local_port()?;
    let forwarding_secret = opened_tunnel
        .as_ref()
        .map(|t| t.velocity_forwarding_secret.as_str())
        .unwrap_or("");

    std::fs::write(world_dir.join("eula.txt"), "eula=true\n")
        .map_err(|e| format!("Failed writing eula.txt: {e}"))?;
    std::fs::write(
        world_dir.join("server.properties"),
        render_server_properties(&request, port),
    )
    .map_err(|e| format!("Failed writing server.properties: {e}"))?;

    let argfile_path = world_dir.join("server.argfile");
    std::fs::write(&argfile_path, render_classpath_argfile(&server_classpath))
        .map_err(|e| format!("Failed writing server.argfile: {e}"))?;

    let startup_log_path = world_dir.join("server-startup.log");
    let (stdout_cfg, stderr_cfg) = match std::fs::File::create(&startup_log_path) {
        Ok(file) => match file.try_clone() {
            Ok(err_file) => (Stdio::from(file), Stdio::from(err_file)),
            Err(_) => (Stdio::from(file), Stdio::null()),
        },
        Err(_) => (Stdio::null(), Stdio::null()),
    };

    let mut cmd = Command::new(&java_bin);
    cmd.arg(format!("-javaagent:{}", jvm_arg_path(&runtime_agent)))
        .arg(format!("-Dfpixel.forwarding.secret={forwarding_secret}"))
        .arg(format!("-Dfpixel.world.id={world_id}"))
        .arg(format!(
            "-Dfpixel.lua.dir={}",
            jvm_arg_path(&world_dir.join("mods").join("lua"))
        ))
        .args([
            "-Xms512M",
            "-Xmx1536M",
            "-XX:+UseG1GC",
            "-XX:+ParallelRefProcEnabled",
            "-XX:MaxGCPauseMillis=100",
        ])
        .arg(format!("@{}", jvm_arg_path(&argfile_path)))
        .args(["net.minecraft.server.Main", "--nogui"])
        .current_dir(clean_path_for_jvm(&world_dir))
        .stdin(Stdio::piped())
        .stdout(stdout_cfg)
        .stderr(stderr_cfg)
        .kill_on_drop(true);

    #[cfg(target_os = "windows")]
    {
        // CREATE_NO_WINDOW = 0x08000000
        cmd.creation_flags(0x08000000);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch local FPixel Server {SERVER_TARGET_VERSION}: {e}"))?;
    let pid = child.id().unwrap_or(0);
    let pid_path = world_dir.join("server.pid");
    if pid > 0 {
        let _ = tokio::fs::write(&pid_path, pid.to_string()).await;
    }
    let stdin = child.stdin.take();

    if let Some(ref t) = opened_tunnel {
        t.set_local_port(port);
    }

    if let Err(err) = wait_for_local_tcp(port, &mut child, 90, &startup_log_path).await {
        tunnel::close_singleplayer_tunnel(&tunnel_state, &world_id).await;
        let _ = child.kill().await;
        let _ = tokio::fs::remove_file(&pid_path).await;
        return Err(err);
    }

    let (tunnel_active, relay_port) = if let Some(ref t) = opened_tunnel {
        (true, Some(t.relay_port))
    } else {
        (false, None)
    };

    local_state.inner.lock().await.insert(
        world_id.clone(),
        RunningLocalWorld {
            port,
            pid,
            world_dir: world_dir_str.clone(),
            forwarding_secret: forwarding_secret.to_string(),
            packages: desired_packages,
            runtime_sha256: desired_runtime_sha256,
            stdin,
            child,
        },
    );

    Ok(LocalWorldEndpoint {
        world_id,
        container_name: format!("fpixel-srv-pid-{pid}"),
        connect_host: "127.0.0.1".to_string(),
        connect_port: port,
        connect_address: format!("127.0.0.1:{port}"),
        world_dir: world_dir_str,
        tunnel_active,
        relay_port,
        tunnel_error,
    })
}

#[tauri::command]
pub async fn stop_local_singleplayer_world(
    local_state: State<'_, LocalWorldState>,
    tunnel_state: State<'_, TunnelState>,
    world_id: String,
) -> Result<(), String> {
    let trimmed = world_id.trim();
    if trimmed.is_empty() {
        return Err("world_id is required".to_string());
    }
    tunnel::close_singleplayer_tunnel(&tunnel_state, trimmed).await;
    let entry = local_state.inner.lock().await.remove(trimmed);
    if let Some(world) = entry {
        shutdown_world_process(world).await;
    }
    Ok(())
}

pub async fn stop_all_local_worlds(local_state: &LocalWorldState, tunnel_state: &TunnelState) {
    let entries: Vec<(String, RunningLocalWorld)> = {
        let mut map = local_state.inner.lock().await;
        map.drain().collect()
    };
    for (world_id, world) in entries {
        tunnel::close_singleplayer_tunnel(tunnel_state, &world_id).await;
        shutdown_world_process(world).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_survival_and_void_server_properties() {
        let survival = render_server_properties(
            &LocalWorldStartRequest {
                world_id: "w-surv".to_string(),
                template_id: Some("survival_base".to_string()),
                seed: Some("67676969".to_string()),
                gamemode: None,
                difficulty: Some("Hard".to_string()),
                pvp: Some(true),
                packages: None,
                runtime_image: None,
                engine_ws_url: None,
                access_token: None,
            },
            25570,
        );
        assert!(survival.contains("server-ip=127.0.0.1"));
        assert!(survival.contains("server-port=25570"));
        assert!(survival.contains("enforce-secure-profile=false"));
        assert!(survival.contains("gamemode=survival"));
        assert!(survival.contains("difficulty=hard"));
        assert!(survival.contains("level-seed=67676969"));
        assert!(!survival.contains("generator-settings="));

        let void_world = render_server_properties(
            &LocalWorldStartRequest {
                world_id: "w-void".to_string(),
                template_id: Some("void_arena".to_string()),
                seed: None,
                gamemode: None,
                difficulty: Some("Peaceful".to_string()),
                pvp: Some(false),
                packages: None,
                runtime_image: None,
                engine_ws_url: None,
                access_token: None,
            },
            25571,
        );
        assert!(void_world.contains("level-type=minecraft:flat"));
        assert!(void_world.contains("minecraft:the_void"));
        assert!(void_world.contains("generate-structures=false"));
        assert!(void_world.contains("allow-flight=true"));
        assert!(void_world.contains("gamemode=creative"));
        assert!(void_world.contains("pvp=false"));
    }

    #[test]
    fn renders_void_and_survival_flags_without_paper() {
        let props = render_server_properties(
            &LocalWorldStartRequest {
                world_id: "w-check".to_string(),
                template_id: Some("survival_base".to_string()),
                seed: None,
                gamemode: Some("survival".to_string()),
                difficulty: Some("normal".to_string()),
                pvp: Some(true),
                packages: None,
                runtime_image: None,
                engine_ws_url: None,
                access_token: None,
            },
            25575,
        );
        assert!(props.contains("online-mode=false"));
        assert!(props.contains("enforce-secure-profile=false"));
    }

    #[test]
    fn strips_windows_verbatim_prefixes_for_jvm() {
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\C:\Users\Amber\AppData\Roaming\fpixel-server-runtime.jar"),
            r"C:\Users\Amber\AppData\Roaming\fpixel-server-runtime.jar"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(r"\\?\UNC\server\share\world"),
            r"\\server\share\world"
        );
        assert_eq!(
            strip_windows_verbatim_prefix("/Users/jayv/fpixel-server-runtime.jar"),
            "/Users/jayv/fpixel-server-runtime.jar"
        );
    }

    #[test]
    fn renders_quoted_classpath_argfile() {
        let content = render_classpath_argfile("C:/a b/server.jar;C:/c d/lib.jar");
        assert_eq!(content, "-cp\n\"C:/a b/server.jar;C:/c d/lib.jar\"\n");
    }

    #[test]
    fn normalizes_sorts_and_dedups_package_ids() {
        let raw = vec![
            " Villager-News ".to_string(),
            "custom_pkg".to_string(),
            "villager-news".to_string(),
            "../evil".to_string(),
            "".to_string(),
        ];
        assert_eq!(
            normalize_package_ids(Some(&raw)),
            vec!["custom_pkg".to_string(), "villager-news".to_string()]
        );
        assert!(normalize_package_ids(None).is_empty());
    }
}
