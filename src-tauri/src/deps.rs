//! Managed external dependencies: bundled resources, on-demand downloads and
//! the WinUSB driver helper (Zadig).

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;

use serde::Serialize;
use sha2::{Digest, Sha256};

pub const UUU_EXE_URL: &str =
    "https://github.com/nxp-imx/mfgtools/releases/download/uuu_1.5.243/uuu.exe";
pub const UUU_EXE_SHA256: &str =
    "f6b76a6246befabeadfebdc1cbfe58f35939596caf7b78717ceab599b0c85027";

pub const ZADIG_FILE_NAME: &str = "zadig-2.9.exe";
pub const ZADIG_URL: &str =
    "https://github.com/pbatard/libwdi/releases/download/v1.5.1/zadig-2.9.exe";
pub const ZADIG_SHA256: &str =
    "4ecaa95df3da3621486a043aef8b3050b8bafe7c901402871e816229ef82039b";

static RESOURCE_DIR: OnceLock<PathBuf> = OnceLock::new();
static APP_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn set_resource_dir(dir: PathBuf) {
    let _ = RESOURCE_DIR.set(dir);
}

pub fn set_app_data_dir(dir: PathBuf) {
    let _ = APP_DATA_DIR.set(dir);
}

pub fn resource_dir() -> Option<&'static Path> {
    RESOURCE_DIR.get().map(|p| p.as_path())
}

pub fn app_data_dir_or_default() -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("YDF_APP_DATA_DIR") {
        let dir = dir.trim();
        if !dir.is_empty() {
            return Ok(PathBuf::from(dir));
        }
    }
    if let Some(dir) = APP_DATA_DIR.get() {
        return Ok(dir.clone());
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        if !local.trim().is_empty() {
            return Ok(PathBuf::from(local).join("YoctoDumpFlash"));
        }
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        if !home.trim().is_empty() {
            return Ok(PathBuf::from(home).join(".yocto-dump-flash"));
        }
    }
    Err("Cannot determine the application data directory".into())
}

/// Candidate paths for the bundled `uuu.exe` (installer resources, next to
/// the executable, or in the development resources folder).
pub fn bundled_uuu_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(dir) = resource_dir() {
        candidates.push(dir.join("uuu").join("uuu.exe"));
        candidates.push(dir.join("resources").join("uuu").join("uuu.exe"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("uuu").join("uuu.exe"));
            candidates.push(dir.join("resources").join("uuu").join("uuu.exe"));
            candidates.push(dir.join("uuu.exe"));
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("uuu")
            .join("uuu.exe"),
    );
    candidates
}

pub fn bundled_uuu_path() -> Option<PathBuf> {
    bundled_uuu_candidates()
        .into_iter()
        .find(|p| p.is_file())
}

