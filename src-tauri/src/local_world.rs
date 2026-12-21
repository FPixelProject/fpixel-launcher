use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tokio::process::Command;

use crate::tunnel::{self, TunnelState};

const DEFAULT_RUNTIME_IMAGE: &str = "fpixel-world-runtime:local-dev";
const DEFAULT_SERVER_CACHE_VOLUME: &str = "fpixel_local_server_cache";
const DEFAULT_CONTAINER_PORT: u16 = 25565;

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
}

pub fn sanitize_container_name(world_id: &str) -> String {
    let safe: String = world_id
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-' {
                c
            } else {
                '-'
            }
        })
        .collect();
    format!("fpixel-sp-{safe}")
}

pub fn build_local_world_env(request: &LocalWorldStartRequest) -> Vec<String> {
    let mut env = vec![
        format!("FPIXEL_WORLD_ID={}", request.world_id.trim()),
        "FPIXEL_WORLD_DIR=/cloud-worlds".to_string(),
        "FPIXEL_SERVER_CACHE_DIR=/server-cache".to_string(),
        "FPIXEL_TARGET_VERSION=26.3".to_string(),
        format!("SERVER_PORT={DEFAULT_CONTAINER_PORT}"),
        "EULA=TRUE".to_string(),
        "JAVA_XMS=512M".to_string(),
        "JAVA_XMX=1536M".to_string(),
    ];

    let template = request.template_id.as_deref().unwrap_or("survival_base");
    if template == "creative_plot" {
        env.push("FPIXEL_LEVEL_TYPE=minecraft:flat".to_string());
    } else if template == "void_arena" {
        env.push("FPIXEL_LEVEL_TYPE=minecraft:flat".to_string());
        env.push(
            r#"FPIXEL_GENERATOR_SETTINGS={"biome":"minecraft:the_void","layers":[{"block":"minecraft:air","height":1}],"features":false,"lakes":false,"structure_overrides":[]}"#.to_string(),
        );
        env.push("FPIXEL_VOID_WORLD=true".to_string());
    }

    if let Some(seed) = request.seed.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        env.push(format!("FPIXEL_WORLD_SEED={seed}"));
    }

    if let Some(gamemode) = request
        .gamemode
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        env.push(format!("FPIXEL_GAMEMODE={}", gamemode.to_lowercase()));
    } else if template == "creative_plot" || template == "void_arena" {
        env.push("FPIXEL_GAMEMODE=creative".to_string());
    }

    if let Some(difficulty) = request
        .difficulty
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        env.push(format!("FPIXEL_DIFFICULTY={}", difficulty.to_lowercase()));
    }

    if let Some(pvp) = request.pvp {
        env.push(format!("FPIXEL_PVP={}", if pvp { "true" } else { "false" }));
    }

    env
}

async fn ensure_docker_available() -> Result<(), String> {
    let out = Command::new("docker")
        .args(["info", "--format", "{{.ServerVersion}}"])
        .output()
        .await
        .map_err(|_| {
            "Docker is not installed or not in PATH. Install/start Docker Desktop to run local singleplayer containers.".to_string()
        })?;
    if !out.status.success() {
        return Err(
            "Docker Desktop is not running. Start Docker Desktop to launch local singleplayer worlds.".to_string(),
        );
    }
    Ok(())
}

async fn inspect_running_port(container_name: &str) -> Option<u16> {
    let out = Command::new("docker")
        .args([
            "inspect",
            "--format",
            "{{.State.Running}} {{(index (index .NetworkSettings.Ports \"25565/tcp\") 0).HostPort}}",
            container_name,
        ])
        .output()
        .await
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut parts = text.split_whitespace();
    let running = parts.next()?;
    if running != "true" {
        return None;
    }
    parts.next()?.parse::<u16>().ok()
}

