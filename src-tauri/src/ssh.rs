//! SSH transport: flash and dump a block device on a booted Linux board using
//! the Windows OpenSSH client (`ssh.exe`) with streamed stdin/stdout.
//!
//! Password authentication (including an empty password, as used by the
//! bring-up Yocto image) is supplied non-interactively through the app's own
//! executable acting as `SSH_ASKPASS` helper (see `main.rs`).

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::atomic::AtomicBool;
use std::thread;
use std::time::Instant;

use flate2::write::GzEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};

use crate::disks::{self, PartitionInfo};
use crate::image;
use crate::ops::{self, BlockTarget, DumpResult, FlashResult, Progress};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshConnection {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub device_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshFlashRequest {
    #[serde(flatten)]
    pub connection: SshConnection,
    pub image_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshDumpRequest {
    #[serde(flatten)]
    pub connection: SshConnection,
    pub output_path: String,
    pub compress_gzip: bool,
    pub trim_to_partitions: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshProbeResult {
    pub host: String,
    pub device_path: String,
    pub device_exists: bool,
    pub is_block_device: bool,
    pub device_size_bytes: Option<u64>,
    pub trimmed_size_bytes: Option<u64>,
    pub has_partition_table: bool,
    pub partitions: Vec<PartitionInfo>,
    pub kernel: String,
    pub warnings: Vec<String>,
}

pub fn validate_host(host: &str) -> Result<(), String> {
    let h = host.trim();
    if h.is_empty() {
        return Err("SSH host is empty".into());
    }
    if h.starts_with('-') {
        return Err("SSH host must not start with '-'".into());
    }
    if h.len() > 255 || !h.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':' | '[' | ']')) {
        return Err("SSH host contains invalid characters".into());
    }
    Ok(())
}

pub fn validate_username(username: &str) -> Result<(), String> {
    let u = username.trim();
    if u.is_empty() {
        return Err("SSH username is empty".into());
    }
    if u.starts_with('-')
        || u.len() > 64
        || !u.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err("SSH username contains invalid characters".into());
    }
    Ok(())
}

pub fn validate_device_path(device_path: &str) -> Result<(), String> {
    let d = device_path.trim();
    if d.is_empty() {
        return Err("Device path is empty".into());
    }
    if !d.starts_with('/') {
        return Err("Device path must be an absolute path (e.g. /dev/mmcblk2)".into());
    }
    if d.len() < 2
        || d.len() > 128
        || !d
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.'))
    {
        return Err("Device path contains invalid characters".into());
    }
    Ok(())
}

fn validate_connection(conn: &SshConnection) -> Result<(), String> {
    if conn.port == 0 {
        return Err("SSH port must be between 1 and 65535".into());
    }
    validate_host(&conn.host)?;
    validate_username(&conn.username)?;
    validate_device_path(&conn.device_path)?;
    if conn.password.contains('\0') {
        return Err("SSH password contains an unsupported NUL character".into());
    }
    Ok(())
}

pub fn find_ssh_program() -> Option<String> {
    if let Ok(p) = std::env::var("YDF_SSH_BIN") {
        let p = p.trim();
        if !p.is_empty() && Path::new(p).is_file() {
            return Some(p.to_string());
        }
    }
    if let Ok(root) = std::env::var("SystemRoot") {
        let candidate = PathBuf::from(root).join("System32").join("OpenSSH").join("ssh.exe");
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().into_owned());
        }
    }
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            for name in ["ssh.exe", "ssh"] {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate.to_string_lossy().into_owned());
                }
            }
        }
    }
    None
}

