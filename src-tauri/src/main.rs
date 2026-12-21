#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod launcher;
mod local_world;
mod tunnel;

use tauri::Manager;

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
