use futures_util::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::Mutex;
use tokio::time::{Duration, Instant};

const DEFAULT_REGISTRY_URL: &str =
    "https://raw.githubusercontent.com/FPixelProject/fpixel-packages-registry/main/registry.json";
const DEFAULT_MOJANG_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const MOJANG_RESOURCES_BASE_URL: &str = "https://resources.download.minecraft.net";
const AUTHLIB_INJECTOR_VERSION: &str = "1.2.8";
const AUTHLIB_INJECTOR_URL: &str =
    "https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.8/authlib-injector-1.2.8.jar";
const DEFAULT_RESOURCE_PACK_ZIP: &str = "FPixel-Default-Dark-26.3.zip";
const LEGACY_RESOURCE_PACK_ZIP: &str = "FPixel-VanillaTweaks-26.3.zip";
const DEFAULT_RESOURCE_PACK_MARKER: &str = ".fpixel-default-rp-26.3-applied";

pub fn enable_resource_pack_in_options_txt(existing: &str, pack_id: &str) -> String {
    let quoted_target = format!("\"{pack_id}\"");
    let legacy_quoted = format!("\"file/{LEGACY_RESOURCE_PACK_ZIP}\"");
    let mut found = false;
    let mut out_lines: Vec<String> = Vec::new();

    for line in existing.lines() {
        if let Some(rest) = line.strip_prefix("resourcePacks:") {
            found = true;
            let trimmed = rest.trim();
            if let Some(inner) = trimmed.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
                let mut items: Vec<String> = inner
                    .split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty() && s != &legacy_quoted)
                    .collect();
                if !items.iter().any(|i| i == &quoted_target) {
                    if !items.iter().any(|i| i == "\"vanilla\"") {
                        items.insert(0, "\"vanilla\"".to_string());
                    }
                    items.push(quoted_target.clone());
                }
                out_lines.push(format!("resourcePacks:[{}]", items.join(",")));
            } else {
                out_lines.push(format!("resourcePacks:[\"vanilla\",{quoted_target}]"));
            }
        } else {
            out_lines.push(line.to_string());
        }
    }

    if !found {
        out_lines.push(format!("resourcePacks:[\"vanilla\",{quoted_target}]"));
    }

    let mut result = out_lines.join("\n");
    if !result.ends_with('\n') {
        result.push('\n');
    }
    result
}

