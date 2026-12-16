//! UUU transport: wraps NXP's `uuu.exe` (mfgtools) to flash eMMC or microSD
//! through the i.MX serial-download / fastboot flow.
//!
//! The `uuu` binary is not bundled: the app auto-detects it on PATH or next to
//! the executable, or the user selects it explicitly.

use std::collections::VecDeque;
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::deps;
use crate::ops::{self, Progress};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UuuProbe {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UuuRequest {
    pub executable_path: String,
    pub target: String,
    pub bootloader_path: String,
    pub image_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UuuResult {
    pub elapsed_ms: u64,
    pub target: String,
    pub image_name: String,
    pub bootloader_name: String,
    pub log_tail: Vec<String>,
    pub warnings: Vec<String>,
}

const NOT_FOUND_MSG: &str = "NXP mfgtools uuu.exe was not found. Click 'Download UUU' to fetch it automatically or select the executable manually.";

#[cfg(windows)]
fn hide_console_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console_window(_cmd: &mut Command) {}

pub fn detect_uuu() -> Option<String> {
    if let Ok(p) = std::env::var("YDF_UUU_PATH") {
        let p = p.trim();
        if !p.is_empty() && Path::new(p).is_file() {
            return Some(p.to_string());
        }
    }
    // Bundled with the installer (resources/uuu/uuu.exe).
    if let Some(bundled) = deps::bundled_uuu_path() {
        return Some(bundled.to_string_lossy().into_owned());
    }
    // Downloaded on demand into the app data directory.
    if let Ok(downloaded) = deps::downloaded_uuu_path() {
        if downloaded.is_file() {
            return Some(downloaded.to_string_lossy().into_owned());
        }
    }
    let names = if cfg!(windows) {
        ["uuu.exe", "uuu"]
    } else {
        ["uuu", "uuu.exe"]
    };
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate.to_string_lossy().into_owned());
                }
            }
        }
    }
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate.to_string_lossy().into_owned());
                }
            }
        }
    }
    None
}

/// Download (or reuse) the pinned validated `uuu.exe` into the app data folder.
pub fn ensure_uuu_downloaded() -> Result<String, String> {
    let dest = deps::downloaded_uuu_path()?;
    let up_to_date = dest.is_file()
        && deps::sha256_file(&dest)
            .map(|h| h.eq_ignore_ascii_case(deps::UUU_EXE_SHA256))
            .unwrap_or(false);
    if !up_to_date {
        deps::download_verified(deps::UUU_EXE_URL, &dest, deps::UUU_EXE_SHA256)?;
    }
    Ok(dest.to_string_lossy().into_owned())
}

