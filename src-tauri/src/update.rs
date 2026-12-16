//! Auto-updater: checks the project's GitHub Releases for a newer version,
//! downloads the SHA-256-verified NSIS installer and launches it silently in
//! update mode (`/S /UPDATE /R`), which closes and restarts the app.

use std::cmp::Ordering;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::deps;

const DEFAULT_UPDATE_API_URL: &str =
    "https://api.github.com/repos/sergioDAWzgz/Yocto-Dump-Flash-GUI/releases/latest";
const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub available: bool,
    pub release_name: String,
    pub release_notes: String,
    pub published_at: String,
    pub html_url: String,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub asset_url: Option<String>,
    pub checksums_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    pub version: String,
    pub installer_path: String,
    pub launched: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub phase: String,
    pub done: u64,
    pub total: u64,
    pub percent: f64,
    pub message: String,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    #[serde(default)]
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Debug, Deserialize)]
struct GhAsset {
    #[serde(default)]
    name: String,
    #[serde(default)]
    size: Option<u64>,
    #[serde(default)]
    browser_download_url: Option<String>,
}

fn normalize_version(tag: &str) -> String {
    tag.trim()
        .trim_start_matches(|c| c == 'v' || c == 'V')
        .to_string()
}

fn version_parts(version: &str) -> Vec<u64> {
    let base = version
        .trim()
        .trim_start_matches(|c| c == 'v' || c == 'V')
        .split(['-', '+'])
        .next()
        .unwrap_or("");
    let mut parts = Vec::new();
    for seg in base.split('.') {
        let digits: String = seg.chars().take_while(|c| c.is_ascii_digit()).collect();
        parts.push(digits.parse::<u64>().unwrap_or(0));
    }
    while parts.len() < 3 {
        parts.push(0);
    }
    parts
}

pub fn compare_versions(a: &str, b: &str) -> Ordering {
    let pa = version_parts(a);
    let pb = version_parts(b);
    pa.cmp(&pb)
}

pub fn parse_release_json(json: &str) -> Result<UpdateInfo, String> {
    let release: GhRelease =
        serde_json::from_str(json).map_err(|e| format!("Invalid update metadata from GitHub: {e}"))?;
    let latest_version = normalize_version(&release.tag_name);
    if latest_version.is_empty() {
        return Err("The latest GitHub release has no tag name".into());
    }
    let current_version = CURRENT_VERSION.to_string();
    let available = compare_versions(&latest_version, &current_version) == Ordering::Greater;

    let mut installer: Option<&GhAsset> = None;
    let mut checksums: Option<&GhAsset> = None;
    for asset in &release.assets {
        let lower = asset.name.to_lowercase();
        if checksums.is_none() && (lower == "sha256sums.txt" || lower.contains("sha256sums")) {
            checksums = Some(asset);
        }
        if installer.is_none() && lower.ends_with(".exe") && lower.contains("setup") {
            installer = Some(asset);
        }
    }
    if installer.is_none() {
        installer = release
            .assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(".exe"));
    }

    Ok(UpdateInfo {
        current_version,
        latest_version: latest_version.clone(),
        available,
        release_name: release
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| format!("Yocto Dump & Flash v{latest_version}")),
        release_notes: release.body.unwrap_or_default(),
        published_at: release.published_at.unwrap_or_default(),
        html_url: release.html_url.unwrap_or_default(),
        asset_name: installer.map(|a| a.name.clone()),
        asset_size: installer.and_then(|a| a.size),
        asset_url: installer.and_then(|a| a.browser_download_url.clone()),
        checksums_url: checksums.and_then(|a| a.browser_download_url.clone()),
    })
}

fn curl_get(url: &str) -> Result<Vec<u8>, String> {
    let curl = deps::curl_program()?;
    let mut cmd = Command::new(curl);
    cmd.arg("-sSL")
        .arg("--fail")
        .arg("--show-error")
        .arg("--max-time")
        .arg("25")
        .arg("-H")
        .arg("User-Agent: Yocto-Dump-Flash-Updater")
        .arg("-H")
        .arg("Accept: application/vnd.github+json")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    deps::hide_console(&mut cmd);
    let out = cmd
        .output()
        .map_err(|e| format!("Failed to run curl for the update request: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!(
            "Update request failed: {}",
            if err.is_empty() {
                format!("curl exit code {:?}", out.status.code())
            } else {
                err
            }
        ));
    }
    Ok(out.stdout)
}

