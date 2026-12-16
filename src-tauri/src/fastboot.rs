//! Fastboot transport over USB (native fastboot protocol via `nusb`).
//!
//! Supports listing fastboot USB devices, reading `getvar` info / partition
//! list, and flashing an image file to a partition (`download` + `flash`).
//! The fastboot protocol has no generic read-back command, so dumping is not
//! supported over fastboot.

use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use nusb::descriptors::TransferType;
use nusb::io::{EndpointRead, EndpointWrite};
use nusb::transfer::{Bulk, Direction, In, Out};
use nusb::{Device, DeviceInfo, Interface, MaybeFuture};
use serde::{Deserialize, Serialize};

use crate::image;
use crate::ops::{self, Progress};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FastbootDevice {
    pub id: String,
    pub vendor_id: u16,
    pub product_id: u16,
    pub product: String,
    pub serial: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FastbootPartitionInfo {
    pub name: String,
    pub size_bytes: Option<u64>,
    #[serde(rename = "type")]
    pub partition_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FastbootDetails {
    pub product: String,
    pub serial: String,
    pub bootloader_version: String,
    pub protocol_version: String,
    pub partitions: Vec<FastbootPartitionInfo>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FastbootFlashRequest {
    pub device_id: String,
    pub partition: String,
    pub image_path: String,
    pub reboot_after: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FastbootFlashResult {
    pub partition: String,
    pub bytes_written: u64,
    pub elapsed_ms: u64,
    pub warnings: Vec<String>,
    pub rebooted: bool,
}

fn is_fastboot_device(info: &DeviceInfo) -> bool {
    let interfaces: Vec<_> = info.interfaces().collect();
    if !interfaces.is_empty() {
        return interfaces
            .iter()
            .any(|i| i.class() == 0xFF && i.subclass() == 0x42 && i.protocol() == 0x03)
            || info
                .product_string()
                .map(|p| p.to_lowercase().contains("fastboot"))
                .unwrap_or(false);
    }
    if info.class() == 0xFF && info.subclass() == 0x42 && info.protocol() == 0x03 {
        return true;
    }
    if info
        .product_string()
        .map(|p| p.to_lowercase().contains("fastboot"))
        .unwrap_or(false)
    {
        return true;
    }
    // Common fastboot gadget IDs (Google / U-Boot default gadget).
    matches!(
        (info.vendor_id(), info.product_id()),
        (0x18D1, 0x4EE0) | (0x18D1, 0xD00D) | (0x18D1, 0x0D02) | (0x0525, 0xA4A5)
    )
}

fn device_identity(info: &DeviceInfo) -> String {
    format!(
        "{:04x}:{:04x}:{}:{}",
        info.vendor_id(),
        info.product_id(),
        info.serial_number().unwrap_or(""),
        info.product_string().unwrap_or("")
    )
}

pub fn list_devices() -> Result<Vec<FastbootDevice>, String> {
    let devices = nusb::list_devices()
        .wait()
        .map_err(|e| format!("USB enumeration failed: {e}"))?;
    let mut out = Vec::new();
    for info in devices {
        if is_fastboot_device(&info) {
            out.push(FastbootDevice {
                id: device_identity(&info),
                vendor_id: info.vendor_id(),
                product_id: info.product_id(),
                product: info.product_string().unwrap_or("").to_string(),
                serial: info.serial_number().unwrap_or("").to_string(),
            });
        }
    }
    Ok(out)
}

struct FastbootUsb {
    _device: Device,
    _interface: Interface,
    writer: EndpointWrite<Bulk>,
    reader: EndpointRead<Bulk>,
    buf: Vec<u8>,
}

enum FastbootResponse {
    Okay(String),
    Data(usize),
    Fail(String),
}

impl FastbootUsb {
    fn send_raw(&mut self, bytes: &[u8]) -> Result<(), String> {
        self.writer
            .write_all(bytes)
            .map_err(|e| format!("USB write failed: {e}"))?;
        self.writer
            .flush()
            .map_err(|e| format!("USB write flush failed: {e}"))
    }

    fn send_command(&mut self, cmd: &str) -> Result<(), String> {
        if !cmd.is_ascii() {
            return Err("Fastboot command must be ASCII".into());
        }
        if cmd.len() > 64 {
            return Err(format!(
                "Fastboot command is too long ({} bytes, max 64): {cmd}",
                cmd.len()
            ));
        }
        self.send_raw(cmd.as_bytes())
    }

    fn read_packet(&mut self, cancel: &AtomicBool) -> Result<String, String> {
        let buf_len = self.buf.len();
        loop {
            match self.reader.read(&mut self.buf[..buf_len]) {
                Ok(0) => return Err("USB device closed the connection".into()),
                Ok(n) => {
                    return Ok(String::from_utf8_lossy(&self.buf[..n])
                        .trim_end_matches('\0')
                        .to_string())
                }
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {
                    if cancel.load(Ordering::SeqCst) {
                        return Err(ops::CANCELLED_MSG.to_string());
                    }
                    continue;
                }
                Err(e) => return Err(format!("USB read failed: {e}")),
            }
        }
    }

    fn read_response(
        &mut self,
        cancel: &AtomicBool,
        on_info: &mut dyn FnMut(&str),
    ) -> Result<FastbootResponse, String> {
        loop {
            let pkt = self.read_packet(cancel)?;
            if pkt.is_empty() {
                continue;
            }
            if let Some(rest) = pkt.strip_prefix("INFO") {
                on_info(rest.trim());
                continue;
            }
            if let Some(rest) = pkt.strip_prefix("OKAY") {
                return Ok(FastbootResponse::Okay(rest.to_string()));
            }
            if let Some(rest) = pkt.strip_prefix("DATA") {
                let size = usize::from_str_radix(rest.trim(), 16)
                    .map_err(|_| format!("Invalid DATA response from device: {pkt}"))?;
                return Ok(FastbootResponse::Data(size));
            }
            if let Some(rest) = pkt.strip_prefix("FAIL") {
                return Ok(FastbootResponse::Fail(rest.trim().to_string()));
            }
            return Err(format!(
                "Unexpected fastboot response: {}",
                pkt.chars().take(80).collect::<String>()
            ));
        }
    }

    fn write_bulk(&mut self, data: &[u8], cancel: &AtomicBool) -> Result<(), String> {
        check_cancel(cancel)?;
        self.writer
            .write_all(data)
            .map_err(|e| format!("USB write failed: {e}"))?;
        self.writer
            .flush()
            .map_err(|e| format!("USB write flush failed: {e}"))?;
        Ok(())
    }
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::SeqCst) {
        Err(ops::CANCELLED_MSG.to_string())
    } else {
        Ok(())
    }
}

fn open_fastboot_usb(device_id: &str) -> Result<FastbootUsb, String> {
    let infos: Vec<DeviceInfo> = nusb::list_devices()
        .wait()
        .map_err(|e| format!("USB enumeration failed: {e}"))?
        .collect();
    let info = infos
        .into_iter()
        .find(|d| device_identity(d) == device_id)
        .ok_or_else(|| {
            "Fastboot device not found. Reconnect the board, check it is in fastboot mode, and refresh."
                .to_string()
        })?;

    let device = info.open().wait().map_err(|e| {
        format!(
            "Could not open fastboot device {:04x}:{:04x} ({e}). On Windows, install a WinUSB driver for the fastboot interface (for example with Zadig) or reset the board in U-Boot.",
            info.vendor_id(),
            info.product_id()
        )
    })?;

    let config = device
        .active_configuration()
        .map_err(|e| format!("Could not read USB configuration: {e}"))?;

    let mut chosen_iface = None;
    'search: for group in config.interfaces() {
        for alt in group.alt_settings() {
            if alt.class() == 0xFF && alt.subclass() == 0x42 && alt.protocol() == 0x03 {
                chosen_iface = Some(alt);
                break 'search;
            }
        }
    }
    if chosen_iface.is_none() {
        'fallback: for group in config.interfaces() {
            for alt in group.alt_settings() {
                if alt
                    .endpoints()
                    .any(|e| e.transfer_type() == TransferType::Bulk)
                {
                    chosen_iface = Some(alt);
                    break 'fallback;
                }
            }
        }
    }
    let iface_desc = chosen_iface
        .ok_or_else(|| "No fastboot USB interface (class FF/42/03) found on the device".to_string())?;

    let interface_number = iface_desc.interface_number();
    let mut in_addr: Option<u8> = None;
    let mut out_addr: Option<u8> = None;
    let mut max_packet: usize = 64;
    for ep in iface_desc.endpoints() {
        if ep.transfer_type() == TransferType::Bulk {
            match ep.direction() {
                Direction::In => {
                    in_addr = Some(ep.address());
                    max_packet = ep.max_packet_size();
                }
                Direction::Out => out_addr = Some(ep.address()),
            }
        }
    }
    let in_addr = in_addr.ok_or_else(|| "Fastboot interface has no bulk IN endpoint".to_string())?;
    let out_addr =
        out_addr.ok_or_else(|| "Fastboot interface has no bulk OUT endpoint".to_string())?;

    let interface = device.claim_interface(interface_number).wait().map_err(|e| {
        format!(
            "Could not claim fastboot USB interface {interface_number}: {e}. Close other tools (fastboot, UUU) using the device and retry."
        )
    })?;

    let writer = interface
        .endpoint::<Bulk, Out>(out_addr)
        .map_err(|e| format!("Cannot open fastboot OUT endpoint: {e}"))?
        .writer(64 * 1024)
        .with_num_transfers(4)
        .with_write_timeout(Duration::from_secs(60));
    let reader = interface
        .endpoint::<Bulk, In>(in_addr)
        .map_err(|e| format!("Cannot open fastboot IN endpoint: {e}"))?
        .reader(max_packet.max(64))
        .with_num_transfers(1)
        .with_read_timeout(Duration::from_millis(500));

    Ok(FastbootUsb {
        _device: device,
        _interface: interface,
        writer,
        reader,
        buf: vec![0u8; max_packet.max(64)],
    })
}

/// Send `getvar:<name>` and return (value, info lines received before OKAY).
fn getvar_full(
    usb: &mut FastbootUsb,
    name: &str,
    cancel: &AtomicBool,
) -> Result<(String, Vec<String>), String> {
    usb.send_command(&format!("getvar:{name}"))?;
    let mut infos = Vec::new();
    loop {
        let response = usb.read_response(cancel, &mut |line| {
            if !line.is_empty() {
                infos.push(line.to_string());
            }
        })?;
        match response {
            FastbootResponse::Okay(v) => return Ok((v.trim().to_string(), infos)),
            FastbootResponse::Fail(e) => {
                return Err(if e.is_empty() {
                    format!("getvar:{name} is not supported by the device")
                } else {
                    e
                })
            }
            FastbootResponse::Data(_) => {
                return Err(format!("Unexpected DATA response to getvar:{name}"))
            }
        }
    }
}

fn getvar(usb: &mut FastbootUsb, name: &str, cancel: &AtomicBool) -> Result<String, String> {
    let (value, infos) = getvar_full(usb, name, cancel)?;
    if value.is_empty() && !infos.is_empty() {
        Ok(infos.join("\n"))
    } else {
        Ok(value)
    }
}

fn parse_u64_auto(text: &str) -> Option<u64> {
    let t = text.trim();
    if let Some(hex) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        u64::from_str_radix(hex, 16).ok()
    } else {
        t.parse::<u64>().ok()
    }
}