fn ssh_program() -> String {
    find_ssh_program().unwrap_or_else(|| "ssh.exe".to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshClientInfo {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub message: String,
}

/// Detect the Windows OpenSSH client used by the SSH transport.
pub fn check_client() -> SshClientInfo {
    let Some(path) = find_ssh_program() else {
        return SshClientInfo {
            found: false,
            path: None,
            version: None,
            message: "The Windows OpenSSH Client (ssh.exe) was not found. Install it from this app or from Settings > System > Optional features > OpenSSH Client.".into(),
        };
    };
    let mut cmd = Command::new(&path);
    cmd.arg("-V")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut cmd);
    let version = cmd.output().ok().and_then(|out| {
        let combined = format!(
            "{}\n{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        combined
            .lines()
            .map(|l| l.trim())
            .find(|l| !l.is_empty())
            .map(|l| l.to_string())
    });
    SshClientInfo {
        found: true,
        path: Some(path),
        version,
        message: "Windows OpenSSH Client is available.".into(),
    }
}

/// Install the Windows OpenSSH Client optional feature via PowerShell/DISM.
pub fn install_client() -> Result<SshClientInfo, String> {
    let before = check_client();
    if before.found {
        return Ok(before);
    }
    let powershell = std::env::var("SystemRoot")
        .map(|r| {
            PathBuf::from(r)
                .join("System32")
                .join("WindowsPowerShell")
                .join("v1.0")
                .join("powershell.exe")
        })
        .unwrap_or_else(|_| PathBuf::from("powershell.exe"));
    let mut cmd = Command::new(&powershell);
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0 | Out-String",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    hide_console_window(&mut cmd);
    let out = cmd
        .output()
        .map_err(|e| format!("Failed to start PowerShell to install OpenSSH Client: {e}"))?;

    let after = check_client();
    if after.found {
        return Ok(after);
    }

    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    let detail = combined
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .take(6)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join(" | ");
    let mut msg = format!(
        "OpenSSH Client installation did not complete{}",
        out.status
            .code()
            .map(|c| format!(" (exit code {c})"))
            .unwrap_or_default()
    );
    if !detail.is_empty() {
        msg.push_str(": ");
        msg.push_str(&detail);
    }
    msg.push_str(". You can also install it from Settings > System > Optional features > OpenSSH Client.");
    Err(msg)
}

fn ssh_args(conn: &SshConnection, remote_cmd: &str) -> Result<Vec<String>, String> {
    validate_connection(conn)?;
    Ok(vec![
        "-T".into(),
        "-x".into(),
        "-o".into(),
        "BatchMode=no".into(),
        "-o".into(),
        "StrictHostKeyChecking=no".into(),
        "-o".into(),
        "UserKnownHostsFile=NUL".into(),
        "-o".into(),
        "GlobalKnownHostsFile=NUL".into(),
        "-o".into(),
        "LogLevel=ERROR".into(),
        "-o".into(),
        "ConnectTimeout=10".into(),
        "-o".into(),
        "NumberOfPasswordPrompts=1".into(),
        "-o".into(),
        "PubkeyAuthentication=no".into(),
        "-o".into(),
        "GSSAPIAuthentication=no".into(),
        "-o".into(),
        "PreferredAuthentications=password,keyboard-interactive".into(),
        "-p".into(),
        conn.port.to_string(),
        format!("{}@{}", conn.username.trim(), conn.host.trim()),
        remote_cmd.into(),
    ])
}

#[cfg(windows)]
fn hide_console_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console_window(_cmd: &mut Command) {}

fn build_ssh_command(conn: &SshConnection, remote_cmd: &str) -> Result<Command, String> {
    let args = ssh_args(conn, remote_cmd)?;
    let exe = std::env::current_exe()
        .map_err(|e| format!("Cannot resolve the executable path for SSH askpass: {e}"))?;
    let mut cmd = Command::new(ssh_program());
    cmd.args(&args);
    cmd.env("SSH_ASKPASS", exe)
        .env("SSH_ASKPASS_REQUIRE", "force")
        .env("YDF_ASKPASS", "1")
        .env("YDF_ASKPASS_PASSWORD", &conn.password)
        .env("DISPLAY", "localhost:0");
    hide_console_window(&mut cmd);
    Ok(cmd)
}

fn clean_stderr(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let mut lines: Vec<String> = text
        .lines()
        .map(|l| {
            // Strip ANSI escape sequences if any.
            let mut out = String::new();
            let mut chars = l.chars().peekable();
            while let Some(c) = chars.next() {
                if c == '\u{1b}' {
                    if chars.peek() == Some(&'[') {
                        chars.next();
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
            out.trim().to_string()
        })
        .filter(|l| !l.is_empty())
        .collect();
    if lines.len() > 6 {
        lines = lines.split_off(lines.len() - 6);
    }
    lines.join(" | ")
}

fn exit_error(prefix: &str, stderr: &[u8], code: Option<i32>) -> String {
    let msg = clean_stderr(stderr);
    if msg.is_empty() {
        format!("{prefix} (exit code {})", code.unwrap_or(-1))
    } else {
        format!("{prefix}: {msg}")
    }
}

fn run_ssh(conn: &SshConnection, remote_cmd: &str) -> Result<std::process::Output, String> {
    let mut cmd = build_ssh_command(conn, remote_cmd)?;
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let out = cmd
        .output()
        .map_err(|e| format!("Failed to run {}: {e}", ssh_program()))?;
    if !out.status.success() {
        return Err(exit_error("SSH command failed", &out.stderr, out.status.code()));
    }
    Ok(out)
}

fn parse_probe_values(stdout: &str) -> ProbeValues {
    let mut vals = ProbeValues::default();
    for line in stdout.lines() {
        let line = line.trim();
        if let Some(v) = line.strip_prefix("DEV=") {
            vals.device_exists = v.trim() == "1";
        } else if let Some(v) = line.strip_prefix("ISBLK=") {
            vals.is_block_device = v.trim() == "1";
        } else if let Some(v) = line.strip_prefix("KERNEL=") {
            vals.kernel = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("BLOCKDEV=") {
            vals.block_dev_size = v.trim().parse::<u64>().ok().filter(|&v| v > 0);
        } else if let Some(v) = line.strip_prefix("SECTORS=") {
            vals.sectors = v.trim().parse::<u64>().ok().filter(|&v| v > 0);
        }
    }
    if vals.block_dev_size.is_none() {
        vals.block_dev_size = vals.sectors.map(|s| s.saturating_mul(512));
    }
    vals
}

#[derive(Default)]
struct ProbeValues {
    device_exists: bool,
    is_block_device: bool,
    kernel: String,
    block_dev_size: Option<u64>,
    sectors: Option<u64>,
}

pub fn probe(conn: &SshConnection) -> Result<SshProbeResult, String> {
    validate_connection(conn)?;
    let dev = conn.device_path.trim();
    let inspect_cmd = format!(
        "if [ -b '{dev}' ]; then echo DEV=1; else echo DEV=0; fi; \
         if [ -b '{dev}' ]; then echo ISBLK=1; else echo ISBLK=0; fi; \
         echo KERNEL=$(uname -srm 2>/dev/null); \
         S=$(cat /sys/class/block/$(basename '{dev}')/size 2>/dev/null); echo SECTORS=$S; \
         B=$(blockdev --getsize64 '{dev}' 2>/dev/null); echo BLOCKDEV=$B"
    );
    let out = run_ssh(conn, &inspect_cmd)?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let vals = parse_probe_values(&stdout);

    let mut warnings = Vec::new();
    let mut partitions = Vec::new();
    let mut has_partition_table = false;
    let mut trimmed_size_bytes = None;

    if vals.device_exists && !vals.is_block_device {
        warnings.push(format!("'{}' exists but is not a block device", dev));
    }

    if vals.device_exists && vals.is_block_device {
        if let Some(size) = vals.block_dev_size {
            let prefix_cmd = format!("dd if='{dev}' bs=64K count=1 2>/dev/null");
            let mut prefix_cmd_builder = build_ssh_command(conn, &prefix_cmd)?;
            prefix_cmd_builder
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            match prefix_cmd_builder.output() {
                Ok(prefix_out) if prefix_out.status.success() || !prefix_out.stdout.is_empty() => {
                    let analysis = disks::analyze_partitions(&prefix_out.stdout, size, 512);
                    has_partition_table = analysis.has_partition_table;
                    partitions = analysis.partitions;
                    if has_partition_table {
                        trimmed_size_bytes = Some(analysis.trimmed_size_bytes);
                    }
                }
                Ok(prefix_out) => {
                    warnings.push(format!(
                        "Could not read the partition table: {}",
                        clean_stderr(&prefix_out.stderr)
                    ));
                }
                Err(e) => warnings.push(format!("Could not read the partition table: {e}")),
            }
        } else {
            warnings.push("Could not determine the device size".into());
        }
    }

    Ok(SshProbeResult {
        host: conn.host.trim().to_string(),
        device_path: dev.to_string(),
        device_exists: vals.device_exists,
        is_block_device: vals.is_block_device,
        device_size_bytes: vals.block_dev_size,
        trimmed_size_bytes,
        has_partition_table,
        partitions,
        kernel: vals.kernel,
        warnings,
    })
}

struct StdinTarget {
    stdin: Option<ChildStdin>,
    offset: u64,
}

impl BlockTarget for StdinTarget {
    fn sector_size(&self) -> u32 {
        512
    }

    fn write_at(&mut self, offset: u64, data: &[u8]) -> Result<(), String> {
        if offset != self.offset {
            return Err("SSH flash only supports sequential writes".into());
        }
        let stdin = self
            .stdin
            .as_mut()
            .ok_or_else(|| "SSH stdin is closed".to_string())?;
        stdin
            .write_all(data)
            .map_err(|e| format!("Failed to stream image data over SSH: {e}"))?;
        self.offset += data.len() as u64;
        Ok(())
    }

    fn flush(&mut self) -> Result<(), String> {
        if let Some(stdin) = self.stdin.as_mut() {
            stdin
                .flush()
                .map_err(|e| format!("Failed to flush SSH stream: {e}"))?;
        }
        Ok(())
    }
}

pub fn flash<F: FnMut(Progress)>(
    req: &SshFlashRequest,
    cancel: &AtomicBool,
    callback: F,
) -> Result<FlashResult, String> {
    let started = Instant::now();
    validate_connection(&req.connection)?;
    let info = image::probe_image_stream(&req.image_path)?;
    if info.image_size_bytes == 0 {
        return Err("Image is empty (or its gzip size trailer wrapped)".into());
    }
    let dev = req.connection.device_path.trim();
    let remote_cmd = format!(
        "if [ ! -b '{dev}' ]; then echo 'Not a block device: {dev}' >&2; exit 3; fi; dd of='{dev}' bs=4M conv=fsync 2>/dev/null"
    );
    let mut cmd = build_ssh_command(&req.connection, &remote_cmd)?;
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start SSH: {e}"))?;
    let child_stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to open SSH stdin".to_string())?;
    let stderr_handle = child.stderr.take().map(|mut stderr| {
        thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf);
            buf
        })
    });

    let mut target = StdinTarget {
        stdin: Some(child_stdin),
        offset: 0,
    };
    let mut reader = image::open_image_stream(Path::new(&req.image_path), info.compressed)?;
    let stream_result = ops::flash_stream(
        &mut reader,
        None,
        info.image_size_bytes,
        &mut target,
        false,
        cancel,
        callback,
    );

    // Close remote stdin so dd sees EOF and flushes.
    drop(target.stdin.take());

    match stream_result {
        Ok(stats) => {
            let status = child
                .wait()
                .map_err(|e| format!("Failed to wait for SSH: {e}"))?;
            let stderr = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            if !status.success() {
                return Err(exit_error("Remote dd failed", &stderr, status.code()));
            }
            Ok(FlashResult {
                bytes_written: stats.bytes_written,
                bytes_verified: 0,
                ranges_verified: 0,
                checksum_ok: false,
                elapsed_ms: started.elapsed().as_millis() as u64,
                warnings: Vec::new(),
            })
        }
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            let stderr = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            if e == ops::CANCELLED_MSG {
                return Err(e);
            }
            let msg = clean_stderr(&stderr);
            if msg.is_empty() {
                Err(e)
            } else {
                Err(format!("{e}: {msg}"))
            }
        }
    }
}

pub fn dump<F: FnMut(Progress)>(
    req: &SshDumpRequest,
    cancel: &AtomicBool,
    callback: F,
) -> Result<DumpResult, String> {
    let started = Instant::now();
    validate_connection(&req.connection)?;
    let dev = req.connection.device_path.trim();
    let probe_result = probe(&req.connection)?;
    if !probe_result.device_exists {
        return Err(format!("Device '{dev}' was not found on the target"));
    }
    if !probe_result.is_block_device {
        return Err(format!("'{dev}' is not a block device"));
    }
    let full_size = probe_result
        .device_size_bytes
        .ok_or_else(|| "Could not determine the remote device size".to_string())?;
    let length = if req.trim_to_partitions {
        probe_result.trimmed_size_bytes.unwrap_or(full_size)
    } else {
        full_size
    };
    if length == 0 {
        return Err("Nothing to dump: the remote device reports zero size".into());
    }
    let trimmed = length < full_size;

    let output_path = Path::new(&req.output_path);
    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            return Err(format!(
                "Output directory '{}' does not exist",
                parent.display()
            ));
        }
    }
    if output_path.is_dir() {
        return Err("Output path is a directory".into());
    }

    let remote_cmd = format!(
        "if [ ! -b '{dev}' ]; then echo 'Not a block device: {dev}' >&2; exit 3; fi; dd if='{dev}' bs=4M 2>/dev/null"
    );
    let mut cmd = build_ssh_command(&req.connection, &remote_cmd)?;
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start SSH: {e}"))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to open SSH stdout".to_string())?;
    let stderr_handle = child.stderr.take().map(|mut stderr| {
        thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf);
            buf
        })
    });

    let result = (|| -> Result<(u64, u64), String> {
        let file = File::create(output_path)
            .map_err(|e| format!("Cannot create '{}': {e}", output_path.display()))?;
        let mut limited = stdout.take(length);
        if req.compress_gzip {
            let mut encoder = GzEncoder::new(file, Compression::new(6));
            let uncompressed =
                ops::dump_stream(&mut limited, &mut encoder, length, true, cancel, callback)?;
            if uncompressed != length {
                return Err(format!(
                    "Remote disk ended early after {uncompressed} of {length} bytes"
                ));
            }
            let out = encoder
                .finish()
                .map_err(|e| format!("Failed to finish gzip stream: {e}"))?;
            out.sync_all()
                .map_err(|e| format!("Failed to sync output image: {e}"))?;
            let written = out
                .metadata()
                .map_err(|e| format!("Cannot stat output image: {e}"))?
                .len();
            Ok((written, uncompressed))
        } else {
            let mut out = file;
            let uncompressed =
                ops::dump_stream(&mut limited, &mut out, length, false, cancel, callback)?;
            if uncompressed != length {
                return Err(format!(
                    "Remote disk ended early after {uncompressed} of {length} bytes"
                ));
            }
            out.sync_all()
                .map_err(|e| format!("Failed to sync output image: {e}"))?;
            let written = out
                .metadata()
                .map_err(|e| format!("Cannot stat output image: {e}"))?
                .len();
            Ok((written, uncompressed))
        }
    })();

    match result {
        Ok((bytes_written, uncompressed_bytes)) => {
            let stderr = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            if trimmed {
                // Remote dd is still streaming past the trimmed length; stop it.
                let _ = child.kill();
                let _ = child.wait();
            } else {
                let status = child
                    .wait()
                    .map_err(|e| format!("Failed to wait for SSH: {e}"))?;
                if !status.success() && !stderr.is_empty() {
                    let _ = std::fs::remove_file(output_path);
                    return Err(exit_error("Remote dd failed", &stderr, status.code()));
                }
            }
            let mut warnings = probe_result.warnings.clone();
            if trimmed {
                warnings.retain(|w| !w.contains("partition table"));
            }
            Ok(DumpResult {
                bytes_written,
                uncompressed_bytes,
                elapsed_ms: started.elapsed().as_millis() as u64,
                warnings,
            })
        }
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            let stderr = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            let _ = std::fs::remove_file(output_path);
            if e == ops::CANCELLED_MSG {
                return Err(e);
            }
            let msg = clean_stderr(&stderr);
            if msg.is_empty() {
                Err(e)
            } else {
                Err(format!("{e}: {msg}"))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn conn(host: &str, user: &str, dev: &str) -> SshConnection {
        SshConnection {
            host: host.into(),
            port: 22,
            username: user.into(),
            password: String::new(),
            device_path: dev.into(),
        }
    }

    #[test]
    fn validates_connection_fields() {
        assert!(validate_connection(&conn("192.168.1.50", "root", "/dev/mmcblk2")).is_ok());
        assert!(validate_connection(&conn("board.local", "root", "/dev/mmcblk1")).is_ok());
        // option injection
        assert!(validate_connection(&conn("-oProxyCommand=calc", "root", "/dev/mmcblk2")).is_err());
        assert!(validate_connection(&conn("host with space", "root", "/dev/mmcblk2")).is_err());
        assert!(validate_connection(&conn("host", "root;reboot", "/dev/mmcblk2")).is_err());
        assert!(validate_connection(&conn("host", "root", "/dev/mmcblk2; rm -rf /")).is_err());
        assert!(validate_connection(&conn("host", "root", "mmcblk2")).is_err());
        let mut zero_port = conn("host", "root", "/dev/mmcblk2");
        zero_port.port = 0;
        assert!(validate_connection(&zero_port).is_err());
    }

    #[test]
    fn builds_expected_ssh_arguments() {
        let args = ssh_args(&conn("192.168.1.50", "root", "/dev/mmcblk2"), "dd of='/dev/mmcblk2' bs=4M conv=fsync 2>/dev/null").unwrap();
        assert!(args.contains(&"-T".to_string()));
        assert!(args.contains(&"StrictHostKeyChecking=no".to_string()));
        assert!(args.contains(&"UserKnownHostsFile=NUL".to_string()));
        assert!(args.contains(&"root@192.168.1.50".to_string()));
        // The remote command must be a single argument.
        assert_eq!(args.last().unwrap(), "dd of='/dev/mmcblk2' bs=4M conv=fsync 2>/dev/null");
        let p_idx = args.iter().position(|a| a == "-p").unwrap();
        assert_eq!(args[p_idx + 1], "22");
    }

    #[test]
    fn parses_probe_output() {
        let out = "DEV=1\nISBLK=1\nKERNEL=Linux 6.1.0 aarch64\nSECTORS=31227904\nBLOCKDEV=15988686848\n";
        let vals = parse_probe_values(out);
        assert!(vals.device_exists);
        assert!(vals.is_block_device);
        assert_eq!(vals.block_dev_size, Some(15_988_686_848));
        assert_eq!(vals.kernel, "Linux 6.1.0 aarch64");

        let out = "DEV=1\nISBLK=1\nKERNEL=Linux x\nSECTORS=2048\nBLOCKDEV=\n";
        let vals = parse_probe_values(out);
        assert_eq!(vals.block_dev_size, Some(2048 * 512));

        let out = "DEV=0\nISBLK=0\nKERNEL=Linux x\nSECTORS=\nBLOCKDEV=\n";
        let vals = parse_probe_values(out);
        assert!(!vals.device_exists);
        assert!(!vals.is_block_device);
        assert_eq!(vals.block_dev_size, None);
    }

    /// Optional check that the Windows OpenSSH client accepts our options and
    /// that connection failures surface a clean error. Set YOCTO_TEST_SSH_FAIL=1.
    #[test]
    fn ssh_failure_is_reported_cleanly() {
        if std::env::var("YOCTO_TEST_SSH_FAIL").is_err() {
            return;
        }
        let _guard = ENV_LOCK.lock().unwrap();
        let mut c = conn("127.0.0.1", "root", "/dev/mmcblk2");
        c.port = 1;
        let err = probe(&c).unwrap_err();
        assert!(
            err.to_lowercase().contains("ssh") || err.to_lowercase().contains("connect"),
            "unexpected error: {err}"
        );
        assert!(!err.contains("Bad configuration option"), "unexpected error: {err}");
    }

    #[test]
    fn detects_system_openssh_client() {
        if std::env::var_os("YDF_SSH_BIN").is_some() {
            return;
        }
        let system_ssh = std::env::var("SystemRoot")
            .map(|r| {
                PathBuf::from(r)
                    .join("System32")
                    .join("OpenSSH")
                    .join("ssh.exe")
            })
            .ok();
        if let Some(path) = system_ssh {
            if path.is_file() {
                let info = check_client();
                assert!(info.found);
                assert!(info.path.is_some());
                assert!(
                    info.version
                        .unwrap_or_default()
                        .to_lowercase()
                        .contains("openssh"),
                    "unexpected ssh version"
                );
            }
        }
    }

    /// End-to-end test of the SSH streaming pipeline using a fake `ssh`
    /// executable (selected through YDF_SSH_BIN). Set YOCTO_TEST_FAKE_SSH.
    #[test]
    fn fake_ssh_flash_probe_dump_roundtrip() {
        let Ok(fake_bin) = std::env::var("YOCTO_TEST_FAKE_SSH") else {
            return;
        };
        let _guard = ENV_LOCK.lock().unwrap();
        let dir = std::env::temp_dir().join(format!("ssh-fake-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let device_file = dir.join("device.img");
        std::env::set_var("YDF_SSH_BIN", &fake_bin);
        std::env::set_var("YDF_FAKE_SSH_FILE", &device_file);

        let image_path = dir.join("image.wic");
        let image_len = 2_097_664usize;
        let image: Vec<u8> = (0..image_len).map(|i| ((i * 31 + 7) % 251) as u8).collect();
        std::fs::write(&image_path, &image).unwrap();

        let conn = SshConnection {
            host: "192.0.2.10".into(),
            port: 22,
            username: "root".into(),
            password: String::new(),
            device_path: "/dev/mmcblk2".into(),
        };
        let cancel = AtomicBool::new(false);

        // Flash: streams the image to the fake remote dd.
        let flash_req = SshFlashRequest {
            connection: conn.clone(),
            image_path: image_path.to_string_lossy().into_owned(),
        };
        let res = flash(&flash_req, &cancel, |_| {}).unwrap();
        assert_eq!(res.bytes_written, image_len as u64);
        let written = std::fs::read(&device_file).unwrap();
        assert_eq!(written.len(), image_len);
        assert_eq!(written, image);

        // Probe: reads kernel/device size and the MBR partition table.
        let probe_res = probe(&conn).unwrap();
        assert!(probe_res.device_exists);
        assert!(probe_res.is_block_device);
        assert_eq!(probe_res.device_size_bytes, Some(image_len as u64));
        assert!(probe_res.has_partition_table);
        assert_eq!(probe_res.trimmed_size_bytes, Some(2_097_152u64));
        assert_eq!(probe_res.partitions.len(), 1);
        assert_eq!(probe_res.partitions[0].partition_type, "Linux");
        assert_eq!(probe_res.partitions[0].start_bytes, 2048 * 512);
        assert_eq!(probe_res.partitions[0].size_bytes, 2048 * 512);

        // Raw dump trimmed at the end of the partition.
        let out_raw = dir.join("dump.wic");
        let dump_req = SshDumpRequest {
            connection: conn.clone(),
            output_path: out_raw.to_string_lossy().into_owned(),
            compress_gzip: false,
            trim_to_partitions: true,
        };
        let d = dump(&dump_req, &cancel, |_| {}).unwrap();
        assert_eq!(d.uncompressed_bytes, 2_097_152);
        assert_eq!(d.bytes_written, 2_097_152);
        assert_eq!(std::fs::read(&out_raw).unwrap(), &image[..2_097_152]);

        // Full gzip dump.
        let out_gz = dir.join("dump.wic.gz");
        let dump_req_gz = SshDumpRequest {
            connection: conn.clone(),
            output_path: out_gz.to_string_lossy().into_owned(),
            compress_gzip: true,
            trim_to_partitions: false,
        };
        let d2 = dump(&dump_req_gz, &cancel, |_| {}).unwrap();
        assert_eq!(d2.uncompressed_bytes, image_len as u64);
        let mut decoded = Vec::new();
        flate2::read::MultiGzDecoder::new(std::fs::File::open(&out_gz).unwrap())
            .read_to_end(&mut decoded)
            .unwrap();
        assert_eq!(decoded, image);

        // Missing device: probe reports it instead of failing the connection.
        let mut bad_conn = conn.clone();
        bad_conn.device_path = "/dev/does-not-exist".into();
        let missing = probe(&bad_conn).unwrap();
        assert!(!missing.device_exists);
        assert!(!missing.is_block_device);
        assert_eq!(missing.device_size_bytes, None);
        assert!(missing.partitions.is_empty());

        std::env::remove_var("YDF_SSH_BIN");
        std::env::remove_var("YDF_FAKE_SSH_FILE");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