pub(crate) fn check_update_from_url(url: &str) -> Result<UpdateInfo, String> {
    let body = curl_get(url)?;
    let text = String::from_utf8(body).map_err(|_| "Update metadata is not valid UTF-8".to_string())?;
    parse_release_json(&text)
}

pub fn check_update() -> Result<UpdateInfo, String> {
    let url = std::env::var("YDF_UPDATE_API_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_UPDATE_API_URL.to_string());
    check_update_from_url(&url)
}

fn parse_checksum_for(checksums_text: &str, asset_name: &str) -> Option<String> {
    for line in checksums_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut fields = trimmed.split_whitespace();
        let Some(hash) = fields.next() else { continue };
        let Some(name) = fields.next() else { continue };
        let name = name.trim_start_matches('*');
        if hash.len() == 64
            && hash.chars().all(|c| c.is_ascii_hexdigit())
            && name.eq_ignore_ascii_case(asset_name)
        {
            return Some(hash.to_lowercase());
        }
    }
    None
}

fn emit<F: FnMut(UpdateProgress)>(
    callback: &mut F,
    phase: &str,
    done: u64,
    total: u64,
    percent: f64,
    message: &str,
) {
    callback(UpdateProgress {
        phase: phase.into(),
        done,
        total,
        percent: percent.clamp(0.0, 100.0),
        message: message.into(),
    });
}

