mod bmap;
mod disks;
mod image;
mod ops;
mod winio;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct OpsState {
    busy: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
}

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
    let state = app.state::<OpsState>();
    let busy = state.busy.clone();
    let cancel = state.cancel.clone();
    if busy.swap(true, Ordering::SeqCst) {
        return Err("Another operation is already running".into());
    }
    cancel.store(false, Ordering::SeqCst);

    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        ops::flash(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);

    match joined {
        Ok(result) => result,
        Err(e) => Err(format!("Flash task failed: {e}")),
    }
}

#[tauri::command]
async fn start_dump(
    app: AppHandle,
    mut request: ops::DumpRequest,
) -> Result<ops::DumpResult, String> {
    if request.output_path.trim().is_empty() {
        return Err("Output path is empty".into());
    }
    // A bare file name from the UI is resolved against the user's Documents
    // folder instead of the process working directory.
    let output = std::path::Path::new(&request.output_path);
    if output.is_relative() {
        let base = app
            .path()
            .document_dir()
            .or_else(|_| app.path().home_dir())
            .map_err(|e| format!("Cannot resolve the output folder: {e}"))?;
        request.output_path = base.join(output).to_string_lossy().to_string();
    }

    let state = app.state::<OpsState>();
    let busy = state.busy.clone();
    let cancel = state.cancel.clone();
    if busy.swap(true, Ordering::SeqCst) {
        return Err("Another operation is already running".into());
    }
    cancel.store(false, Ordering::SeqCst);

    let emit_handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        ops::dump(&request, &cancel, move |progress| {
            let _ = emit_handle.emit("operation-progress", &progress);
        })
    })
    .await;
    busy.store(false, Ordering::SeqCst);

    match joined {
        Ok(result) => result,
        Err(e) => Err(format!("Dump task failed: {e}")),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(OpsState::default())
        .invoke_handler(tauri::generate_handler![
            list_disks,
            inspect_disk,
            probe_image,
            pick_image_file,
            pick_output_file,
            cancel_operation,
            start_flash,
            start_dump
        ])
        .run(tauri::generate_context!())
        .expect("error while running Yocto Dump & Flash");
}