pub fn downloaded_uuu_path() -> Result<PathBuf, String> {
    Ok(app_data_dir_or_default()?.join("uuu").join("uuu.exe"))
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Cannot open '{}': {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Cannot read '{}': {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub(crate) fn hide_console(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

pub(crate) fn curl_program() -> Result<PathBuf, String> {
    if cfg!(windows) {
        if let Ok(root) = std::env::var("SystemRoot") {
            let builtin = PathBuf::from(&root)
                .join("System32")
                .join("curl.exe");
            if builtin.is_file() {
                return Ok(builtin);
            }
        }
    }
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            for name in ["curl.exe", "curl"] {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Ok(candidate);
                }
            }
        }
    }
    Err("curl.exe was not found on this system; download the file manually from its URL".into())
}

/// Download `url` with the Windows built-in `curl.exe`, verify its SHA-256 and
/// atomically move it into `dest`.
pub fn download_verified(url: &str, dest: &Path, expected_sha256: &str) -> Result<(), String> {
    download_verified_progress(url, dest, expected_sha256, None, |_, _| {})
}

/// Same as [`download_verified`], reporting download progress (`done`, `total`)
/// roughly every 100 ms while curl writes to the temporary `.part` file.
pub fn download_verified_progress<F: FnMut(u64, u64)>(
    url: &str,
    dest: &Path,
    expected_sha256: &str,
    expected_total: Option<u64>,
    mut on_progress: F,
) -> Result<(), String> {
    let parent = dest
        .parent()
        .ok_or_else(|| "Invalid download destination path".to_string())?;
    std::fs::create_dir_all(parent)
        .map_err(|e| format!("Cannot create directory '{}': {e}", parent.display()))?;

    let file_name = dest
        .file_name()
        .ok_or_else(|| "Invalid download destination filename".to_string())?
        .to_string_lossy();
    let tmp_path = parent.join(format!("{file_name}.part"));
    let _ = std::fs::remove_file(&tmp_path);

    let curl = curl_program()?;
    let mut cmd = Command::new(&curl);
    cmd.arg("-L")
        .arg("--fail")
        .arg("--silent")
        .arg("--show-error")
        .arg("--connect-timeout")
        .arg("15")
        .arg("--max-time")
        .arg("600")
        .arg("-o")
        .arg(&tmp_path)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    hide_console(&mut cmd);

    let mut child = cmd.spawn().map_err(|e| {
        format!("Failed to run curl to download {url}: {e}. You can download the file manually from that URL.")
    })?;
    let stderr_handle = child.stderr.take().map(|mut stderr| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf);
            buf
        })
    });

    let total = expected_total.unwrap_or(0);
    let mut last_reported: Option<u64> = None;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {
                let size = std::fs::metadata(&tmp_path).map(|m| m.len()).unwrap_or(0);
                if last_reported != Some(size) {
                    last_reported = Some(size);
                    on_progress(size, total);
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = std::fs::remove_file(&tmp_path);
                break Err(format!("Failed while waiting for curl: {e}"));
            }
        }
    };
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let status = match status {
        Ok(s) => s,
        Err(e) => return Err(e),
    };
    if !status.success() {
        let _ = std::fs::remove_file(&tmp_path);
        let err = String::from_utf8_lossy(&stderr).trim().to_string();
        return Err(format!(
            "Download failed for {url}: {}",
            if err.is_empty() {
                format!("curl exit code {:?}", status.code())
            } else {
                err
            }
        ));
    }

    let actual = match sha256_file(&tmp_path) {
        Ok(h) => h,
        Err(e) => {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(e);
        }
    };
    if !actual.eq_ignore_ascii_case(expected_sha256) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!(
            "Checksum mismatch for the file downloaded from {url} (expected {expected_sha256}, got {actual}). The download may be corrupted or tampered with."
        ));
    }

    if dest.exists() {
        std::fs::remove_file(dest)
            .map_err(|e| format!("Cannot replace '{}': {e}", dest.display()))?;
    }
    std::fs::rename(&tmp_path, dest)
        .map_err(|e| format!("Cannot move downloaded file into '{}': {e}", dest.display()))?;
    let final_size = std::fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
    on_progress(final_size, if total > 0 { total } else { final_size });
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZadigResult {
    pub path: String,
    pub launched: bool,
    pub message: String,
}

/// Download (if needed), verify and launch Zadig so the user can bind the
/// WinUSB driver to the fastboot interface.
pub fn download_and_launch_zadig() -> Result<ZadigResult, String> {
    let dir = app_data_dir_or_default()?.join("zadig");
    let dest = dir.join(ZADIG_FILE_NAME);
    let up_to_date = dest.is_file()
        && sha256_file(&dest)
            .map(|h| h.eq_ignore_ascii_case(ZADIG_SHA256))
            .unwrap_or(false);
    if !up_to_date {
        download_verified(ZADIG_URL, &dest, ZADIG_SHA256)?;
    }

    let mut cmd = Command::new(&dest);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start Zadig '{}': {e}", dest.display()))?;
    // Let the process run independently; dropping Child does not terminate it.
    drop(child);

    Ok(ZadigResult {
        path: dest.to_string_lossy().into_owned(),
        launched: true,
        message: "Zadig was downloaded and opened. Select the fastboot device (check its VID:PID), choose the WinUSB driver, click Install Driver, close Zadig, then press Refresh here.".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "yocto-deps-test-{tag}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn serve_once(payload: Vec<u8>) -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut req = [0u8; 1024];
                let _ = stream.read(&mut req);
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    payload.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&payload);
            }
        });
        (format!("http://{addr}/file.bin"), handle)
    }

    #[test]
    fn downloads_and_verifies_sha256() {
        let payload = b"dependency-payload-0123456789".to_vec();
        let expected = hex::encode(Sha256::digest(&payload));
        let (url, server) = serve_once(payload.clone());
        let dir = temp_dir("ok");
        let dest = dir.join("sub").join("file.bin");
        download_verified(&url, &dest, &expected).unwrap();
        server.join().unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), payload);
        assert!(!dir.join("sub").join("file.bin.part").exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_checksum_mismatch_and_keeps_no_file() {
        let payload = b"tampered".to_vec();
        let (url, server) = serve_once(payload);
        let dir = temp_dir("bad");
        let dest = dir.join("file.bin");
        let err = download_verified(&url, &dest, "0000000000000000000000000000000000000000000000000000000000000000")
            .unwrap_err();
        server.join().unwrap();
        assert!(err.contains("Checksum mismatch"), "unexpected: {err}");
        assert!(!dest.exists());
        assert!(!dir.join("file.bin.part").exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn bundled_uuu_is_present_in_source_tree() {
        let path = bundled_uuu_path().expect("bundled uuu.exe resource missing");
        assert!(path.is_file());
        let hash = sha256_file(&path).unwrap();
        assert_eq!(hash, UUU_EXE_SHA256);
    }
}