fn parse_partition_lines(lines: &[String]) -> Vec<FastbootPartitionInfo> {
    let mut order: Vec<String> = Vec::new();
    let mut sizes: std::collections::HashMap<String, Option<u64>> = std::collections::HashMap::new();
    let mut types: std::collections::HashMap<String, String> = std::collections::HashMap::new();

    for raw in lines {
        let line = raw.trim().trim_start_matches("(bootloader)").trim();
        if let Some(rest) = line.strip_prefix("partition-size:") {
            if let Some((name, size)) = rest.split_once(':') {
                let name = name.trim();
                if !sizes.contains_key(name) {
                    order.push(name.to_string());
                    sizes.insert(name.to_string(), None);
                }
                sizes.insert(name.to_string(), parse_u64_auto(size));
            }
        } else if let Some(rest) = line.strip_prefix("partition-type:") {
            if let Some((name, ptype)) = rest.split_once(':') {
                let name = name.trim();
                if !sizes.contains_key(name) {
                    order.push(name.to_string());
                    sizes.insert(name.to_string(), None);
                }
                types.insert(name.to_string(), ptype.trim().to_string());
            }
        }
    }

    order
        .into_iter()
        .map(|name| {
            let size_bytes = sizes.get(&name).cloned().flatten();
            let partition_type = types.get(&name).cloned().unwrap_or_default();
            FastbootPartitionInfo {
                name,
                size_bytes,
                partition_type,
            }
        })
        .collect()
}

