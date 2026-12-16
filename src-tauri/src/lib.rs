mod bmap;
mod deps;
mod disks;
mod fastboot;
mod image;
mod locale;
mod network;
mod ops;
mod ssh;
mod update;
mod uuu;
mod winio;

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct OpsState {
    busy: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
}

fn take_busy(app: &AppHandle) -> Result<(Arc<AtomicBool>, Arc<AtomicBool>), String> {
    let state = app.state::<OpsState>();
    let busy = state.busy.clone();
    let cancel = state.cancel.clone();
    if busy.swap(true, Ordering::SeqCst) {
        return Err("Another operation is already running".into());
    }
    cancel.store(false, Ordering::SeqCst);
    Ok((busy, cancel))
}

fn resolve_output_path(app: &AppHandle, output_path: &str) -> Result<String, String> {
    if output_path.trim().is_empty() {
        return Err("Output path is empty".into());
    }
    let output = Path::new(output_path.trim());
    if output.is_relative() {
        let base = app
            .path()
            .document_dir()
            .or_else(|_| app.path().home_dir())
            .map_err(|e| format!("Cannot resolve the output folder: {e}"))?;
        Ok(base.join(output).to_string_lossy().into_owned())
    } else {
        Ok(output.to_string_lossy().into_owned())
    }
}

#[tauri::command]
fn get_system_locale() -> String {
    locale::system_locale()
}

// ---------------------------------------------------------------------------
// Auto-updater
// ---------------------------------------------------------------------------

#[tauri::command]
async fn check_update() -> Result<update::UpdateInfo, String> {
    tauri::async_runtime::spawn_blocking(update::check_update)
        .await
        .map_err(|e| format!("Update check task failed: {e}"))?
}

