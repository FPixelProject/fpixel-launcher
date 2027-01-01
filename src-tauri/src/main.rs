#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod launcher;
mod local_world;
mod tunnel;
mod updater;

use std::collections::HashMap;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use tauri::Manager;

#[derive(Debug, Deserialize)]
pub struct PlatformHttpRequest {
    pub url: String,
    pub method: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PlatformHttpResponse {
    pub status: u16,
    pub ok: bool,
    pub body: String,
}

fn is_allowed_platform_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    lower == "fpixel.nl"
        || lower.ends_with(".fpixel.nl")
        || lower == "127.0.0.1"
        || lower == "localhost"
}

#[tauri::command]
async fn platform_http_request(req: PlatformHttpRequest) -> Result<PlatformHttpResponse, String> {
    let parsed = reqwest::Url::parse(&req.url).map_err(|e| format!("Invalid URL: {e}"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        scheme => return Err(format!("Unsupported URL scheme: {scheme}")),
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL is missing a host".to_string())?;
    if !is_allowed_platform_host(host) {
        return Err(format!("Disallowed platform API host: {host}"));
    }

    let method = Method::from_bytes(req.method.trim().to_ascii_uppercase().as_bytes())
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;

    let mut header_map = HeaderMap::new();
    for (k, v) in req.headers {
        let name = HeaderName::from_bytes(k.trim().as_bytes())
            .map_err(|e| format!("Invalid header name '{k}': {e}"))?;
        let value = HeaderValue::from_str(&v)
            .map_err(|e| format!("Invalid header value for '{k}': {e}"))?;
        header_map.insert(name, value);
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let mut builder = client.request(method, parsed).headers(header_map);
    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let response = builder
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))?;

    Ok(PlatformHttpResponse {
        status: status.as_u16(),
        ok: status.is_success(),
        body,
    })
}

fn main() {
    let app = tauri::Builder::default()
        .manage(launcher::LauncherState::default())
        .manage(local_world::LocalWorldState::default())
        .manage(tunnel::TunnelState::default())
        .invoke_handler(tauri::generate_handler![
            launcher::check_java,
            launcher::get_launch_status,
            launcher::launch_minecraft,
            launcher::sync_multiplayer_servers,
            local_world::start_local_singleplayer_world,
            local_world::stop_local_singleplayer_world,
            platform_http_request,
            updater::install_launcher_update,
            updater::sync_runtime_packages,
            updater::list_client_packages,
            updater::set_client_package_installed,
        ])
        .build(tauri::generate_context!())
        .expect("error while building FPixel v3 Launcher");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            let local_state = app_handle.state::<local_world::LocalWorldState>();
            let tunnel_state = app_handle.state::<tunnel::TunnelState>();
            tauri::async_runtime::block_on(local_world::stop_all_local_worlds(
                &local_state,
                &tunnel_state,
            ));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::is_allowed_platform_host;

    #[test]
    fn allows_only_fpixel_and_local_hosts() {
        assert!(is_allowed_platform_host("fpixel.nl"));
        assert!(is_allowed_platform_host("api.fpixel.nl"));
        assert!(is_allowed_platform_host("API.FPIXEL.NL"));
        assert!(is_allowed_platform_host("127.0.0.1"));
        assert!(is_allowed_platform_host("localhost"));
        assert!(!is_allowed_platform_host("example.com"));
        assert!(!is_allowed_platform_host("evilfpixel.nl"));
        assert!(!is_allowed_platform_host("fpixel.nl.evil.com"));
    }
}