#[tauri::command]
pub async fn start_local_singleplayer_world(
    app: AppHandle,
    tunnel_state: State<'_, TunnelState>,
    request: LocalWorldStartRequest,
) -> Result<LocalWorldEndpoint, String> {
    let world_id = request.world_id.trim().to_string();
    if world_id.is_empty() {
        return Err("world_id is required".to_string());
    }
    ensure_docker_available().await?;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let world_dir = app_data_dir.join("singleplayer-worlds").join(&world_id);
    std::fs::create_dir_all(&world_dir)
        .map_err(|e| format!("Failed to create local singleplayer directory: {e}"))?;
    let world_dir_str = world_dir.display().to_string();

    // Try establishing the outbound reverse WebSocket tunnel to the VPS relay so
    // invited 1x Guests (and the host) connect via fpixel.nl:25565 with zero port-forwarding.
    let opened_tunnel = match (
        request.engine_ws_url.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        request.access_token.as_deref().map(str::trim).filter(|s| !s.is_empty()),
    ) {
        (Some(ws_url), Some(token)) => {
            match tunnel::open_singleplayer_tunnel(&tunnel_state, ws_url, token, &world_id).await {
                Ok(t) => Some(t),
                Err(err) => {
                    eprintln!("[local_world] reverse tunnel unavailable, falling back to direct local join: {err}");
                    None
                }
            }
        }
        _ => None,
    };

    let container_name = sanitize_container_name(&world_id);
    if let Some(port) = inspect_running_port(&container_name).await {
        let (tunnel_active, relay_port) = if let Some(ref t) = opened_tunnel {
            t.set_local_port(port);
            (true, Some(t.relay_port))
        } else {
            (false, None)
        };
        return Ok(LocalWorldEndpoint {
            world_id,
            container_name,
            connect_host: "127.0.0.1".to_string(),
            connect_port: port,
            connect_address: format!("127.0.0.1:{port}"),
            world_dir: world_dir_str,
            tunnel_active,
            relay_port,
        });
    }

    // Remove stale stopped container so fresh env vars/mounts apply.
    let _ = Command::new("docker")
        .args(["rm", "-f", &container_name])
        .output()
        .await;

    let runtime_image = request
        .runtime_image
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_RUNTIME_IMAGE);

    let mut args = vec![
        "run".to_string(),
        "-d".to_string(),
        "--name".to_string(),
        container_name.clone(),
        "--label".to_string(),
        "fpixel.managed=true".to_string(),
        "--label".to_string(),
        "fpixel.world_kind=singleplayer".to_string(),
        "-p".to_string(),
        format!("127.0.0.1:0:{DEFAULT_CONTAINER_PORT}"),
        "-v".to_string(),
        format!("{world_dir_str}:/cloud-worlds"),
        "-v".to_string(),
        format!("{DEFAULT_SERVER_CACHE_VOLUME}:/server-cache"),
    ];

    for env_entry in build_local_world_env(&request) {
        args.push("-e".to_string());
        args.push(env_entry);
    }
    if let Some(ref t) = opened_tunnel {
        if !t.velocity_forwarding_secret.is_empty() {
            args.push("-e".to_string());
            args.push(format!("VELOCITY_FORWARDING_SECRET={}", t.velocity_forwarding_secret));
        }
    }
    args.push(runtime_image.to_string());

    let run_out = Command::new("docker")
        .args(&args)
        .output()
        .await
        .map_err(|e| format!("Failed to invoke docker run: {e}"))?;
    if !run_out.status.success() {
        tunnel::close_singleplayer_tunnel(&tunnel_state, &world_id).await;
        let stderr = String::from_utf8_lossy(&run_out.stderr);
        return Err(format!("Failed to start local singleplayer container: {}", stderr.trim()));
    }

    let port = match inspect_running_port(&container_name).await {
        Some(p) => p,
        None => {
            tunnel::close_singleplayer_tunnel(&tunnel_state, &world_id).await;
            return Err("Container started but no host port was assigned".to_string());
        }
    };

    let (tunnel_active, relay_port) = if let Some(ref t) = opened_tunnel {
        t.set_local_port(port);
        (true, Some(t.relay_port))
    } else {
        (false, None)
    };

    Ok(LocalWorldEndpoint {
        world_id,
        container_name,
        connect_host: "127.0.0.1".to_string(),
        connect_port: port,
        connect_address: format!("127.0.0.1:{port}"),
        world_dir: world_dir_str,
        tunnel_active,
        relay_port,
    })
}

#[tauri::command]
pub async fn stop_local_singleplayer_world(
    tunnel_state: State<'_, TunnelState>,
    world_id: String,
) -> Result<(), String> {
    let trimmed = world_id.trim();
    if trimmed.is_empty() {
        return Err("world_id is required".to_string());
    }
    tunnel::close_singleplayer_tunnel(&tunnel_state, trimmed).await;
    let container_name = sanitize_container_name(trimmed);
    let _ = Command::new("docker")
        .args(["stop", "-t", "30", &container_name])
        .output()
        .await;
    let _ = Command::new("docker")
        .args(["rm", "-f", &container_name])
        .output()
        .await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_singleplayer_container_names() {
        assert_eq!(
            sanitize_container_name("abc 123/test"),
            "fpixel-sp-abc-123-test"
        );
    }

    #[test]
    fn builds_void_arena_env_vars_without_forwarding_secret() {
        let env = build_local_world_env(&LocalWorldStartRequest {
            world_id: "w-1".to_string(),
            template_id: Some("void_arena".to_string()),
            seed: None,
            gamemode: None,
            difficulty: Some("Peaceful".to_string()),
            pvp: Some(false),
            runtime_image: None,
            engine_ws_url: None,
            access_token: None,
        });
        assert!(env.contains(&"FPIXEL_WORLD_DIR=/cloud-worlds".to_string()));
        assert!(env.contains(&"FPIXEL_LEVEL_TYPE=minecraft:flat".to_string()));
        assert!(env.contains(&"FPIXEL_VOID_WORLD=true".to_string()));
        assert!(env.contains(&"FPIXEL_GAMEMODE=creative".to_string()));
        assert!(env.contains(&"FPIXEL_DIFFICULTY=peaceful".to_string()));
        assert!(env.contains(&"FPIXEL_PVP=false".to_string()));
        assert!(!env.iter().any(|e| e.starts_with("VELOCITY_FORWARDING_SECRET=")));
    }
}