pub fn download_and_install_update<F: FnMut(UpdateProgress)>(
    mut callback: F,
) -> Result<UpdateInstallResult, String> {
    let started = Instant::now();
    emit(
        &mut callback,
        "preparing",
        0,
        0,
        0.0,
        "Checking the latest release",
    );

    let info = check_update()?;
    if !info.available {
        return Err(format!(
            "You are already running the latest version (v{}).",
            info.current_version
        ));
    }
    let asset_name = info
        .asset_name
        .clone()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "The latest release does not include an installer asset".to_string())?;
    let asset_url = info
        .asset_url
        .clone()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "The latest release installer has no download URL".to_string())?;
    let checksums_url = info
        .checksums_url
        .clone()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            "The latest release does not include a SHA256SUMS.txt asset for verification"
                .to_string()
        })?;

    let file_name = Path::new(&asset_name)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| s.to_lowercase().ends_with(".exe"))
        .ok_or_else(|| "The update asset is not a valid Windows installer name".to_string())?;

    emit(
        &mut callback,
        "preparing",
        0,
        0,
        0.0,
        &format!("Fetching checksum for {file_name}"),
    );
    let checksums_bytes = curl_get(&checksums_url)?;
    let checksums_text = String::from_utf8_lossy(&checksums_bytes);
    let expected_hash = parse_checksum_for(&checksums_text, &asset_name).ok_or_else(|| {
        format!("SHA256SUMS.txt does not contain a checksum for {asset_name}")
    })?;

    let dir = deps::app_data_dir_or_default()?.join("updates");
    let dest = dir.join(&file_name);
    let total = info.asset_size.unwrap_or(0);

    let version_label = info.latest_version.clone();
    let mut last_emit = Instant::now() - std::time::Duration::from_secs(1);
    deps::download_verified_progress(
        &asset_url,
        &dest,
        &expected_hash,
        Some(total),
        |done, total| {
            if last_emit.elapsed() < std::time::Duration::from_millis(80) && total > 0 && done < total
            {
                return;
            }
            last_emit = Instant::now();
            let percent = if total > 0 {
                (done as f64 / total as f64) * 100.0
            } else {
                0.0
            };
            emit(
                &mut callback,
                "downloading",
                done,
                total,
                percent,
                &format!("Downloading update v{version_label}"),
            );
        },
    )?;

    emit(
        &mut callback,
        "verifying",
        total,
        total,
        100.0,
        "Checksum verified; preparing the installer",
    );

    let no_launch = std::env::var("YDF_UPDATE_NO_LAUNCH")
        .map(|v| !v.trim().is_empty() && v.trim() != "0")
        .unwrap_or(false);
    if no_launch {
        emit(
            &mut callback,
            "launching",
            0,
            0,
            100.0,
            "Installer launch skipped (test mode)",
        );
        return Ok(UpdateInstallResult {
            version: info.latest_version,
            installer_path: dest.to_string_lossy().into_owned(),
            launched: false,
            message: "Update installer downloaded and verified (launch skipped).".into(),
        });
    }

    emit(
        &mut callback,
        "launching",
        0,
        0,
        100.0,
        "Launching the update installer",
    );

    let mut cmd = Command::new(&dest);
    cmd.args(["/S", "/UPDATE", "/R"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch the update installer '{}': {e}", dest.display()))?;
    // Detached: the installer closes this app and restarts it in update mode.
    drop(child);

    emit(
        &mut callback,
        "launching",
        0,
        0,
        100.0,
        "Installer launched. The app will restart automatically",
    );
    let _ = started.elapsed();

    Ok(UpdateInstallResult {
        version: info.latest_version,
        installer_path: dest.to_string_lossy().into_owned(),
        launched: true,
        message: "The update installer was launched. The application will close and restart automatically.".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    static UPDATE_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn compares_versions() {
        assert_eq!(compare_versions("0.2.0", "0.1.0"), Ordering::Greater);
        assert_eq!(compare_versions("v0.10.0", "0.9.9"), Ordering::Greater);
        assert_eq!(compare_versions("0.1.0", "0.1.0"), Ordering::Equal);
        assert_eq!(compare_versions("0.1.0", "0.2.0"), Ordering::Less);
        assert_eq!(compare_versions("1.0", "1.0.0"), Ordering::Equal);
    }

    #[test]
    fn parses_release_metadata_and_assets() {
        let json = r#"{
            "tag_name": "v99.0.0",
            "name": "Yocto Dump & Flash v99.0.0",
            "body": "Notes line 1\n- item",
            "published_at": "2026-12-16T13:00:00Z",
            "html_url": "https://github.com/sergioDAWzgz/Yocto-Dump-Flash-GUI/releases/tag/v99.0.0",
            "assets": [
                {"name": "SHA256SUMS.txt", "size": 100, "browser_download_url": "https://example.test/SHA256SUMS.txt"},
                {"name": "Yocto-Dump-Flash_99.0.0_x64-setup.exe", "size": 1234, "browser_download_url": "https://example.test/setup.exe"}
            ]
        }"#;
        let info = parse_release_json(json).unwrap();
        assert_eq!(info.latest_version, "99.0.0");
        assert_eq!(info.current_version, env!("CARGO_PKG_VERSION"));
        assert!(info.available);
        assert_eq!(info.release_name, "Yocto Dump & Flash v99.0.0");
        assert_eq!(info.release_notes, "Notes line 1\n- item");
        assert_eq!(
            info.asset_name.as_deref(),
            Some("Yocto-Dump-Flash_99.0.0_x64-setup.exe")
        );
        assert_eq!(info.asset_size, Some(1234));
        assert_eq!(
            info.checksums_url.as_deref(),
            Some("https://example.test/SHA256SUMS.txt")
        );
    }

    #[test]
    fn parses_checksum_lines() {
        let text = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  first.bin\n\
                    bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  *Installer.exe\n";
        assert_eq!(
            parse_checksum_for(text, "installer.exe").as_deref(),
            Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        );
        assert_eq!(parse_checksum_for(text, "missing.exe"), None);
        assert_eq!(parse_checksum_for("not a checksum line", "installer.exe"), None);
    }

    #[test]
    fn check_update_fetches_from_http_url() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut req = [0u8; 2048];
                let _ = stream.read(&mut req);
                let body = r#"{"tag_name":"v0.0.1","name":"Old","body":"","published_at":"","html_url":"","assets":[]}"#;
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(body.as_bytes());
            }
        });
        let info = check_update_from_url(&format!("http://{addr}/latest")).unwrap();
        handle.join().unwrap();
        assert_eq!(info.latest_version, "0.0.1");
        assert!(!info.available);
    }

    #[test]
    fn download_and_verify_update_without_launching() {
        use sha2::Digest;
        use std::io::{Read, Write};
        use std::net::TcpListener;
        let _guard = UPDATE_TEST_LOCK.lock().unwrap();

        let payload = b"MZ fake update installer payload".to_vec();
        let hash = hex::encode(sha2::Sha256::digest(&payload));
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let asset_name = "Yocto-Dump-Flash_999.0.0_x64-setup.exe";
        let api_body = format!(
            r#"{{"tag_name":"v999.0.0","name":"Yocto Dump & Flash v999.0.0","body":"- test notes","published_at":"2026-12-16T14:00:00Z","html_url":"http://{addr}/release","assets":[{{"name":"SHA256SUMS.txt","size":80,"browser_download_url":"http://{addr}/SHA256SUMS.txt"}},{{"name":"{asset_name}","size":{},"browser_download_url":"http://{addr}/setup.exe"}}]}}"#,
            payload.len()
        );
        let checksums_body = format!("{hash}  {asset_name}\n");
        let payload_for_server = payload.clone();
        let server = std::thread::spawn(move || {
            for _ in 0..3 {
                if let Ok((mut stream, _)) = listener.accept() {
                    let mut req = [0u8; 4096];
                    let n = stream.read(&mut req).unwrap_or(0);
                    let text = String::from_utf8_lossy(&req[..n]);
                    let path = text
                        .lines()
                        .next()
                        .and_then(|l| l.split_whitespace().nth(1))
                        .unwrap_or("/");
                    let body: Vec<u8> = match path {
                        "/latest" => api_body.clone().into_bytes(),
                        "/SHA256SUMS.txt" => checksums_body.clone().into_bytes(),
                        "/setup.exe" => payload_for_server.clone(),
                        _ => b"not found".to_vec(),
                    };
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = stream.write_all(header.as_bytes());
                    let _ = stream.write_all(&body);
                }
            }
        });

        let dir = std::env::temp_dir().join(format!(
            "yocto-update-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("YDF_UPDATE_API_URL", format!("http://{addr}/latest"));
        std::env::set_var("YDF_UPDATE_NO_LAUNCH", "1");
        std::env::set_var("YDF_APP_DATA_DIR", &dir);

        let mut events = Vec::new();
        let result = download_and_install_update(|p| events.push(p)).unwrap();
        server.join().ok();

        std::env::remove_var("YDF_UPDATE_API_URL");
        std::env::remove_var("YDF_UPDATE_NO_LAUNCH");
        std::env::remove_var("YDF_APP_DATA_DIR");

        assert_eq!(result.version, "999.0.0");
        assert!(!result.launched);
        assert!(events.iter().any(|e| e.phase == "downloading"));
        assert!(events.iter().any(|e| e.phase == "verifying"));
        assert!(events.iter().any(|e| e.phase == "launching"));
        let installer = dir.join("updates").join(asset_name);
        assert!(installer.is_file());
        assert_eq!(std::fs::read(&installer).unwrap(), payload);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Optional live check against the real GitHub API. Set YOCTO_TEST_UPDATE_LIVE=1.
    #[test]
    fn live_check_update_if_enabled() {
        if std::env::var("YOCTO_TEST_UPDATE_LIVE").is_err() {
            return;
        }
        let _guard = UPDATE_TEST_LOCK.lock().unwrap();
        let info = check_update().expect("check_update failed against GitHub");
        assert!(!info.latest_version.is_empty());
        assert!(info.asset_name.is_some(), "release has no setup asset: {info:?}");
        assert!(info.checksums_url.is_some(), "release has no SHA256SUMS asset: {info:?}");
        println!(
            "update check: current={} latest={} available={} asset={:?} size={:?}",
            info.current_version, info.latest_version, info.available, info.asset_name, info.asset_size
        );
    }
}
