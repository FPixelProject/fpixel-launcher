#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod launcher;
mod local_world;
mod tunnel;

fn main() {
    tauri::Builder::default()
        .manage(launcher::LauncherState::default())
        .manage(tunnel::TunnelState::default())
        .invoke_handler(tauri::generate_handler![
            launcher::check_java,
            launcher::get_launch_status,
            launcher::launch_minecraft,
            local_world::start_local_singleplayer_world,
            local_world::stop_local_singleplayer_world,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FPixel v3 Launcher");
}
