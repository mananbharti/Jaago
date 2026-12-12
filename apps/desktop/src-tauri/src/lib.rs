//! Jaago for Windows, Linux and macOS. The web UI (packages/web) talks to this through a few commands;
//! everything that must work with the window closed lives here.
pub mod audio;
pub mod checks;
pub mod engine;
pub mod power;
pub mod store;
pub mod types;
pub mod volume;
pub mod watchdog;
pub mod window;

use engine::Engine;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, RunEvent, State, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use types::{DesktopSettings, NativeRing, SystemCheck};

#[tauri::command]
async fn set_plan(engine: State<'_, Engine>, plan: Vec<NativeRing>) -> Result<(), String> {
    engine.set_plan(plan);
    Ok(())
}

#[tauri::command]
async fn ring_start(app: AppHandle, engine: State<'_, Engine>, ring: NativeRing) -> Result<(), String> {
    engine.ring_start(&app, ring);
    Ok(())
}

#[tauri::command]
async fn ring_quiet(engine: State<'_, Engine>, quiet: bool) -> Result<(), String> {
    engine.ring_quiet(quiet);
    Ok(())
}

#[tauri::command]
async fn ring_stop(app: AppHandle, engine: State<'_, Engine>, key: String) -> Result<(), String> {
    engine.ring_stop(&app, &key);
    Ok(())
}

#[tauri::command]
async fn active_ring(engine: State<'_, Engine>) -> Result<Option<NativeRing>, String> {
    Ok(engine.active())
}

#[tauri::command]
async fn store_sound(engine: State<'_, Engine>, id: String, data: Vec<u8>) -> Result<(), String> {
    engine.store_sound(&id, &data)
}

#[tauri::command]
async fn get_settings(app: AppHandle, engine: State<'_, Engine>) -> Result<DesktopSettings, String> {
    let mut s = engine.settings();
    s.autostart = app.autolaunch().is_enabled().unwrap_or(s.autostart);
    Ok(s)
}

#[tauri::command]
async fn set_settings(app: AppHandle, engine: State<'_, Engine>, settings: DesktopSettings) -> Result<DesktopSettings, String> {
    let al = app.autolaunch();
    let now = al.is_enabled().unwrap_or(false);
    if settings.autostart != now {
        let r = if settings.autostart { al.enable() } else { al.disable() };
        r.map_err(|e| format!("Couldn't change start-up setting: {e}"))?;
    }
    engine.save_settings(settings);
    get_settings(app, engine).await
}

#[tauri::command]
async fn system_checks(app: AppHandle, engine: State<'_, Engine>) -> Result<Vec<SystemCheck>, String> {
    Ok(checks::run(&app, &engine))
}

#[tauri::command]
async fn fix_check(app: AppHandle, id: String) -> Result<(), String> {
    checks::fix(&app, &id)
}

fn quit(app: &AppHandle) {
    let engine = app.state::<Engine>();
    if engine.ringing_hard() {
        // Hard mode: no way out but the mission.
        window::present(app, true);
        return;
    }
    engine.shutdown();
    app.exit(0);
}

pub fn run() {
    let hidden = std::env::args().any(|a| a == "--hidden");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| window::show(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .invoke_handler(tauri::generate_handler![
            set_plan, ring_start, ring_quiet, ring_stop, active_ring, store_sound, get_settings, set_settings, system_checks, fix_check
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let store = store::Store::new(Engine::app_data(&handle));
            let engine = Engine::new(store);
            app.manage(engine.clone());

            // First run: start with the laptop, so alarms survive a reboot.
            if !engine.store.path("settings.json").exists() {
                let _ = handle.autolaunch().enable();
                engine.save_settings(DesktopSettings::default());
            }

            let open = MenuItem::with_id(app, "open", "Open Jaago", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Jaago", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit_i])?;
            let icon = tauri::image::Image::from_bytes(include_bytes!("../tray.png"))?;
            TrayIconBuilder::with_id("main")
                .icon(icon)
                .tooltip("Jaago: alarms are on")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "open" => window::show(app),
                    "quit" => quit(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        window::show(tray.app_handle());
                    }
                })
                .build(app)?;

            let restored = engine.restore(&handle);
            if !hidden || restored {
                window::show(&handle);
            }
            engine.run_scheduler(handle);
            Ok(())
        })
        .on_window_event(|w, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                // Closing the window keeps alarms running in the tray. In hard mode, a ringing alarm can't be closed.
                api.prevent_close();
                let engine = w.app_handle().state::<Engine>();
                if !engine.ringing_hard() {
                    let _ = w.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Jaago");

    app.run(|app, e| {
        if let RunEvent::ExitRequested { api, code, .. } = e {
            // Only our own Quit (code Some) ends the app; the last window hiding doesn't.
            if code.is_none() || app.state::<Engine>().ringing_hard() {
                api.prevent_exit();
            }
        }
    });
}
