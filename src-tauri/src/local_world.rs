use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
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

const PAPER_TARGET_VERSION: &str = "26.3";
const PAPER_API_URL: &str = "https://fill.papermc.io/v3/projects/paper/versions/26.3/builds";
const VOID_GENERATOR_SETTINGS: &str = r#"{"biome":"minecraft:the_void","layers":[{"block":"minecraft:air","height":1}],"features":false,"lakes":false,"structure_overrides":[]}"#;

#[derive(Debug, Clone, Deserialize)]
pub struct LocalWorldStartRequest {
    pub world_id: String,
    pub template_id: Option<String>,
    pub seed: Option<String>,
    pub gamemode: Option<String>,
    pub difficulty: Option<String>,
    pub pvp: Option<bool>,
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
    stdin: Option<ChildStdin>,
    child: Child,
}

#[derive(Default)]
pub struct LocalWorldState {
    inner: Mutex<HashMap<String, RunningLocalWorld>>,
}

#[derive(Debug, Deserialize)]
struct PaperBuildEntry {
    #[serde(default)]
    downloads: HashMap<String, PaperDownload>,
}

#[derive(Debug, Deserialize)]
struct PaperDownload {
    url: String,
    #[serde(default)]
    checksums: Option<PaperChecksums>,
}

#[derive(Debug, Deserialize)]
struct PaperChecksums {
    sha256: Option<String>,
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

pub fn render_paper_global_yml(forwarding_secret: &str) -> String {
    let secret = forwarding_secret.trim();
    if secret.is_empty() {
        return "proxies:\n  velocity:\n    enabled: false\n".to_string();
    }
    format!(
        "proxies:\n  velocity:\n    enabled: true\n    online-mode: true\n    secret: \"{secret}\"\n"
    )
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

async fn ensure_java_available() -> Result<(), String> {
    let out = Command::new("java")
        .arg("-version")
        .output()
        .await
        .map_err(|_| {
            "Java is not installed or not in PATH. Install Java 25 to host local singleplayer worlds."
                .to_string()
        })?;
    if !out.status.success() {
        return Err("Java runtime failed to execute (java -version).".to_string());
    }
    Ok(())
}

async fn ensure_paper_jar(app_data_dir: &Path) -> Result<PathBuf, String> {
    let cache_dir = app_data_dir
        .join("server-cache")
        .join(format!("paper-{PAPER_TARGET_VERSION}"));
    std::fs::create_dir_all(&cache_dir)
        .map_err(|e| format!("Failed to create Paper cache directory: {e}"))?;
    let jar_path = cache_dir.join("paper.jar");
    if let Ok(meta) = std::fs::metadata(&jar_path) {
        if meta.len() > 0 {
            return Ok(jar_path);
        }
    }

    let client = reqwest::Client::builder()
        .user_agent("FPixel-v3-Launcher/1.0")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let builds: Vec<PaperBuildEntry> = client
        .get(PAPER_API_URL)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch Paper {PAPER_TARGET_VERSION} metadata: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Paper API returned an error: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Failed to parse Paper builds JSON: {e}"))?;

    let download = builds
        .into_iter()
        .next()
        .and_then(|b| b.downloads.into_iter().find(|(k, _)| k == "server:default").map(|(_, v)| v))
        .ok_or_else(|| format!("Could not resolve Paper {PAPER_TARGET_VERSION} download URL"))?;

    let bytes = client
        .get(&download.url)
        .send()
        .await
        .map_err(|e| format!("Failed downloading Paper {PAPER_TARGET_VERSION}: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Paper download returned an error: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Failed reading Paper download bytes: {e}"))?;

    if let Some(expected_sha) = download
        .checksums
        .and_then(|c| c.sha256)
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
    {
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let actual_sha = hex::encode(hasher.finalize());
        if actual_sha != expected_sha {
            return Err(format!(
                "Paper {PAPER_TARGET_VERSION} SHA-256 mismatch (expected {expected_sha}, got {actual_sha})"
            ));
        }
    }

    let tmp_path = cache_dir.join("paper.jar.tmp");
    tokio::fs::write(&tmp_path, &bytes)
        .await
        .map_err(|e| format!("Failed writing cached paper.jar: {e}"))?;
    tokio::fs::rename(&tmp_path, &jar_path)
        .await
        .map_err(|e| format!("Failed finalizing cached paper.jar: {e}"))?;

    Ok(jar_path)
}

async fn wait_for_local_tcp(port: u16, child: &mut Child, timeout_secs: u64) -> Result<(), String> {
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    while Instant::now() < deadline {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!(
                "Local Paper {PAPER_TARGET_VERSION} exited early while starting (status: {status})."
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
        "Timed out waiting for local Paper {PAPER_TARGET_VERSION} on 127.0.0.1:{port} ({timeout_secs}s)."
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
    ensure_java_available().await?;

    let mut preopened_tunnel: Option<tunnel::OpenedTunnel> = None;
    let mut tunnel_error: Option<String> = None;

    // Reuse an already-running local Paper subprocess for this world when its Velocity
    // forwarding mode matches; restart it cleanly if we need to enable forwarding.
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
                    ))
                } else {
                    map.remove(&world_id);
                    None
                }
            } else {
                None
            }
        };

        if let Some((port, pid, world_dir, existing_secret)) = existing_info {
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

            if opened.is_some() && desired_secret != existing_secret.as_str() {
                // Local Paper was started with a different Velocity forwarding secret (e.g. offline mode);
                // shut it down and fall through to restart with the active tunnel's secret.
                eprintln!("[local_world] restarting {world_id} to apply Velocity forwarding secret");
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
                    container_name: format!("paper-pid-{pid}"),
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

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let paper_jar = ensure_paper_jar(&app_data_dir).await?;

    let world_dir = app_data_dir.join("singleplayer-worlds").join(&world_id);
    std::fs::create_dir_all(world_dir.join("config"))
        .map_err(|e| format!("Failed to create local singleplayer directory: {e}"))?;
    cleanup_orphaned_world_process(&world_dir).await;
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
    std::fs::write(
        world_dir.join("config").join("paper-global.yml"),
        render_paper_global_yml(forwarding_secret),
    )
    .map_err(|e| format!("Failed writing config/paper-global.yml: {e}"))?;

    let mut cmd = Command::new("java");
    cmd.args(["-Xms512M", "-Xmx1536M", "-jar"])
        .arg(&paper_jar)
        .arg("--nogui")
        .current_dir(&world_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);

    #[cfg(target_os = "windows")]
    {
        // CREATE_NO_WINDOW = 0x08000000
        cmd.creation_flags(0x08000000);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch local Paper {PAPER_TARGET_VERSION} server: {e}"))?;
    let pid = child.id().unwrap_or(0);
    let pid_path = world_dir.join("server.pid");
    if pid > 0 {
        let _ = tokio::fs::write(&pid_path, pid.to_string()).await;
    }
    let stdin = child.stdin.take();

    if let Some(ref t) = opened_tunnel {
        t.set_local_port(port);
    }

    if let Err(err) = wait_for_local_tcp(port, &mut child, 90).await {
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
            stdin,
            child,
        },
    );

    Ok(LocalWorldEndpoint {
        world_id,
        container_name: format!("paper-pid-{pid}"),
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
    fn renders_paper_global_yml_with_and_without_secret() {
        let disabled = render_paper_global_yml("");
        assert!(disabled.contains("enabled: false"));

        let enabled = render_paper_global_yml("my-secret-123");
        assert!(enabled.contains("enabled: true"));
        assert!(enabled.contains("online-mode: true"));
        assert!(enabled.contains("secret: \"my-secret-123\""));
    }
}
