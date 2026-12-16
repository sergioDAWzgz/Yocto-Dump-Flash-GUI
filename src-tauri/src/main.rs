// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // OpenSSH invokes this executable as its SSH_ASKPASS helper when the SSH
    // transport connects with a password. Keep this handling ahead of any
    // Tauri initialization and exit immediately.
    if std::env::var_os("YDF_ASKPASS").is_some() {
        use std::io::Write;
        let password = std::env::var("YDF_ASKPASS_PASSWORD").unwrap_or_default();
        let stdout = std::io::stdout();
        let mut lock = stdout.lock();
        let _ = lock.write_all(password.as_bytes());
        let _ = lock.write_all(b"\n");
        let _ = lock.flush();
        return;
    }
    yocto_dump_flash_lib::run();
}