pub fn probe_device(device_id: &str) -> Result<FastbootDetails, String> {
    let cancel = AtomicBool::new(false);
    let mut usb = open_fastboot_usb(device_id)?;

    let protocol_version = getvar(&mut usb, "version", &cancel)?;
    let product = getvar(&mut usb, "product", &cancel).unwrap_or_default();
    let serial = getvar(&mut usb, "serialno", &cancel).unwrap_or_default();
    let bootloader_version = getvar(&mut usb, "version-bootloader", &cancel).unwrap_or_default();

    let mut all_lines: Vec<String> = Vec::new();
    if let Ok((value, infos)) = getvar_full(&mut usb, "all", &cancel) {
        all_lines.extend(infos);
        if !value.is_empty() {
            all_lines.extend(value.lines().map(|l| l.to_string()));
        }
    }
    let partitions = parse_partition_lines(&all_lines);

    Ok(FastbootDetails {
        product,
        serial,
        bootloader_version,
        protocol_version,
        partitions,
    })
}

fn emit_progress<F: FnMut(Progress)>(
    callback: &mut F,
    done: u64,
    total: u64,
    percent: Option<f64>,
    phase: &str,
    message: &str,
    started: Instant,
    last_emit: &mut Instant,
    force: bool,
) {
    if !force && last_emit.elapsed() < Duration::from_millis(100) {
        return;
    }
    let elapsed = started.elapsed().as_secs_f64();
    let bytes_per_sec = if elapsed > 0.0 && done > 0 {
        (done as f64 / elapsed) as u64
    } else {
        0
    };
    let percent = percent.unwrap_or_else(|| {
        if total > 0 {
            ((done as f64 / total as f64) * 100.0).clamp(0.0, 100.0)
        } else {
            0.0
        }
    });
    callback(Progress {
        operation: "flash".into(),
        done,
        total,
        percent,
        phase: phase.into(),
        message: message.into(),
        bytes_per_sec,
    });
    *last_emit = Instant::now();
}

