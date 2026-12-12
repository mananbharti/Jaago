// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if jaago_lib::watchdog::maybe_run() {
        return;
    }
    jaago_lib::run();
}