async fn install_bundled_default_resource_pack(app: &AppHandle, instance_dir: &Path) {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join(DEFAULT_RESOURCE_PACK_ZIP));
        candidates.push(res_dir.join(DEFAULT_RESOURCE_PACK_ZIP));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join(DEFAULT_RESOURCE_PACK_ZIP),
    );

    let Some(source_zip) = candidates.into_iter().find(|p| p.is_file()) else {
        eprintln!("[launcher] bundled default resource pack {DEFAULT_RESOURCE_PACK_ZIP} not found");
        return;
    };

    let rp_dir = instance_dir.join("resourcepacks");
    if let Err(err) = tokio::fs::create_dir_all(&rp_dir).await {
        eprintln!("[launcher] failed creating resourcepacks dir: {err}");
        return;
    }

    // Remove legacy downloaded zip if present
    let _ = tokio::fs::remove_file(rp_dir.join(LEGACY_RESOURCE_PACK_ZIP)).await;

    let dest_zip = rp_dir.join(DEFAULT_RESOURCE_PACK_ZIP);
    let src_len = std::fs::metadata(&source_zip).map(|m| m.len()).unwrap_or(0);
    let dest_len = std::fs::metadata(&dest_zip).map(|m| m.len()).unwrap_or(0);
    if dest_len == 0 && src_len > 0 {
        if let Err(err) = tokio::fs::copy(&source_zip, &dest_zip).await {
            eprintln!("[launcher] failed copying bundled resource pack into instance: {err}");
            return;
        }
    }

    let channel = option_env!("VITE_UPDATE_CHANNEL").unwrap_or("canary");
    let _ = crate::updater::sync_runtime_asset(channel, "default_resource_pack", &dest_zip).await;

    let marker_path = instance_dir.join(DEFAULT_RESOURCE_PACK_MARKER);
    if !marker_path.exists() {
        let options_path = instance_dir.join("options.txt");
        let existing = tokio::fs::read_to_string(&options_path).await.unwrap_or_default();
        let pack_id = format!("file/{DEFAULT_RESOURCE_PACK_ZIP}");
        let updated = enable_resource_pack_in_options_txt(&existing, &pack_id);
        if tokio::fs::write(&options_path, updated).await.is_ok() {
            let _ = tokio::fs::write(&marker_path, "applied\n").await;
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct JavaInfo {
    pub available: bool,
    pub version_raw: Option<String>,
    pub major_version: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaunchProgressEvent {
    pub status: String,
    pub stage: String,
    pub message: String,
    pub progress: u8,
    pub world_name: String,
    pub connect_address: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MinecraftExitedEvent {
    pub pid: u32,
    pub world_name: String,
    pub version_id: String,
    pub exit_code: Option<i32>,
    pub crashed: bool,
    pub crash_summary: Option<String>,
    pub crash_report_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaunchStatusSnapshot {
    pub status: String,
    pub stage: String,
    pub message: String,
    pub progress: u8,
    pub world_name: Option<String>,
    pub connect_address: Option<String>,
    pub pid: Option<u32>,
    pub minecraft_dir: Option<String>,
}

impl Default for LaunchStatusSnapshot {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            stage: "Idle".to_string(),
            message: String::new(),
            progress: 0,
            world_name: None,
            connect_address: None,
            pid: None,
            minecraft_dir: None,
        }
    }
}

#[derive(Default)]
pub struct LauncherState {
    pub inner: Mutex<LaunchStatusSnapshot>,
    pub suppressed_exit_pid: AtomicU32,
    pub ipc: Mutex<Option<(u16, String)>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ServerListEntry {
    pub name: String,
    pub ip: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LaunchRequest {
    pub world_name: String,
    pub connect_address: String,
    pub readiness_address: Option<String>,
    pub username: String,
    pub fpixel_uuid: String,
    pub access_token: String,
    pub registry_url: Option<String>,
    pub platform_api_url: Option<String>,
    #[serde(default)]
    pub relaunch_if_running: bool,
    #[serde(default)]
    pub server_list: Vec<ServerListEntry>,
    #[serde(default)]
    pub player_rank: Option<String>,
    #[serde(default)]
    pub skin_url: Option<String>,
    #[serde(default)]
    pub cape_url: Option<String>,
    #[serde(default)]
    pub skin_model: Option<String>,
    #[serde(default)]
    pub input_mode: Option<String>,
}

fn generate_ipc_token() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = Sha1::new();
    hasher.update(format!("{}-{nanos}", std::process::id()).as_bytes());
    hex::encode(hasher.finalize())
}

fn pick_free_ipc_port() -> Option<u16> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").ok()?;
    Some(listener.local_addr().ok()?.port())
}

async fn send_ipc_connect(port: u16, token: &str, address: &str, name: &str) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
    else {
        return false;
    };
    let body = serde_json::json!({
        "address": address,
        "name": name,
    });
    match client
        .post(format!("http://127.0.0.1:{port}/connect"))
        .header("X-FPixel-Token", token)
        .json(&body)
        .send()
        .await
    {
        Ok(resp) => resp.status().is_success(),
        Err(_) => false,
    }
}

async fn install_bundled_package_loader(app: &AppHandle, instance_dir: &Path) -> Option<PathBuf> {
    // Clean up any legacy Fabric client mod jar if present
    let _ = tokio::fs::remove_file(instance_dir.join("mods").join("fpixel-client-mod.jar")).await;

    let loader_dir = instance_dir.join("loader");
    tokio::fs::create_dir_all(&loader_dir).await.ok()?;
    let dest = loader_dir.join("fpixel-package-loader.jar");

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join("fpixel-package-loader.jar"));
        candidates.push(res_dir.join("fpixel-package-loader.jar"));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("fpixel-package-loader.jar"),
    );

    let dest_len = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    if dest_len == 0 {
        for src in candidates {
            if src.is_file() && tokio::fs::copy(&src, &dest).await.is_ok() {
                break;
            }
        }
    }
    let channel = option_env!("VITE_UPDATE_CHANNEL").unwrap_or("canary");
    let _ = crate::updater::sync_runtime_asset(channel, "package_loader", &dest).await;

    if dest.is_file() {
        Some(dest)
    } else {
        None
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LaunchResult {
    pub pid: u32,
    pub version_id: String,
    pub connect_address: String,
    pub minecraft_dir: String,
    pub instance_dir: String,
    pub already_running: bool,
}

#[derive(Debug, Deserialize)]
struct RegistryIndex {
    packages: Vec<RegistryPackage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RegistryPackage {
    id: String,
    name: String,
    #[serde(rename = "type")]
    pkg_type: String,
    latest: String,
    target_version: String,
    #[serde(default)]
    entrypoint: Option<String>,
    #[serde(default)]
    sha256: Option<String>,
    #[serde(default)]
    mojang_manifest: Option<MojangManifestRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MojangManifestRef {
    version_id: String,
    manifest_url: String,
    #[serde(default)]
    patch_hooks: Vec<String>,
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
    id: String,
    #[serde(rename = "mainClass")]
    main_class: String,
    #[serde(rename = "assetIndex")]
    asset_index: MojangAssetIndexRef,
    #[serde(rename = "javaVersion")]
    java_version: Option<MojangJavaVersion>,
    downloads: MojangDownloads,
    libraries: Vec<MojangLibrary>,
}

#[derive(Debug, Deserialize)]
struct MojangJavaVersion {
    #[serde(rename = "majorVersion")]
    major_version: u32,
}

#[derive(Debug, Deserialize)]
struct MojangAssetIndexRef {
    id: String,
    sha1: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct MojangDownloads {
    client: MojangArtifact,
}

#[derive(Debug, Deserialize)]
struct MojangArtifact {
    path: Option<String>,
    sha1: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct MojangLibrary {
    downloads: Option<MojangLibraryDownloads>,
    rules: Option<Vec<MojangRule>>,
}

#[derive(Debug, Deserialize)]
struct MojangLibraryDownloads {
    artifact: Option<MojangArtifact>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MojangRule {
    pub action: String,
    pub os: Option<MojangOsRule>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MojangOsRule {
    pub name: Option<String>,
    pub arch: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AssetIndexFile {
    objects: HashMap<String, AssetObject>,
}

#[derive(Debug, Deserialize)]
struct AssetObject {
    hash: String,
    size: u64,
}

pub fn parse_java_major(version_output: &str) -> Option<u32> {
    let quoted = version_output.split('"').nth(1)?;
    let mut parts = quoted.split('.');
    let first = parts.next()?.parse::<u32>().ok()?;
    if first == 1 {
        parts.next()?.parse::<u32>().ok()
    } else {
        Some(first)
    }
}

fn current_mojang_os() -> &'static str {
    if cfg!(target_os = "macos") {
        "osx"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

fn current_mojang_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "x86") {
        "x86"
    } else {
        "x86_64"
    }
}

pub fn rule_matches_platform(rule: &MojangRule, os_name: &str, arch_name: &str) -> bool {
    if let Some(os) = &rule.os {
        if let Some(name) = &os.name {
            if name != os_name {
                return false;
            }
        }
        if let Some(arch) = &os.arch {
            if arch != arch_name {
                return false;
            }
        }
    }
    true
}

pub fn rules_allow_platform(rules: &[MojangRule], os_name: &str, arch_name: &str) -> bool {
    if rules.is_empty() {
        return true;
    }
    let mut allowed = false;
    for rule in rules {
        if rule_matches_platform(rule, os_name, arch_name) {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

fn is_pid_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    #[cfg(unix)]
    {
        std::process::Command::new("kill")
            .args(["-0", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(windows)]
    {
        std::process::Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH"])
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).contains(&pid.to_string()))
            .unwrap_or(false)
    }
}

async fn terminate_pid(pid: u32) {
    if pid == 0 {
        return;
    }
    #[cfg(unix)]
    {
        let pid_str = pid.to_string();
        let _ = tokio::process::Command::new("kill")
            .args(["-TERM", &pid_str])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await;
        let deadline = Instant::now() + Duration::from_secs(4);
        while Instant::now() < deadline {
            if !is_pid_alive(pid) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
        if is_pid_alive(pid) {
            let _ = tokio::process::Command::new("kill")
                .args(["-KILL", &pid_str])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .await;
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    }
    #[cfg(windows)]
    {
        let pid_str = pid.to_string();
        let ok = tokio::process::Command::new("taskkill")
            .args(["/PID", &pid_str, "/T"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            let _ = tokio::process::Command::new("taskkill")
                .args(["/PID", &pid_str, "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .await;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

fn push_nbt_string(out: &mut Vec<u8>, s: &str) {
    let bytes = s.as_bytes();
    let len = bytes.len().min(u16::MAX as usize);
    out.extend_from_slice(&(len as u16).to_be_bytes());
    out.extend_from_slice(&bytes[..len]);
}

pub fn encode_servers_dat_nbt(entries: &[ServerListEntry]) -> Vec<u8> {
    let clean: Vec<(&str, &str)> = entries
        .iter()
        .filter_map(|e| {
            let name = e.name.trim();
            let ip = e.ip.trim();
            if name.is_empty() || ip.is_empty() {
                None
            } else {
                Some((name, ip))
            }
        })
        .collect();

    let mut out = Vec::new();
    // Root TAG_Compound("")
    out.push(0x0A);
    push_nbt_string(&mut out, "");

    // TAG_List("servers", TAG_Compound)
    out.push(0x09);
    push_nbt_string(&mut out, "servers");
    out.push(0x0A);
    out.extend_from_slice(&(clean.len() as i32).to_be_bytes());

    for (name, ip) in clean {
        // TAG_String("name")
        out.push(0x08);
        push_nbt_string(&mut out, "name");
        push_nbt_string(&mut out, name);

        // TAG_String("ip")
        out.push(0x08);
        push_nbt_string(&mut out, "ip");
        push_nbt_string(&mut out, ip);

        // TAG_Byte("acceptTextures", 1)
        out.push(0x01);
        push_nbt_string(&mut out, "acceptTextures");
        out.push(0x01);

        // TAG_Byte("hidden", 0)
        out.push(0x01);
        push_nbt_string(&mut out, "hidden");
        out.push(0x00);

        // Entry TAG_End
        out.push(0x00);
    }

    // Root TAG_End
    out.push(0x00);
    out
}

pub fn write_servers_dat(instance_dir: &Path, entries: &[ServerListEntry]) -> Result<(), String> {
    std::fs::create_dir_all(instance_dir)
        .map_err(|e| format!("Failed to create instance directory {}: {e}", instance_dir.display()))?;
    let nbt = encode_servers_dat_nbt(entries);
    let tmp_path = instance_dir.join("servers.dat.tmp");
    let final_path = instance_dir.join("servers.dat");
    std::fs::write(&tmp_path, &nbt)
        .map_err(|e| format!("Failed to write {}: {e}", tmp_path.display()))?;
    std::fs::rename(&tmp_path, &final_path)
        .map_err(|e| format!("Failed to finalize {}: {e}", final_path.display()))?;
    Ok(())
}

#[tauri::command]
pub async fn sync_multiplayer_servers(
    app: AppHandle,
    servers: Vec<ServerListEntry>,
) -> Result<(), String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let shared_instance_dir = app_data_dir.join("minecraft").join("instances").join("fpixel-v3");
    write_servers_dat(&shared_instance_dir, &servers)
}

async fn sha1_matches(path: &Path, expected_hex: &str) -> bool {
    if !path.exists() {
        return false;
    }
    let Ok(bytes) = tokio::fs::read(path).await else {
        return false;
    };
    let mut hasher = Sha1::new();
    hasher.update(&bytes);
    let actual = hex::encode(hasher.finalize());
    actual.eq_ignore_ascii_case(expected_hex)
}

async fn download_if_needed(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    expected_sha1: &str,
) -> Result<(), String> {
    if sha1_matches(dest, expected_sha1).await {
        return Ok(());
    }
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Download failed for {url}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} downloading {url}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading bytes from {url}: {e}"))?;
    let mut hasher = Sha1::new();
    hasher.update(&bytes);
    let actual = hex::encode(hasher.finalize());
    if !actual.eq_ignore_ascii_case(expected_sha1) {
        return Err(format!(
            "SHA-1 mismatch for {} (expected {expected_sha1}, got {actual})",
            dest.display()
        ));
    }
    tokio::fs::write(dest, &bytes)
        .await
        .map_err(|e| format!("Failed writing {}: {e}", dest.display()))?;
    Ok(())
}

async fn set_progress(
    app: &AppHandle,
    state: &State<'_, LauncherState>,
    status: &str,
    stage: &str,
    message: &str,
    progress: u8,
    world_name: &str,
    connect_address: &str,
    pid: Option<u32>,
    minecraft_dir: Option<String>,
) {
    {
        let mut guard = state.inner.lock().await;
        guard.status = status.to_string();
        guard.stage = stage.to_string();
        guard.message = message.to_string();
        guard.progress = progress;
        guard.world_name = Some(world_name.to_string());
        guard.connect_address = Some(connect_address.to_string());
        if pid.is_some() {
            guard.pid = pid;
        }
        if minecraft_dir.is_some() {
            guard.minecraft_dir = minecraft_dir;
        }
    }
    let _ = app.emit(
        "launch-progress",
        LaunchProgressEvent {
            status: status.to_string(),
            stage: stage.to_string(),
            message: message.to_string(),
            progress,
            world_name: world_name.to_string(),
            connect_address: connect_address.to_string(),
        },
    );
}

async fn ensure_authlib_injector(
    client: &reqwest::Client,
    libraries_dir: &Path,
) -> Result<PathBuf, String> {
    let dest = libraries_dir.join(format!("authlib-injector-{AUTHLIB_INJECTOR_VERSION}.jar"));
    if let Ok(meta) = tokio::fs::metadata(&dest).await {
        if meta.len() > 0 {
            return Ok(dest);
        }
    }
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let resp = client
        .get(AUTHLIB_INJECTOR_URL)
        .send()
        .await
        .map_err(|e| format!("Failed to download authlib-injector: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} downloading authlib-injector", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading authlib-injector bytes: {e}"))?;
    if bytes.is_empty() {
        return Err("Downloaded authlib-injector jar is empty.".to_string());
    }
    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(|e| format!("Failed writing {}: {e}", dest.display()))?;
    Ok(dest)
}

pub fn build_launch_args(
    version_id: &str,
    main_class: &str,
    classpath: &str,
    natives_dir: &Path,
    game_dir: &Path,
    assets_dir: &Path,
    asset_index_id: &str,
    username: &str,
    uuid: &str,
    access_token: &str,
    connect_address: &str,
    is_macos: bool,
    authlib_agent: Option<(&Path, &str)>,
) -> Vec<String> {
    let mut args = Vec::new();
    if let Some((jar_path, api_url)) = authlib_agent {
        let trimmed_url = api_url.trim().trim_end_matches('/');
        if !trimmed_url.is_empty() {
            args.push(format!("-javaagent:{}={}", jar_path.display(), trimmed_url));
        }
    }
    if is_macos {
        args.push("-XstartOnFirstThread".to_string());
    }
    args.push("-Xmx2G".to_string());
    args.push("-XX:StackShadowPages=32".to_string());
    args.push("--enable-native-access=ALL-UNNAMED".to_string());
    args.push("--add-exports".to_string());
    args.push("java.base/jdk.internal.misc=ALL-UNNAMED".to_string());
    args.push(format!("-Djava.library.path={}/java", natives_dir.display()));
    args.push(format!("-Djna.tmpdir={}/jna", natives_dir.display()));
    args.push(format!(
        "-Dorg.lwjgl.system.SharedLibraryExtractPath={}/lwjgl",
        natives_dir.display()
    ));
    args.push("-cp".to_string());
    args.push(classpath.to_string());
    args.push(main_class.to_string());
    args.push("--username".to_string());
    args.push(username.to_string());
    args.push("--version".to_string());
    args.push(version_id.to_string());
    args.push("--gameDir".to_string());
    args.push(game_dir.display().to_string());
    args.push("--assetsDir".to_string());
    args.push(assets_dir.display().to_string());
    args.push("--assetIndex".to_string());
    args.push(asset_index_id.to_string());
    args.push("--uuid".to_string());
    args.push(uuid.to_string());
    args.push("--accessToken".to_string());
    args.push(access_token.to_string());
    args.push("--userType".to_string());
    args.push("msa".to_string());
    args.push("--versionType".to_string());
    args.push("FPixel-v3".to_string());
    if !connect_address.trim().is_empty() {
        args.push("--quickPlayMultiplayer".to_string());
        args.push(connect_address.trim().to_string());
    }
    args
}

fn encode_varint(mut value: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity(5);
    loop {
        let mut byte = (value & 0x7f) as u8;
        value >>= 7;
        if value != 0 {
            byte |= 0x80;
        }
        out.push(byte);
        if value == 0 {
            break;
        }
    }
    out
}

fn build_slp_ping_packet(connect_address: &str) -> Vec<u8> {
    let (host, port) = match connect_address.rsplit_once(':') {
        Some((h, p)) => (h, p.parse::<u16>().unwrap_or(25565)),
        None => (connect_address, 25565),
    };
    let host_bytes = host.as_bytes();
    let mut hs_body = Vec::new();
    hs_body.extend(encode_varint(0x00));
    hs_body.extend(encode_varint(777));
    hs_body.extend(encode_varint(host_bytes.len() as u32));
    hs_body.extend_from_slice(host_bytes);
    hs_body.extend_from_slice(&port.to_be_bytes());
    hs_body.extend(encode_varint(1));

    let mut packet = Vec::new();
    packet.extend(encode_varint(hs_body.len() as u32));
    packet.extend(hs_body);
    // Status request packet: length=1, id=0x00
    packet.push(0x01);
    packet.push(0x00);
    packet
}

async fn wait_for_minecraft_server(connect_address: &str, timeout_secs: u64) -> Result<(), String> {
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    let ping = build_slp_ping_packet(connect_address);

    while Instant::now() < deadline {
        if let Ok(Ok(mut stream)) =
            tokio::time::timeout(Duration::from_secs(2), TcpStream::connect(connect_address)).await
        {
            if stream.write_all(&ping).await.is_ok() {
                let mut buf = [0u8; 64];
                if let Ok(Ok(n)) =
                    tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buf)).await
                {
                    if n > 0 {
                        return Ok(());
                    }
                }
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }

    Err(format!(
        "Timed out waiting for Minecraft server at {connect_address} to become ready ({timeout_secs}s)."
    ))
}

fn classify_minecraft_exit(exit_code: Option<i32>, success: bool) -> bool {
    if success {
        return false;
    }
    !matches!(exit_code, Some(0))
}

fn collect_crash_context(
    instance_dir: &Path,
    launched_at: std::time::SystemTime,
    stderr_tail: &str,
) -> (Option<String>, Option<String>) {
    // 1. Prefer the newest crash report created during this launch session.
    let crash_dir = instance_dir.join("crash-reports");
    if let Ok(entries) = std::fs::read_dir(&crash_dir) {
        let mut newest: Option<(std::time::SystemTime, PathBuf)> = None;
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                if let Ok(modified) = meta.modified() {
                    if modified >= launched_at {
                        match &newest {
                            Some((best_time, _)) if modified <= *best_time => {}
                            _ => newest = Some((modified, path)),
                        }
                    }
                }
            }
        }
        if let Some((_, report_path)) = newest {
            if let Ok(content) = std::fs::read_to_string(&report_path) {
                let summary: String = content.chars().take(3500).collect();
                return (Some(summary), Some(report_path.display().to_string()));
            }
        }
    }

    // 2. Fall back to JVM stderr tail if anything was emitted.
    let trimmed_stderr = stderr_tail.trim();
    if !trimmed_stderr.is_empty() {
        let summary: String = trimmed_stderr.chars().take(3500).collect();
        return (Some(summary), None);
    }

    // 3. Fall back to the tail of logs/latest.log.
    let latest_log = instance_dir.join("logs").join("latest.log");
    if let Ok(content) = std::fs::read_to_string(&latest_log) {
        let lines: Vec<&str> = content.lines().collect();
        let start = lines.len().saturating_sub(40);
        let tail = lines[start..].join("\n");
        if !tail.trim().is_empty() {
            let summary: String = tail.chars().take(3500).collect();
            return (Some(summary), Some(latest_log.display().to_string()));
        }
    }

    (None, None)
}

fn java_binary_filename() -> &'static str {
    if cfg!(target_os = "windows") {
        "java.exe"
    } else {
        "java"
    }
}

fn pick_java_binary_from_candidates(candidates: &[PathBuf]) -> PathBuf {
    for candidate in candidates {
        if candidate.is_file() {
            return crate::local_world::clean_path_for_jvm(candidate);
        }
    }
    PathBuf::from("java")
}

pub fn resolve_java_binary(app: &AppHandle) -> PathBuf {
    let exe = java_binary_filename();
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join("jre25").join("bin").join(exe));
        candidates.push(res_dir.join("jre25").join("bin").join(exe));
        candidates.push(
            res_dir
                .join("resources")
                .join("jre25")
                .join("Contents")
                .join("Home")
                .join("bin")
                .join(exe),
        );
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("jre25")
            .join("bin")
            .join(exe),
    );
    pick_java_binary_from_candidates(&candidates)
}

async fn run_java_check(app: &AppHandle) -> JavaInfo {
    let java_bin = resolve_java_binary(app);
    let mut cmd = tokio::process::Command::new(&java_bin);
    cmd.arg("-version");
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(0x08000000);
    }
    let output = cmd.output().await;
    match output {
        Ok(out) => {
            let combined = format!(
                "{}\n{}",
                String::from_utf8_lossy(&out.stderr),
                String::from_utf8_lossy(&out.stdout)
            );
            let first_line = combined
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .map(ToString::to_string);
            let major = parse_java_major(&combined);
            JavaInfo {
                available: out.status.success() && major.is_some(),
                version_raw: first_line,
                major_version: major,
            }
        }
        Err(_) => JavaInfo {
            available: false,
            version_raw: None,
            major_version: None,
        },
    }
}

#[tauri::command]
pub async fn check_java(app: AppHandle) -> Result<JavaInfo, String> {
    Ok(run_java_check(&app).await)
}

#[tauri::command]
pub async fn get_launch_status(state: State<'_, LauncherState>) -> Result<LaunchStatusSnapshot, String> {
    Ok(state.inner.lock().await.clone())
}

#[tauri::command]
pub async fn launch_minecraft(
    app: AppHandle,
    state: State<'_, LauncherState>,
    request: LaunchRequest,
) -> Result<LaunchResult, String> {
    let world_name = request.world_name.trim().to_string();
    let connect_address = request.connect_address.trim().to_string();
    if connect_address.is_empty() {
        return Err("No active connect address available. Start the cloud world first.".to_string());
    }

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let mc_dir = app_data_dir.join("minecraft");
    let mc_dir_str = mc_dir.display().to_string();
    let shared_instance_dir = mc_dir.join("instances").join("fpixel-v3");

    if !request.server_list.is_empty() {
        let _ = write_servers_dat(&shared_instance_dir, &request.server_list);
    }

    // Prevent launching duplicate Minecraft windows — first try instant in-game IPC reconnect
    // (works from both Title Screen and Multiplayer screen with zero JVM restart!).
    let existing_pid = state.inner.lock().await.pid;
    if let Some(pid) = existing_pid {
        if is_pid_alive(pid) {
            let ipc_info = state.ipc.lock().await.clone();
            if let Some((ipc_port, ipc_token)) = ipc_info {
                if send_ipc_connect(ipc_port, &ipc_token, &connect_address, &world_name).await {
                    set_progress(
                        &app,
                        &state,
                        "running",
                        "Reconnected",
                        &format!("Connecting in-game to {world_name} ({connect_address})"),
                        100,
                        &world_name,
                        &connect_address,
                        Some(pid),
                        Some(mc_dir_str.clone()),
                    )
                    .await;
                    return Ok(LaunchResult {
                        pid,
                        version_id: "26.3".to_string(),
                        connect_address,
                        minecraft_dir: mc_dir_str,
                        instance_dir: shared_instance_dir.display().to_string(),
                        already_running: true,
                    });
                }
            }
            if request.relaunch_if_running {
                state.suppressed_exit_pid.store(pid, Ordering::SeqCst);
                *state.ipc.lock().await = None;
                {
                    let mut snapshot = state.inner.lock().await;
                    if snapshot.pid == Some(pid) {
                        snapshot.pid = None;
                    }
                }
                set_progress(
                    &app,
                    &state,
                    "launching",
                    "Reconnecting",
                    "Closing idle Minecraft window to connect...",
                    10,
                    &world_name,
                    &connect_address,
                    None,
                    Some(mc_dir_str.clone()),
                )
                .await;
                terminate_pid(pid).await;
            } else {
                set_progress(
                    &app,
                    &state,
                    "running",
                    "Already running",
                    &format!("Minecraft is already running (PID {pid}). Target: {connect_address}"),
                    100,
                    &world_name,
                    &connect_address,
                    Some(pid),
                    Some(mc_dir_str.clone()),
                )
                .await;
                return Ok(LaunchResult {
                    pid,
                    version_id: "26.3".to_string(),
                    connect_address,
                    minecraft_dir: mc_dir_str,
                    instance_dir: shared_instance_dir.display().to_string(),
                    already_running: true,
                });
            }
        }
    }

    set_progress(
        &app,
        &state,
        "launching",
        "Checking Java",
        "Checking installed Java runtime...",
        5,
        &world_name,
        &connect_address,
        None,
        Some(mc_dir_str.clone()),
    )
    .await;

    let java = run_java_check(&app).await;
    if !java.available {
        let err = "Java runtime not found. Install Java 25 (or reinstall FPixel Launcher with bundled JRE 25) and try again.".to_string();
        set_progress(
            &app,
            &state,
            "error",
            "Java missing",
            &err,
            0,
            &world_name,
            &connect_address,
            None,
            Some(mc_dir_str),
        )
        .await;
        return Err(err);
    }

    let result = execute_launch(
        &app,
        &state,
        &mc_dir,
        &request,
        java.major_version.unwrap_or(0),
    )
    .await;

    if let Err(ref err) = result {
        set_progress(
            &app,
            &state,
            "error",
            "Launch failed",
            err,
            0,
            &world_name,
            &connect_address,
            None,
            Some(mc_dir_str),
        )
        .await;
    }
    result
}

async fn execute_launch(
    app: &AppHandle,
    state: &State<'_, LauncherState>,
    mc_dir: &Path,
    request: &LaunchRequest,
    java_major: u32,
) -> Result<LaunchResult, String> {
    let world_name = request.world_name.trim();
    let connect_address = request.connect_address.trim();
    let registry_url = request
        .registry_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_REGISTRY_URL);

    let client = reqwest::Client::builder()
        .user_agent("fpixel-launcher/0.1.0")
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    set_progress(
        app,
        state,
        "launching",
        "Fetching manifest",
        "Loading FPixel package registry & Mojang 26.3 manifest...",
        15,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;

    let registry: RegistryIndex = client
        .get(registry_url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch package registry: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Package registry returned error: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid registry.json: {e}"))?;

    let base_pkg = registry
        .packages
        .iter()
        .find(|p| p.id == "fpixel-minecraft-base" || p.pkg_type == "base")
        .ok_or_else(|| "Registry is missing fpixel-minecraft-base entry.".to_string())?;
    let loader_pkg = registry
        .packages
        .iter()
        .find(|p| p.id == "fpixel-package-loader" || p.pkg_type == "loader")
        .cloned();

    let manifest_ref = base_pkg
        .mojang_manifest
        .as_ref()
        .ok_or_else(|| "fpixel-minecraft-base is missing mojang_manifest metadata.".to_string())?;
    let target_version = manifest_ref.version_id.clone();
    let manifest_url = if manifest_ref.manifest_url.trim().is_empty() {
        DEFAULT_MOJANG_MANIFEST_URL
    } else {
        manifest_ref.manifest_url.as_str()
    };

    let mojang_manifest: MojangVersionManifest = client
        .get(manifest_url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch Mojang version manifest: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Mojang manifest returned error: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid Mojang manifest JSON: {e}"))?;

    let version_entry = mojang_manifest
        .versions
        .iter()
        .find(|v| v.id == target_version)
        .ok_or_else(|| format!("Minecraft version {target_version} not found in Mojang manifest."))?;

    let version_dir = mc_dir.join("versions").join(&target_version);
    tokio::fs::create_dir_all(&version_dir)
        .await
        .map_err(|e| format!("Failed creating version dir: {e}"))?;
    let version_json_path = version_dir.join(format!("{target_version}.json"));

    let version_json_bytes = client
        .get(&version_entry.url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch Mojang {target_version}.json: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Mojang {target_version}.json returned error: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Failed reading {target_version}.json: {e}"))?;
    tokio::fs::write(&version_json_path, &version_json_bytes)
        .await
        .map_err(|e| format!("Failed caching {target_version}.json: {e}"))?;

    let detail: MojangVersionDetail = serde_json::from_slice(&version_json_bytes)
        .map_err(|e| format!("Invalid {target_version}.json metadata: {e}"))?;

    let required_java = detail
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or(21);
    if java_major < required_java {
        return Err(format!(
            "Minecraft {} requires Java {required_java}+ (found Java {java_major}). Please install Java {required_java}.",
            detail.id
        ));
    }

    set_progress(
        app,
        state,
        "launching",
        "Downloading client/libraries",
        &format!("Verifying Minecraft {} client.jar...", detail.id),
        25,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;

    let client_jar_path = version_dir.join(format!("{}.jar", detail.id));
    download_if_needed(
        &client,
        &detail.downloads.client.url,
        &client_jar_path,
        &detail.downloads.client.sha1,
    )
    .await?;

    let os_name = current_mojang_os();
    let arch_name = current_mojang_arch();
    let libraries_dir = mc_dir.join("libraries");

    let mut lib_tasks: Vec<(String, PathBuf, String)> = Vec::new();
    let mut classpath_entries: Vec<String> = Vec::new();

    for lib in &detail.libraries {
        if let Some(rules) = &lib.rules {
            if !rules_allow_platform(rules, os_name, arch_name) {
                continue;
            }
        }
        if let Some(downloads) = &lib.downloads {
            if let Some(artifact) = &downloads.artifact {
                if let Some(rel_path) = &artifact.path {
                    let dest = libraries_dir.join(rel_path);
                    classpath_entries.push(dest.display().to_string());
                    lib_tasks.push((artifact.url.clone(), dest, artifact.sha1.clone()));
                }
            }
        }
    }
    classpath_entries.push(client_jar_path.display().to_string());

    let total_libs = lib_tasks.len();
    set_progress(
        app,
        state,
        "launching",
        "Downloading client/libraries",
        &format!("Downloading/verifying {total_libs} libraries..."),
        40,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;

    let lib_results = stream::iter(lib_tasks)
        .map(|(url, dest, sha1)| {
            let client = client.clone();
            async move { download_if_needed(&client, &url, &dest, &sha1).await }
        })
        .buffer_unordered(16)
        .collect::<Vec<_>>()
        .await;
    for res in lib_results {
        res?;
    }

    set_progress(
        app,
        state,
        "launching",
        "Downloading assets",
        "Checking Minecraft assets index & objects...",
        60,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;

    let assets_dir = mc_dir.join("assets");
    let asset_index_path = assets_dir
        .join("indexes")
        .join(format!("{}.json", detail.asset_index.id));
    download_if_needed(
        &client,
        &detail.asset_index.url,
        &asset_index_path,
        &detail.asset_index.sha1,
    )
    .await?;

    let asset_index_raw = tokio::fs::read_to_string(&asset_index_path)
        .await
        .map_err(|e| format!("Failed reading asset index: {e}"))?;
    let asset_index: AssetIndexFile = serde_json::from_str(&asset_index_raw)
        .map_err(|e| format!("Invalid asset index JSON: {e}"))?;

    let objects_dir = assets_dir.join("objects");
    let mut unique_objects: HashMap<String, u64> = HashMap::new();
    for obj in asset_index.objects.values() {
        unique_objects.insert(obj.hash.clone(), obj.size);
    }

    let mut missing_assets: Vec<(String, PathBuf, String)> = Vec::new();
    for (hash, size) in unique_objects {
        if hash.len() < 2 {
            continue;
        }
        let prefix = &hash[..2];
        let dest = objects_dir.join(prefix).join(&hash);
        if let Ok(meta) = tokio::fs::metadata(&dest).await {
            if meta.len() == size {
                continue;
            }
        }
        let url = format!("{MOJANG_RESOURCES_BASE_URL}/{prefix}/{hash}");
        missing_assets.push((url, dest, hash));
    }

    if !missing_assets.is_empty() {
        let count = missing_assets.len();
        set_progress(
            app,
            state,
            "launching",
            "Downloading assets",
            &format!("Downloading {count} missing asset objects..."),
            72,
            world_name,
            connect_address,
            None,
            None,
        )
        .await;

        let asset_results = stream::iter(missing_assets)
            .map(|(url, dest, sha1)| {
                let client = client.clone();
                async move { download_if_needed(&client, &url, &dest, &sha1).await }
            })
            .buffer_unordered(24)
            .collect::<Vec<_>>()
            .await;
        for res in asset_results {
            res?;
        }
    }

    set_progress(
        app,
        state,
        "launching",
        "Preparing FPixel Loader",
        "Preparing instance directory & FPixel Package Loader...",
        85,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;

    // Single unified FPixel v3 instance shared across all worlds and gamemodes
    let instance_dir = mc_dir.join("instances").join("fpixel-v3");
    let lua_mods_dir = instance_dir.join("mods").join("lua");
    let natives_dir = version_dir.join("natives");
    tokio::fs::create_dir_all(&lua_mods_dir)
        .await
        .map_err(|e| format!("Failed creating instance Lua mods dir: {e}"))?;
    tokio::fs::create_dir_all(natives_dir.join("java"))
        .await
        .map_err(|e| format!("Failed creating natives dir: {e}"))?;
    tokio::fs::create_dir_all(natives_dir.join("jna"))
        .await
        .map_err(|e| format!("Failed creating jna dir: {e}"))?;
    tokio::fs::create_dir_all(natives_dir.join("lwjgl"))
        .await
        .map_err(|e| format!("Failed creating lwjgl dir: {e}"))?;

    if let Some(loader) = loader_pkg {
        let meta_path = instance_dir.join("fpixel-loader.json");
        let meta_json = serde_json::to_string_pretty(&loader)
            .map_err(|e| format!("Failed serializing loader metadata: {e}"))?;
        tokio::fs::write(&meta_path, meta_json)
            .await
            .map_err(|e| format!("Failed writing fpixel-loader.json: {e}"))?;

        let bootstrap_path = lua_mods_dir.join("bootstrap.lua");
        if !bootstrap_path.exists() {
            let content = format!(
                "-- FPixel Package Loader bootstrap ({} v{})\n-- Target Minecraft: {}\nreturn {{\n  loader_id = {:?},\n  loader_version = {:?},\n  target_version = {:?},\n}}\n",
                loader.id, loader.latest, loader.target_version, loader.id, loader.latest, loader.target_version
            );
            tokio::fs::write(&bootstrap_path, content)
                .await
                .map_err(|e| format!("Failed writing bootstrap.lua: {e}"))?;
        }
    }

    set_progress(
        app,
        state,
        "launching",
        "Waiting for server",
        &format!("Waiting for Minecraft server at {connect_address} to finish booting..."),
        90,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;

    let readiness_address = request
        .readiness_address
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(backend_addr) = readiness_address {
        if backend_addr != connect_address {
            wait_for_minecraft_server(backend_addr, 60).await?;
            wait_for_minecraft_server(connect_address, 15).await?;
        } else {
            wait_for_minecraft_server(connect_address, 45).await?;
        }
    } else {
        wait_for_minecraft_server(connect_address, 45).await?;
    }

    set_progress(
        app,
        state,
        "launching",
        "Launching Minecraft...",
        &format!("Starting Minecraft {} and connecting to {connect_address}...", detail.id),
        95,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;

    let authlib_api_url = request
        .platform_api_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let authlib_jar_path = if authlib_api_url.is_some() {
        ensure_authlib_injector(&client, &libraries_dir).await.ok()
    } else {
        None
    };
    let authlib_agent = match (&authlib_jar_path, authlib_api_url) {
        (Some(jar), Some(url)) => Some((jar.as_path(), url)),
        _ => None,
    };

    set_progress(
        app,
        state,
        "launching",
        "Installing visuals",
        "Applying FPixel Default Dark Mode resource pack...",
        86,
        world_name,
        connect_address,
        None,
        None,
    )
    .await;
    install_bundled_default_resource_pack(app, &instance_dir).await;

    let loader_jar = install_bundled_package_loader(app, &instance_dir).await;
    let mut extra_jvm_args: Vec<String> = Vec::new();
    let mut ipc_creds: Option<(u16, String)> = None;

    if let Some(loader_path) = loader_jar {
        extra_jvm_args.push(format!("-javaagent:{}", loader_path.display()));
        if let Some(port) = pick_free_ipc_port() {
            let token = generate_ipc_token();
            extra_jvm_args.push(format!("-Dfpixel.ipc.port={port}"));
            extra_jvm_args.push(format!("-Dfpixel.ipc.token={token}"));
            ipc_creds = Some((port, token));
        }
        let proxy_addr = if !connect_address.starts_with("127.0.0.1")
            && !connect_address.starts_with("localhost")
        {
            connect_address
        } else {
            "fpixel.nl:25565"
        };
        extra_jvm_args.push(format!("-Dfpixel.proxy.address={proxy_addr}"));
        if !world_name.is_empty() {
            extra_jvm_args.push(format!("-Dfpixel.world.name={world_name}"));
        }
        if let Some(api_url) = request.platform_api_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            extra_jvm_args.push(format!("-Dfpixel.platform.url={api_url}"));
        }
        if let Some(rank) = request.player_rank.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            extra_jvm_args.push(format!("-Dfpixel.rank={rank}"));
        }
        if let Some(skin_url) = request.skin_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            extra_jvm_args.push(format!("-Dfpixel.skin.url={skin_url}"));
        }
        if let Some(cape_url) = request.cape_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            extra_jvm_args.push(format!("-Dfpixel.cape.url={cape_url}"));
        }
        if let Some(skin_model) = request.skin_model.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            extra_jvm_args.push(format!("-Dfpixel.skin.model={skin_model}"));
        }
        let input_mode = request
            .input_mode
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Keyboard & Mouse");
        extra_jvm_args.push(format!("-Dfpixel.input.mode={input_mode}"));
    }

    let cp_sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let classpath = classpath_entries.join(cp_sep);
    let mut jvm_and_game_args = build_launch_args(
        &detail.id,
        &detail.main_class,
        &classpath,
        &natives_dir,
        &instance_dir,
        &assets_dir,
        &detail.asset_index.id,
        &request.username,
        &request.fpixel_uuid,
        &request.access_token,
        connect_address,
        cfg!(target_os = "macos"),
        authlib_agent,
    );
    if !extra_jvm_args.is_empty() {
        if let Some(cp_pos) = jvm_and_game_args.iter().position(|a| a == "-cp") {
            jvm_and_game_args.splice(cp_pos..cp_pos, extra_jvm_args);
        }
    }

    *state.ipc.lock().await = ipc_creds;

    let java_bin = resolve_java_binary(&app);
    let launched_at = std::time::SystemTime::now();
    let mut child = tokio::process::Command::new(&java_bin)
        .args(&jvm_and_game_args)
        .current_dir(&instance_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn Minecraft JVM process: {e}"))?;

    let pid = child.id().unwrap_or(0);
    let stderr_pipe = child.stderr.take();
    let stderr_handle = tokio::spawn(async move {
        let mut buf: Vec<u8> = Vec::new();
        if let Some(mut pipe) = stderr_pipe {
            let mut chunk = [0u8; 1024];
            while let Ok(n) = pipe.read(&mut chunk).await {
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
                if buf.len() > 4096 {
                    let drop_count = buf.len() - 4096;
                    buf.drain(0..drop_count);
                }
            }
        }
        String::from_utf8_lossy(&buf).into_owned()
    });

    set_progress(
        app,
        state,
        "running",
        "Running",
        &format!("Minecraft {} running (PID {pid}) → {connect_address}", detail.id),
        100,
        world_name,
        connect_address,
        Some(pid),
        Some(mc_dir.display().to_string()),
    )
    .await;

    let app_handle = app.clone();
    let watch_world = world_name.to_string();
    let watch_version = detail.id.clone();
    let watch_connect = connect_address.to_string();
    let watch_instance_dir = instance_dir.clone();
    tokio::spawn(async move {
        let wait_result = child.wait().await;
        let stderr_tail = stderr_handle.await.unwrap_or_default();

        let launcher_state = app_handle.state::<LauncherState>();
        if launcher_state
            .suppressed_exit_pid
            .compare_exchange(pid, 0, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            return;
        }

        let (exit_code, success) = match wait_result {
            Ok(status) => (status.code(), status.success()),
            Err(_) => (None, false),
        };
        let crashed = classify_minecraft_exit(exit_code, success);

        let (crash_summary, crash_report_path) = if crashed {
            collect_crash_context(&watch_instance_dir, launched_at, &stderr_tail)
        } else {
            (None, None)
        };

        {
            let mut snapshot = launcher_state.inner.lock().await;
            if snapshot.pid == Some(pid) {
                snapshot.pid = None;
            }
            if crashed {
                snapshot.status = "error".to_string();
                snapshot.stage = "Crashed".to_string();
                snapshot.message = format!(
                    "Minecraft {} crashed (exit code: {}).",
                    watch_version,
                    exit_code.map_or_else(|| "unknown".to_string(), |c| c.to_string())
                );
                snapshot.progress = 0;
            } else {
                snapshot.status = "idle".to_string();
                snapshot.stage = "Closed".to_string();
                snapshot.message = format!("Minecraft {} closed.", watch_version);
                snapshot.progress = 0;
            }
        }

        let _ = app_handle.emit(
            "launch-progress",
            LaunchProgressEvent {
                status: if crashed { "error" } else { "idle" }.to_string(),
                stage: if crashed { "Crashed" } else { "Closed" }.to_string(),
                message: if crashed {
                    format!(
                        "Minecraft {} crashed (exit code: {}).",
                        watch_version,
                        exit_code.map_or_else(|| "unknown".to_string(), |c| c.to_string())
                    )
                } else {
                    format!("Minecraft {} closed.", watch_version)
                },
                progress: 0,
                world_name: watch_world.clone(),
                connect_address: watch_connect,
            },
        );

        if crashed {
            if let Some(win) = app_handle.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }

        let _ = app_handle.emit(
            "minecraft-exited",
            MinecraftExitedEvent {
                pid,
                world_name: watch_world,
                version_id: watch_version,
                exit_code,
                crashed,
                crash_summary,
                crash_report_path,
            },
        );
    });

    Ok(LaunchResult {
        pid,
        version_id: detail.id,
        connect_address: connect_address.to_string(),
        minecraft_dir: mc_dir.display().to_string(),
        instance_dir: instance_dir.display().to_string(),
        already_running: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_modern_and_legacy_java_versions() {
        assert_eq!(parse_java_major("openjdk version \"25.0.4.1\" 2026-08-18"), Some(25));
        assert_eq!(parse_java_major("java version \"21.0.2\""), Some(21));
        assert_eq!(parse_java_major("java version \"1.8.0_402\""), Some(8));
        assert_eq!(parse_java_major("invalid output"), None);
    }

    #[test]
    fn evaluates_mojang_platform_rules() {
        let osx_only = vec![MojangRule {
            action: "allow".to_string(),
            os: Some(MojangOsRule {
                name: Some("osx".to_string()),
                arch: None,
            }),
        }];
        assert!(rules_allow_platform(&osx_only, "osx", "arm64"));
        assert!(!rules_allow_platform(&osx_only, "windows", "x86_64"));
    }

    #[test]
    fn builds_quick_play_launch_args() {
        let args = build_launch_args(
            "26.3",
            "net.minecraft.client.main.Main",
            "/a.jar:/b.jar",
            Path::new("/mc/natives"),
            Path::new("/mc/instances/survival"),
            Path::new("/mc/assets"),
            "34",
            "Jay_V0",
            "a747e018-6141-486e-90a4-659a097178fb",
            "token123",
            "127.0.0.1:55000",
            true,
            None,
        );
        assert!(args.contains(&"-XstartOnFirstThread".to_string()));
        assert!(!args.iter().any(|a| a.starts_with("-javaagent:")));
        let idx = args
            .iter()
            .position(|a| a == "--quickPlayMultiplayer")
            .expect("missing quickPlayMultiplayer");
        assert_eq!(args.get(idx + 1).map(String::as_str), Some("127.0.0.1:55000"));
    }

    #[test]
    fn includes_authlib_injector_javaagent_when_configured() {
        let args = build_launch_args(
            "26.3",
            "net.minecraft.client.main.Main",
            "/a.jar:/b.jar",
            Path::new("/mc/natives"),
            Path::new("/mc/instances/fpixel-v3"),
            Path::new("/mc/assets"),
            "34",
            "Jay_V0",
            "a747e018-6141-486e-90a4-659a097178fb",
            "token123",
            "127.0.0.1:55000",
            true,
            Some((
                Path::new("/mc/libraries/authlib-injector-1.2.8.jar"),
                "http://127.0.0.1:3000/",
            )),
        );
        assert_eq!(
            args.first().map(String::as_str),
            Some("-javaagent:/mc/libraries/authlib-injector-1.2.8.jar=http://127.0.0.1:3000")
        );
    }

    #[test]
    fn classifies_clean_exit_vs_crash() {
        assert!(!classify_minecraft_exit(Some(0), true));
        assert!(classify_minecraft_exit(Some(1), false));
        assert!(classify_minecraft_exit(Some(137), false));
        assert!(classify_minecraft_exit(None, false));
    }

    #[test]
    fn collects_newest_crash_report_or_stderr_fallback() {
        let tmp = std::env::temp_dir().join(format!("fpixel-crash-test-{}", std::process::id()));
        let crash_dir = tmp.join("crash-reports");
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&crash_dir).unwrap();

        let before = std::time::SystemTime::now() - std::time::Duration::from_secs(2);
        let report_file = crash_dir.join("crash-2026-test.txt");
        std::fs::write(&report_file, "---- Minecraft Crash Report ----\nNullPointerException").unwrap();

        let (summary, path) = collect_crash_context(&tmp, before, "fallback stderr");
        assert!(summary.unwrap().contains("NullPointerException"));
        assert!(path.unwrap().contains("crash-2026-test.txt"));

        let _ = std::fs::remove_dir_all(&crash_dir);
        let (fallback, fallback_path) = collect_crash_context(&tmp, before, "fatal jvm error");
        assert_eq!(fallback.as_deref(), Some("fatal jvm error"));
        assert!(fallback_path.is_none());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn encodes_servers_dat_nbt_with_entries() {
        let nbt = encode_servers_dat_nbt(&[
            ServerListEntry {
                name: "FPixel v3 Network".to_string(),
                ip: "fpixel.nl:25565".to_string(),
            },
            ServerListEntry {
                name: "  ".to_string(),
                ip: "ignored:25565".to_string(),
            },
            ServerListEntry {
                name: "FPixel · Testing".to_string(),
                ip: "fpixel.nl:25565".to_string(),
            },
        ]);

        // Root TAG_Compound("") + TAG_List("servers", TAG_Compound, count=2)
        assert_eq!(&nbt[0..3], &[0x0A, 0x00, 0x00]);
        assert_eq!(&nbt[3..13], &[0x09, 0x00, 0x07, b's', b'e', b'r', b'v', b'e', b'r', b's']);
        assert_eq!(nbt[13], 0x0A);
        assert_eq!(&nbt[14..18], &2i32.to_be_bytes());
        assert_eq!(*nbt.last().unwrap(), 0x00);

        let as_lossy = String::from_utf8_lossy(&nbt);
        assert!(as_lossy.contains("FPixel v3 Network"));
        assert!(as_lossy.contains("fpixel.nl:25565"));
        assert!(as_lossy.contains("FPixel · Testing"));
        assert!(as_lossy.contains("acceptTextures"));
        assert!(as_lossy.contains("hidden"));
        assert!(!as_lossy.contains("ignored:25565"));
    }

    #[test]
    fn generates_distinct_hex_ipc_tokens() {
        let t = generate_ipc_token();
        assert_eq!(t.len(), 40);
        assert!(t.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn enables_resource_pack_in_options_txt_idempotently() {
        let pack_id = "file/FPixel-Default-Dark-26.3.zip";

        // Empty options.txt
        let empty = enable_resource_pack_in_options_txt("", pack_id);
        assert_eq!(
            empty,
            "resourcePacks:[\"vanilla\",\"file/FPixel-Default-Dark-26.3.zip\"]\n"
        );

        // Existing vanilla-only options.txt
        let with_vanilla = enable_resource_pack_in_options_txt(
            "fov:0.0\nresourcePacks:[\"vanilla\"]\nguiScale:2\n",
            pack_id,
        );
        assert!(with_vanilla.contains("fov:0.0\n"));
        assert!(with_vanilla.contains("resourcePacks:[\"vanilla\",\"file/FPixel-Default-Dark-26.3.zip\"]\n"));
        assert!(with_vanilla.contains("guiScale:2\n"));

        // Idempotent when already enabled + preserves other user packs
        let with_user = "resourcePacks:[\"vanilla\",\"file/CustomPack.zip\",\"file/FPixel-Default-Dark-26.3.zip\"]\n";
        let again = enable_resource_pack_in_options_txt(with_user, pack_id);
        assert_eq!(again, with_user);

        // Strips legacy VanillaTweaks pack id and appends bundled default without removing user packs
        let with_legacy = "resourcePacks:[\"vanilla\",\"file/FPixel-VanillaTweaks-26.3.zip\",\"file/CustomPack.zip\"]\n";
        let migrated = enable_resource_pack_in_options_txt(with_legacy, pack_id);
        assert_eq!(
            migrated,
            "resourcePacks:[\"vanilla\",\"file/CustomPack.zip\",\"file/FPixel-Default-Dark-26.3.zip\"]\n"
        );
    }

    #[test]
    fn resolves_bundled_java_binary_or_falls_back_to_path() {
        let missing = vec![
            PathBuf::from("/nonexistent/fpixel/jre25/bin/java"),
            PathBuf::from("/also-missing/jre25/bin/java"),
        ];
        assert_eq!(pick_java_binary_from_candidates(&missing), PathBuf::from("java"));

        let tmp = std::env::temp_dir().join(format!("fpixel-java-test-{}", generate_ipc_token()));
        let bin_dir = tmp.join("bin");
        std::fs::create_dir_all(&bin_dir).unwrap();
        let fake_java = bin_dir.join(java_binary_filename());
        std::fs::write(&fake_java, b"").unwrap();

        let found = pick_java_binary_from_candidates(&[
            PathBuf::from("/nonexistent/jre25/bin/java"),
            fake_java.clone(),
        ]);
        assert_eq!(found, crate::local_world::clean_path_for_jvm(&fake_java));
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