#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
) -> Result<update::UpdateInstallResult, String> {
    let (busy, _cancel) = take_busy(&app)?;
    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        update::download_and_install_update(move |progress| {
            let _ = emit_handle.emit("update-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("Update task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// Local network scan (SSH hosts + MAC)
// ---------------------------------------------------------------------------

#[tauri::command]
async fn scan_ssh_hosts() -> Result<network::NetworkScanResult, String> {
    tauri::async_runtime::spawn_blocking(network::scan_ssh_hosts)
        .await
        .map_err(|e| format!("Network scan task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// Raw disk (UMS / card reader)
// ---------------------------------------------------------------------------

#[tauri::command]
fn list_disks() -> Result<Vec<disks::DiskInfo>, String> {
    disks::list_disks()
}

#[tauri::command]
fn inspect_disk(disk_index: u32) -> Result<disks::DiskInspect, String> {
    disks::inspect_disk(disk_index)
}

#[tauri::command]
fn probe_image(path: String) -> Result<image::ImageInfo, String> {
    image::probe_image(&path)
}

#[tauri::command]
async fn pick_image_file() -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Select a Yocto image")
            .add_filter("Yocto images", &["wic", "img", "gz"])
            .add_filter("All files", &["*"])
            .pick_file()
    })
    .await
    .map_err(|e| format!("File dialog failed: {e}"))?;
    Ok(picked.map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
async fn pick_output_file(default_name: String) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title("Save disk image as")
            .set_file_name(&default_name)
            .add_filter("Disk images", &["wic", "img", "gz"])
            .add_filter("All files", &["*"])
            .save_file()
    })
    .await
    .map_err(|e| format!("File dialog failed: {e}"))?;
    Ok(picked.map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
fn cancel_operation(state: State<'_, OpsState>) -> Result<(), String> {
    state.cancel.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
async fn start_flash(
    app: AppHandle,
    request: ops::FlashRequest,
) -> Result<ops::FlashResult, String> {
    let (busy, cancel) = take_busy(&app)?;
    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        ops::flash(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("Flash task failed: {e}"))?
}

#[tauri::command]
async fn start_dump(app: AppHandle, request: ops::DumpRequest) -> Result<ops::DumpResult, String> {
    let mut request = request;
    request.output_path = resolve_output_path(&app, &request.output_path)?;

    let (busy, cancel) = take_busy(&app)?;
    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        ops::dump(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("Dump task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// UUU (NXP mfgtools)
// ---------------------------------------------------------------------------

#[tauri::command]
async fn pick_executable_file() -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Select uuu.exe")
            .add_filter("Executable", &["exe"])
            .add_filter("All files", &["*"])
            .pick_file()
    })
    .await
    .map_err(|e| format!("File dialog failed: {e}"))?;
    Ok(picked.map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
async fn pick_bootloader_file() -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Select UUU bootloader (flash.bin / imx-boot)")
            .add_filter("Bootloader images", &["bin", "imx", "srec"])
            .add_filter("All files", &["*"])
            .pick_file()
    })
    .await
    .map_err(|e| format!("File dialog failed: {e}"))?;
    Ok(picked.map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
async fn probe_uuu(executable_path: Option<String>) -> Result<uuu::UuuProbe, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(uuu::probe(executable_path)))
        .await
        .map_err(|e| format!("UUU probe task failed: {e}"))?
}

#[tauri::command]
async fn download_uuu(app: AppHandle) -> Result<uuu::UuuProbe, String> {
    let (busy, _cancel) = take_busy(&app)?;
    let joined = tauri::async_runtime::spawn_blocking(|| {
        let path = uuu::ensure_uuu_downloaded()?;
        Ok(uuu::probe(Some(path)))
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("UUU download task failed: {e}"))?
}

#[tauri::command]
async fn start_uuu(app: AppHandle, request: uuu::UuuRequest) -> Result<uuu::UuuResult, String> {
    let (busy, cancel) = take_busy(&app)?;
    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        uuu::flash(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("UUU task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// Fastboot (native USB)
// ---------------------------------------------------------------------------

#[tauri::command]
async fn list_fastboot_devices() -> Result<Vec<fastboot::FastbootDevice>, String> {
    tauri::async_runtime::spawn_blocking(fastboot::list_devices)
        .await
        .map_err(|e| format!("Fastboot device scan failed: {e}"))?
}

#[tauri::command]
async fn probe_fastboot_device(device_id: String) -> Result<fastboot::FastbootDetails, String> {
    tauri::async_runtime::spawn_blocking(move || fastboot::probe_device(&device_id))
        .await
        .map_err(|e| format!("Fastboot probe task failed: {e}"))?
}

#[tauri::command]
async fn start_fastboot_flash(
    app: AppHandle,
    request: fastboot::FastbootFlashRequest,
) -> Result<fastboot::FastbootFlashResult, String> {
    let (busy, cancel) = take_busy(&app)?;
    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        fastboot::flash(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("Fastboot task failed: {e}"))?
}

#[tauri::command]
async fn download_zadig(app: AppHandle) -> Result<deps::ZadigResult, String> {
    let (busy, _cancel) = take_busy(&app)?;
    let joined =
        tauri::async_runtime::spawn_blocking(deps::download_and_launch_zadig).await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("Zadig task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// SSH (booted Linux board)
// ---------------------------------------------------------------------------

#[tauri::command]
async fn check_ssh_client() -> Result<ssh::SshClientInfo, String> {
    tauri::async_runtime::spawn_blocking(ssh::check_client)
        .await
        .map_err(|e| format!("SSH client check failed: {e}"))
}

#[tauri::command]
async fn install_ssh_client(app: AppHandle) -> Result<ssh::SshClientInfo, String> {
    let (busy, _cancel) = take_busy(&app)?;
    let joined = tauri::async_runtime::spawn_blocking(ssh::install_client).await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("OpenSSH installation task failed: {e}"))?
}

#[tauri::command]
async fn ssh_probe(request: ssh::SshConnection) -> Result<ssh::SshProbeResult, String> {
    tauri::async_runtime::spawn_blocking(move || ssh::probe(&request))
        .await
        .map_err(|e| format!("SSH probe task failed: {e}"))?
}

#[tauri::command]
async fn start_ssh_flash(
    app: AppHandle,
    request: ssh::SshFlashRequest,
) -> Result<ops::FlashResult, String> {
    let (busy, cancel) = take_busy(&app)?;
    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        ssh::flash(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("SSH flash task failed: {e}"))?
}

#[tauri::command]
async fn start_ssh_dump(
    app: AppHandle,
    mut request: ssh::SshDumpRequest,
) -> Result<ops::DumpResult, String> {
    request.output_path = resolve_output_path(&app, &request.output_path)?;

    let (busy, cancel) = take_busy(&app)?;
    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        ssh::dump(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    joined.map_err(|e| format!("SSH dump task failed: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(OpsState::default())
        .setup(|app| {
            if let Ok(dir) = app.path().resource_dir() {
                deps::set_resource_dir(dir);
            }
            if let Ok(dir) = app.path().app_data_dir() {
                deps::set_app_data_dir(dir);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_system_locale,
            check_update,
            download_and_install_update,
            scan_ssh_hosts,
            list_disks,
            inspect_disk,
            probe_image,
            pick_image_file,
            pick_output_file,
            pick_executable_file,
            pick_bootloader_file,
            probe_uuu,
            download_uuu,
            start_uuu,
            list_fastboot_devices,
            probe_fastboot_device,
            start_fastboot_flash,
            download_zadig,
            check_ssh_client,
            install_ssh_client,
            ssh_probe,
            start_ssh_flash,
            start_ssh_dump,
            cancel_operation,
            start_flash,
            start_dump
        ])
        .run(tauri::generate_context!())
        .expect("error while running Yocto Dump & Flash");
}
