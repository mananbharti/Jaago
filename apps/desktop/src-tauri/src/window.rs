//! Window behaviour. Everything runs on the main thread, queued, so the engine never waits on the UI.
use tauri::{AppHandle, Manager};

pub fn show(app: &AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(w) = a.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    });
}

/// A ring started: bring the window up over everything. Hard mode also goes full screen.
pub fn present(app: &AppHandle, hard: bool) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(w) = a.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_always_on_top(true);
            if hard {
                let _ = w.set_fullscreen(true);
            }
            let _ = w.set_focus();
            let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
        }
    });
}

/// The ring ended: back to a normal window.
pub fn release(app: &AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(w) = a.get_webview_window("main") {
            let _ = w.set_always_on_top(false);
            let _ = w.set_fullscreen(false);
            let _ = w.request_user_attention(None);
        }
    });
}