fn validate_partition(partition: &str) -> Result<String, String> {
    let p = partition.trim();
    if p.is_empty() {
        return Err("Target partition is empty".into());
    }
    if p.len() > 47 || !p.is_ascii() || p.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Invalid fastboot partition name".into());
    }
    Ok(p.to_string())
}

pub fn flash<F: FnMut(Progress)>(
    req: &FastbootFlashRequest,
    cancel: &AtomicBool,
    mut callback: F,
) -> Result<FastbootFlashResult, String> {
    let started = Instant::now();
    let partition = validate_partition(&req.partition)?;

    let info = image::probe_image_stream(&req.image_path)?;
    if info.image_size_bytes == 0 {
        return Err("Image is empty (or its gzip size trailer wrapped)".into());
    }
    if info.image_size_bytes > 0xFFFF_FFFF {
        return Err(
            "Image is larger than the fastboot download limit (4 GiB minus 1 byte)".into(),
        );
    }

    let mut last_emit = started;
    emit_progress(
        &mut callback,
        0,
        info.image_size_bytes,
        Some(0.0),
        "preparing",
        &format!("Opening fastboot device for partition '{partition}'"),
        started,
        &mut last_emit,
        true,
    );

    let mut usb = open_fastboot_usb(&req.device_id)?;

    let download_cmd = format!("download:{:08x}", info.image_size_bytes);
    usb.send_command(&download_cmd)?;
    let response = usb.read_response(cancel, &mut |msg| {
        if !msg.is_empty() {
            emit_progress(
                &mut callback,
                0,
                info.image_size_bytes,
                None,
                "preparing",
                msg,
                started,
                &mut last_emit,
                true,
            );
        }
    })?;
    match response {
        FastbootResponse::Data(size) if size as u64 == info.image_size_bytes => {}
        FastbootResponse::Data(size) => {
            return Err(format!(
                "Fastboot device expects {size} bytes, but the image is {} bytes",
                info.image_size_bytes
            ))
        }
        FastbootResponse::Fail(e) => {
            return Err(format!(
                "Fastboot rejected the download: {}",
                if e.is_empty() { "unknown error" } else { &e }
            ))
        }
        FastbootResponse::Okay(_) => {
            return Err("Unexpected OKAY response to fastboot download".into())
        }
    }

    let mut reader = image::open_image_stream(Path::new(&req.image_path), info.compressed)?;
    let mut buf = vec![0u8; 1024 * 1024];
    let mut sent: u64 = 0;

    loop {
        check_cancel(cancel)?;
        let mut filled = 0usize;
        while filled < buf.len() {
            check_cancel(cancel)?;
            match reader.read(&mut buf[filled..]) {
                Ok(0) => break,
                Ok(n) => filled += n,
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(format!("Error reading image: {e}")),
            }
        }
        if filled == 0 {
            break;
        }
        if sent + filled as u64 > info.image_size_bytes {
            return Err(format!(
                "Image data exceeds expected size ({} bytes)",
                info.image_size_bytes
            ));
        }
        usb.write_bulk(&buf[..filled], cancel)?;
        sent += filled as u64;
        emit_progress(
            &mut callback,
            sent,
            info.image_size_bytes,
            None,
            "writing",
            &format!("Downloading image to RAM ({sent} of {} bytes)", info.image_size_bytes),
            started,
            &mut last_emit,
            false,
        );
    }

    if sent != info.image_size_bytes {
        return Err(format!(
            "Image ended early after {sent} of {} bytes",
            info.image_size_bytes
        ));
    }

    // Final response of the download command (may include INFO messages).
    let response = usb.read_response(cancel, &mut |msg| {
        if !msg.is_empty() {
            emit_progress(
                &mut callback,
                sent,
                info.image_size_bytes,
                None,
                "writing",
                msg,
                started,
                &mut last_emit,
                true,
            );
        }
    })?;
    match response {
        FastbootResponse::Okay(_) => {}
        FastbootResponse::Fail(e) => {
            return Err(format!(
                "Fastboot download failed: {}",
                if e.is_empty() { "unknown error" } else { &e }
            ))
        }
        _ => return Err("Unexpected fastboot response after download".into()),
    }

    emit_progress(
        &mut callback,
        sent,
        info.image_size_bytes,
        Some(100.0),
        "finishing",
        &format!("Device is writing partition '{partition}' ..."),
        started,
        &mut last_emit,
        true,
    );

    usb.send_command(&format!("flash:{partition}"))?;
    let response = usb.read_response(cancel, &mut |msg| {
        if !msg.is_empty() {
            emit_progress(
                &mut callback,
                sent,
                info.image_size_bytes,
                Some(100.0),
                "finishing",
                msg,
                started,
                &mut last_emit,
                true,
            );
        }
    })?;
    match response {
        FastbootResponse::Okay(_) => {}
        FastbootResponse::Fail(e) => {
            return Err(format!(
                "Fastboot flash '{partition}' failed: {}",
                if e.is_empty() { "unknown error" } else { &e }
            ))
        }
        _ => return Err("Unexpected fastboot response to flash".into()),
    }

    let mut rebooted = false;
    if req.reboot_after {
        // The device resets right after acknowledging `reboot`; ignore read errors.
        if usb.send_command("reboot").is_ok() {
            rebooted = true;
        }
    }

    emit_progress(
        &mut callback,
        sent,
        info.image_size_bytes,
        Some(100.0),
        "finishing",
        "Fastboot flash complete",
        started,
        &mut last_emit,
        true,
    );

    Ok(FastbootFlashResult {
        partition,
        bytes_written: sent,
        elapsed_ms: started.elapsed().as_millis() as u64,
        warnings: Vec::new(),
        rebooted,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_getvar_all_partition_lines() {
        let lines = vec![
            "partition-size:bootloader:0x00100000".to_string(),
            "partition-type:bootloader:raw".to_string(),
            "partition-size:boot:0x02000000".to_string(),
            "partition-type:boot:fat".to_string(),
            "partition-size:rootfs: 0x30000000".to_string(),
            "partition-type:rootfs:ext4".to_string(),
            "unrelated:value".to_string(),
        ];
        let parts = parse_partition_lines(&lines);
        assert_eq!(parts.len(), 3);
        assert_eq!(parts[0].name, "bootloader");
        assert_eq!(parts[0].size_bytes, Some(0x00100000));
        assert_eq!(parts[0].partition_type, "raw");
        assert_eq!(parts[1].name, "boot");
        assert_eq!(parts[1].size_bytes, Some(0x02000000));
        assert_eq!(parts[1].partition_type, "fat");
        assert_eq!(parts[2].name, "rootfs");
        assert_eq!(parts[2].size_bytes, Some(0x30000000));
        assert_eq!(parts[2].partition_type, "ext4");
    }

    #[test]
    fn validates_partition_name() {
        assert_eq!(validate_partition(" boot ").unwrap(), "boot");
        assert_eq!(validate_partition("0.1").unwrap(), "0.1");
        assert!(validate_partition("").is_err());
        assert!(validate_partition("bad name").is_err());
        assert!(validate_partition("bad\nname").is_err());
    }

    #[test]
    fn parses_sizes() {
        assert_eq!(parse_u64_auto("0x20"), Some(32));
        assert_eq!(parse_u64_auto("32"), Some(32));
        assert_eq!(parse_u64_auto(""), None);
    }

    #[test]
    fn enumerates_usb_without_error() {
        // Exercises the nusb Windows backend; may legitimately find no fastboot devices.
        let devices = list_devices().expect("USB enumeration should not fail");
        for d in &devices {
            assert!(!d.id.is_empty());
        }
    }
}