pub fn probe(executable_path: Option<String>) -> UuuProbe {
    let explicit = executable_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let resolved = match explicit {
        Some(p) => {
            if Path::new(&p).is_file() {
                Some(p)
            } else {
                return UuuProbe {
                    found: false,
                    path: Some(p.clone()),
                    version: None,
                    message: format!(
                        "File '{p}' was not found. Select the uuu.exe from NXP mfgtools."
                    ),
                };
            }
        }
        None => detect_uuu(),
    };
    let Some(path) = resolved else {
        return UuuProbe {
            found: false,
            path: None,
            version: None,
            message: NOT_FOUND_MSG.to_string(),
        };
    };

    let mut probe_cmd = Command::new(&path);
    probe_cmd
        .arg("-h")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut probe_cmd);
    match probe_cmd.output() {
        Ok(out) => {
            let combined = format!(
                "{}\n{}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            let version = combined
                .lines()
                .map(|l| strip_ansi(l).trim().to_string())
                .find(|l| {
                    l.to_lowercase().contains("uuu (universal update utility)")
                        || l.to_lowercase().contains("libuuu")
                });
            if out.status.success() || version.is_some() {
                UuuProbe {
                    found: true,
                    path: Some(path),
                    version,
                    message: "UUU is ready.".into(),
                }
            } else {
                let first = combined
                    .lines()
                    .map(|l| strip_ansi(l).trim().to_string())
                    .find(|l| !l.is_empty())
                    .unwrap_or_default();
                UuuProbe {
                    found: false,
                    path: Some(path),
                    version: None,
                    message: format!("Could not run uuu executable: {first}"),
                }
            }
        }
        Err(e) => UuuProbe {
            found: false,
            path: Some(path),
            version: None,
            message: format!("Failed to run the uuu executable: {e}"),
        },
    }
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.next() == Some('[') {
                for n in chars.by_ref() {
                    if n.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        let mut s: String = text.chars().take(max).collect();
        s.push_str("...");
        s
    }
}

fn ensure_no_spaces(path: &str, label: &str) -> Result<(), String> {
    if path.contains(' ') {
        Err(format!(
            "{label} path contains spaces; uuu requires space-free paths. Move the file to a folder without spaces."
        ))
    } else {
        Ok(())
    }
}

struct OutputParser {
    pending: Vec<u8>,
    percent: f64,
    stage: String,
    log: VecDeque<String>,
    failed: bool,
    last_emit: Instant,
    started: Instant,
}

impl OutputParser {
    fn new(started: Instant) -> Self {
        Self {
            pending: Vec::new(),
            percent: 0.0,
            stage: "Running UUU".to_string(),
            log: VecDeque::new(),
            failed: false,
            last_emit: started,
            started,
        }
    }

    fn push_log(&mut self, line: &str) {
        let t = truncate_chars(line.trim(), 220);
        if t.is_empty() {
            return;
        }
        self.log.push_back(t);
        while self.log.len() > 60 {
            self.log.pop_front();
        }
    }

    fn feed<F: FnMut(Progress)>(&mut self, bytes: &[u8], callback: &mut F) {
        self.pending.extend_from_slice(bytes);
        while let Some(pos) = self
            .pending
            .iter()
            .position(|&b| b == b'\r' || b == b'\n')
        {
            let token: Vec<u8> = self.pending.drain(..=pos).collect();
            self.handle(&token[..token.len() - 1], callback);
        }
    }

    fn finish<F: FnMut(Progress)>(&mut self, callback: &mut F) {
        if !self.pending.is_empty() {
            let token: Vec<u8> = std::mem::take(&mut self.pending);
            self.handle(&token, callback);
        }
    }

    fn emit<F: FnMut(Progress)>(&mut self, phase: &str, message: &str, callback: &mut F) {
        let elapsed = self.started.elapsed().as_secs_f64();
        let bytes_per_sec = 0;
        let _ = elapsed;
        callback(Progress {
            operation: "flash".into(),
            done: 0,
            total: 0,
            percent: self.percent.clamp(0.0, 100.0),
            phase: phase.into(),
            message: message.into(),
            bytes_per_sec,
        });
        self.last_emit = Instant::now();
    }

    fn handle<F: FnMut(Progress)>(&mut self, raw: &[u8], callback: &mut F) {
        let lossy = String::from_utf8_lossy(raw);
        let clean = strip_ansi(&lossy);
        let text = clean.trim();
        if text.is_empty() {
            return;
        }

        // Extract a percentage such as "45%" from the token.
        let bytes = text.as_bytes();
        let mut parsed_percent: Option<f64> = None;
        for (i, b) in bytes.iter().enumerate() {
            if *b == b'%' {
                let mut start = i;
                while start > 0 && bytes[start - 1].is_ascii_digit() {
                    start -= 1;
                }
                if start < i {
                    if let Ok(v) = text[start..i].parse::<f64>() {
                        parsed_percent = Some(v.clamp(0.0, 100.0));
                    }
                }
            }
        }

        if let Some(cmd_idx) = text.find("Start Cmd:") {
            let cmd = text[cmd_idx + "Start Cmd:".len()..].trim();
            self.push_log(text);
            if !cmd.is_empty() {
                self.stage = format!("UUU: {}", truncate_chars(cmd, 100));
                let msg = self.stage.clone();
                self.emit("writing", &msg, callback);
            }
            return;
        }

        if parsed_percent.is_some() {
            // Progress tokens usually contain only "NN%" (plus optional color codes).
            let rest: String = text
                .chars()
                .filter(|c| !c.is_ascii_digit() && *c != '%' && !c.is_whitespace())
                .collect();
            if rest.is_empty() {
                self.percent = parsed_percent.unwrap_or(self.percent);
                // uuu emits at most ~100 percentage updates per transfer.
                let msg = self.stage.clone();
                self.emit("writing", &msg, callback);
                return;
            }
        }

        let lower = text.to_lowercase();
        let is_failure = lower.contains(">fail")
            || lower.starts_with("fail")
            || lower.contains(" fail ")
            || lower.contains(" error:")
            || lower.starts_with("error");
        if is_failure && !(lower.contains("success") && lower.contains("failure 0")) {
            self.failed = true;
        }
        if text.contains("Okay") || lower.contains("download file") || lower.contains("decompress file") {
            let msg = truncate_chars(text, 120);
            self.stage = msg.clone();
            self.push_log(text);
            self.emit("writing", &msg, callback);
            return;
        }
        if text.contains("Wait for Known USB Device") {
            // Boot/ROM waiting is expected; keep it as a stage hint.
            if self.stage == "Running UUU" {
                self.stage = "Waiting for the i.MX USB device...".into();
                let msg = self.stage.clone();
                self.emit("preparing", &msg, callback);
            }
            return;
        }
        if let Some(dl) = text.find("Download file:") {
            let msg = truncate_chars(text[dl..].trim(), 120);
            self.stage = msg.clone();
            self.push_log(text);
            self.emit("writing", &msg, callback);
            return;
        }
        self.push_log(text);
    }

    fn log_tail(&self) -> Vec<String> {
        let skip_prefixes = [
            "Build in config",
            "Pctl",
            "====",
            "Wait for Known USB",
            "New USB Device Attached",
            "Run built-in script",
        ];
        let filtered: Vec<String> = self
            .log
            .iter()
            .filter(|l| !skip_prefixes.iter().any(|p| l.starts_with(p)))
            .cloned()
            .collect();
        filtered.into_iter().rev().take(20).collect::<Vec<_>>().into_iter().rev().collect()
    }
}

pub fn flash<F: FnMut(Progress)>(
    req: &UuuRequest,
    cancel: &AtomicBool,
    mut callback: F,
) -> Result<UuuResult, String> {
    let started = Instant::now();

    let exe = req.executable_path.trim();
    if exe.is_empty() {
        return Err("UUU executable path is empty".into());
    }
    if !Path::new(exe).is_file() {
        return Err(format!("UUU executable '{exe}' was not found"));
    }

    let (target_label, script_name) = match req.target.as_str() {
        "emmc" => ("eMMC", "emmc_all"),
        "sd" => ("microSD", "sd_all"),
        other => {
            return Err(format!(
                "Invalid UUU target '{other}' (expected 'emmc' or 'sd')"
            ))
        }
    };

    let bootloader = req.bootloader_path.trim();
    let image = req.image_path.trim();
    if bootloader.is_empty() {
        return Err("No bootloader file was selected for UUU".into());
    }
    if image.is_empty() {
        return Err("No image was selected for UUU".into());
    }
    if !Path::new(bootloader).is_file() {
        return Err(format!("Bootloader file '{bootloader}' was not found"));
    }
    if !Path::new(image).is_file() {
        return Err(format!("Image file '{image}' was not found"));
    }
    ensure_no_spaces(bootloader, "Bootloader")?;
    ensure_no_spaces(image, "Image")?;

    let bootloader_name = Path::new(bootloader)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| bootloader.to_string());
    let image_name = Path::new(image)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| image.to_string());

    callback(Progress {
        operation: "flash".into(),
        done: 0,
        total: 0,
        percent: 0.0,
        phase: "preparing".into(),
        message: format!("Starting UUU ({script_name}) for {target_label}"),
        bytes_per_sec: 0,
    });

    let mut command = Command::new(exe);
    command
        .arg("-v")
        .arg("-b")
        .arg(script_name)
        .arg(bootloader)
        .arg(image)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut command);
    let mut child = command
        .spawn()
        .map_err(|e| format!("Failed to start uuu: {e}"))?;

    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    let mut readers = Vec::new();
    if let Some(mut stdout) = child.stdout.take() {
        let tx = tx.clone();
        readers.push(thread::spawn(move || {
            let mut buf = [0u8; 2048];
            loop {
                match stdout.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        if tx.send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        }));
    }
    if let Some(mut stderr) = child.stderr.take() {
        let tx = tx.clone();
        readers.push(thread::spawn(move || {
            let mut buf = [0u8; 2048];
            loop {
                match stderr.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        if tx.send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        }));
    }
    drop(tx);

    let mut parser = OutputParser::new(started);
    let mut cancelled = false;
    loop {
        if cancel.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(chunk) => parser.feed(&chunk, &mut callback),
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    if cancelled {
        let _ = child.kill();
        let _ = child.wait();
        for r in readers {
            let _ = r.join();
        }
        return Err(ops::CANCELLED_MSG.to_string());
    }

    parser.finish(&mut callback);
    for r in readers {
        let _ = r.join();
    }
    let status = child
        .wait()
        .map_err(|e| format!("Failed to wait for uuu: {e}"))?;

    if !status.success() || parser.failed {
        let tail = parser.log_tail();
        let detail = tail
            .iter()
            .rev()
            .take(8)
            .cloned()
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join(" | ");
        let mut msg = format!(
            "UUU failed{}",
            status
                .code()
                .map(|c| format!(" (exit code {c})"))
                .unwrap_or_default()
        );
        if !detail.is_empty() {
            msg.push_str(": ");
            msg.push_str(&truncate_chars(&detail, 600));
        }
        return Err(msg);
    }

    callback(Progress {
        operation: "flash".into(),
        done: 0,
        total: 0,
        percent: 100.0,
        phase: "finishing".into(),
        message: "UUU finished".into(),
        bytes_per_sec: 0,
    });

    Ok(UuuResult {
        elapsed_ms: started.elapsed().as_millis() as u64,
        target: target_label.to_string(),
        image_name,
        bootloader_name,
        log_tail: parser.log_tail(),
        warnings: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_percent_and_stage_output() {
        let mut p = OutputParser::new(Instant::now());
        let mut events = Vec::new();
        p.feed(
            b"\x1b[33m\r25%\x1b[0m\r1:2 Start Cmd:SDP: boot -f flash.bin\r50%\r[==========] Done\r",
            &mut |ev: Progress| events.push((ev.percent, ev.phase, ev.message)),
        );
        p.finish(&mut |_| {});
        assert!(events.iter().any(|(pct, _, _)| *pct == 25.0));
        assert!(events.iter().any(|(pct, _, _)| *pct == 50.0));
        assert!(events.iter().any(|(_, phase, msg)| phase == "writing" && msg.contains("SDP: boot")));
    }

    #[test]
    fn flags_fail_lines_but_not_zero_failures() {
        let mut p = OutputParser::new(Instant::now());
        p.feed(b"Success 0    Failure 0\n", &mut |_| {});
        assert!(!p.failed);
        p.feed(b"\r1:2 Fail something bad\r\n", &mut |_| {});
        assert!(p.failed);
    }

    #[test]
    fn rejects_paths_with_spaces() {
        assert!(ensure_no_spaces("C:\\flash.bin", "Bootloader").is_ok());
        assert!(ensure_no_spaces("C:\\my folder\\flash.bin", "Bootloader").is_err());
    }

    #[test]
    fn validates_request_errors() {
        let cancel = AtomicBool::new(false);
        let req = UuuRequest {
            executable_path: String::new(),
            target: "emmc".into(),
            bootloader_path: String::new(),
            image_path: String::new(),
        };
        let err = flash(&req, &cancel, |_| {}).unwrap_err();
        assert!(err.contains("executable"));
    }

    #[test]
    fn auto_detects_bundled_uuu() {
        // The repository/installer ships resources/uuu/uuu.exe, so auto-detection
        // must find and probe it without any configuration.
        let p = probe(None);
        assert!(p.found, "expected bundled uuu to be found: {}", p.message);
        assert!(
            p.path
                .as_deref()
                .map(|path| path.to_lowercase().contains("uuu"))
                .unwrap_or(false),
            "unexpected path: {:?}",
            p.path
        );
        assert!(p
            .version
            .as_deref()
            .unwrap_or("")
            .to_lowercase()
            .contains("uuu"));
    }

    /// Optional check against a real `uuu.exe`: probes the version and verifies
    /// that cancellation kills a waiting uuu process. Set YOCTO_TEST_UUU_EXE.
    #[test]
    fn real_uuu_probe_and_cancel() {
        let Ok(exe) = std::env::var("YOCTO_TEST_UUU_EXE") else {
            return;
        };
        let p = probe(Some(exe.clone()));
        assert!(p.found, "probe failed: {}", p.message);
        assert!(
            p.version
                .as_deref()
                .unwrap_or("")
                .to_lowercase()
                .contains("uuu (universal update utility)"),
            "unexpected version: {:?}",
            p.version
        );

        let dir = std::env::temp_dir().join(format!("uuu-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let boot = dir.join("flash.bin");
        let img = dir.join("image.wic");
        std::fs::write(&boot, b"dummy").unwrap();
        std::fs::write(&img, b"dummy").unwrap();

        let req = UuuRequest {
            executable_path: exe,
            target: "emmc".into(),
            bootloader_path: boot.to_string_lossy().into_owned(),
            image_path: img.to_string_lossy().into_owned(),
        };
        let cancel = std::sync::Arc::new(AtomicBool::new(false));
        let cancel_thread = cancel.clone();
        let handle = std::thread::spawn(move || flash(&req, &cancel_thread, |_| {}));
        std::thread::sleep(Duration::from_millis(1200));
        cancel.store(true, Ordering::SeqCst);
        let err = handle.join().unwrap().unwrap_err();
        assert_eq!(err, ops::CANCELLED_MSG);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
