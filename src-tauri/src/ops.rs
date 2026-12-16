//! Flash and dump operations with progress reporting and cooperative cancellation.

use std::fs::File;
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use flate2::write::GzEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::bmap::Bmap;
use crate::disks;
use crate::image;
use crate::winio::{self, AlignedBuffer, RawDisk};

pub const CANCELLED_MSG: &str = "Operation cancelled by user";

const CHUNK_CAP: u64 = 4 * 1024 * 1024;
const EMIT_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashRequest {
    pub disk_index: u32,
    pub image_path: String,
    pub bmap_path: Option<String>,
    pub verify_checksums: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashResult {
    pub bytes_written: u64,
    pub bytes_verified: u64,
    pub ranges_verified: u64,
    pub checksum_ok: bool,
    pub elapsed_ms: u64,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DumpRequest {
    pub disk_index: u32,
    pub output_path: String,
    pub compress_gzip: bool,
    pub trim_to_partitions: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DumpResult {
    pub bytes_written: u64,
    pub uncompressed_bytes: u64,
    pub elapsed_ms: u64,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub operation: String,
    pub done: u64,
    pub total: u64,
    pub percent: f64,
    pub phase: String,
    pub message: String,
    pub bytes_per_sec: u64,
}

/// Abstraction over a writable raw target (physical disk or test double).
pub(crate) trait BlockTarget {
    fn sector_size(&self) -> u32;
    fn write_at(&mut self, offset: u64, data: &[u8]) -> Result<(), String>;
    fn flush(&mut self) -> Result<(), String>;
}

struct RawDiskTarget(RawDisk);

impl BlockTarget for RawDiskTarget {
    fn sector_size(&self) -> u32 {
        self.0.geometry.bytes_per_sector
    }

    fn write_at(&mut self, offset: u64, data: &[u8]) -> Result<(), String> {
        self.0.write_all_at(offset, data)
    }

    fn flush(&mut self) -> Result<(), String> {
        self.0.flush()
    }
}

struct Reporter<F: FnMut(Progress)> {
    callback: F,
    operation: &'static str,
    total: u64,
    started: Instant,
    last_emit: Instant,
}

impl<F: FnMut(Progress)> Reporter<F> {
    fn new(operation: &'static str, total: u64, callback: F) -> Self {
        let now = Instant::now();
        Self {
            callback,
            operation,
            total,
            started: now,
            last_emit: now,
        }
    }

    fn emit(&mut self, done: u64, percent: f64, phase: &str, message: &str) {
        let elapsed = self.started.elapsed().as_secs_f64();
        let bytes_per_sec = if elapsed > 0.0 {
            (done as f64 / elapsed) as u64
        } else {
            0
        };
        (self.callback)(Progress {
            operation: self.operation.to_string(),
            done,
            total: self.total,
            percent,
            phase: phase.to_string(),
            message: message.to_string(),
            bytes_per_sec,
        });
        self.last_emit = Instant::now();
    }

    fn progress(&mut self, done: u64, phase: &str, message: &str, force: bool) {
        if !force && self.last_emit.elapsed() < EMIT_INTERVAL {
            return;
        }
        let percent = if self.total > 0 {
            ((done as f64 / self.total as f64) * 100.0).clamp(0.0, 100.0)
        } else {
            0.0
        };
        self.emit(done, percent, phase, message);
    }

    fn finish(&mut self, done: u64, phase: &str, message: &str) {
        self.emit(done, 100.0, phase, message);
    }

    fn emit_custom(
        &mut self,
        done: u64,
        total: u64,
        percent: f64,
        phase: &str,
        message: &str,
    ) {
        let elapsed = self.started.elapsed().as_secs_f64();
        let bytes_per_sec = if elapsed > 0.0 {
            (done as f64 / elapsed) as u64
        } else {
            0
        };
        (self.callback)(Progress {
            operation: self.operation.to_string(),
            done,
            total,
            percent: percent.clamp(0.0, 100.0),
            phase: phase.to_string(),
            message: message.to_string(),
            bytes_per_sec,
        });
        self.last_emit = Instant::now();
    }
}

pub(crate) fn emit_dump_complete<F: FnMut(Progress)>(
    callback: &mut F,
    done: u64,
    started: Instant,
) {
    let elapsed = started.elapsed().as_secs_f64();
    let bytes_per_sec = if elapsed > 0.0 {
        (done as f64 / elapsed) as u64
    } else {
        0
    };
    callback(Progress {
        operation: "dump".into(),
        done,
        total: done,
        percent: 100.0,
        phase: "finishing".into(),
        message: "Dump complete".into(),
        bytes_per_sec,
    });
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::SeqCst) {
        Err(CANCELLED_MSG.to_string())
    } else {
        Ok(())
    }
}

fn unit_chunk_len(unit: u64, cap: u64) -> usize {
    let unit = unit.max(1);
    let len = if unit >= cap {
        unit
    } else {
        (cap / unit) * unit
    };
    len as usize
}

fn skip_stream<R: Read>(
    reader: &mut R,
    mut bytes: u64,
    scratch: &mut AlignedBuffer,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let cap = scratch.len() as u64;
    while bytes > 0 {
        check_cancel(cancel)?;
        let n = bytes.min(cap) as usize;
        let slice = &mut scratch.as_mut_slice()[..n];
        read_exact_stream(reader, slice, cancel)?;
        bytes -= n as u64;
    }
    Ok(())
}

fn read_exact_stream<R: Read>(
    reader: &mut R,
    mut buf: &mut [u8],
    cancel: &AtomicBool,
) -> Result<(), String> {
    while !buf.is_empty() {
        check_cancel(cancel)?;
        match reader.read(buf) {
            Ok(0) => {
                return Err(format!(
                    "Unexpected end of image stream ({} bytes missing)",
                    buf.len()
                ))
            }
            Ok(n) => {
                let tmp = buf;
                buf = &mut tmp[n..];
            }
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(format!("Error reading image stream: {e}")),
        }
    }
    Ok(())
}

#[derive(Debug)]
pub(crate) struct FlashStats {
    pub(crate) bytes_written: u64,
    pub(crate) bytes_verified: u64,
    pub(crate) ranges_verified: u64,
}

/// Flash the uncompressed image stream to `target`, optionally using a bmap.
pub(crate) fn flash_stream<R: Read, T: BlockTarget, F: FnMut(Progress)>(
    reader: &mut R,
    bmap: Option<&Bmap>,
    image_size: u64,
    target: &mut T,
    verify_checksums: bool,
    cancel: &AtomicBool,
    callback: F,
) -> Result<FlashStats, String> {
    let sector = target.sector_size() as u64;
    if sector == 0 {
        return Err("Target reported an invalid sector size".into());
    }

    if let Some(bmap) = bmap {
        if bmap.block_size % sector != 0 {
            return Err(format!(
                "bmap block size ({}) is not a multiple of the target sector size ({sector})",
                bmap.block_size
            ));
        }
        let mapped_bytes = bmap.mapped_bytes();
        if mapped_bytes == 0 {
            return Err("bmap contains no mapped blocks".into());
        }
        let mut reporter = Reporter::new("flash", mapped_bytes, callback);
        reporter.progress(0, "preparing", "Preparing mapped block transfer", true);

        let chunk_len = unit_chunk_len(bmap.block_size, CHUNK_CAP);
        let mut buf = AlignedBuffer::new(chunk_len, 4096);

        let mut stream_pos: u64 = 0;
        let mut bytes_written: u64 = 0;
        let mut bytes_verified: u64 = 0;
        let mut ranges_verified: u64 = 0;

        for range in &bmap.ranges {
            check_cancel(cancel)?;
            let range_start = range.start_block * bmap.block_size;
            let range_end = (range.end_block + 1) * bmap.block_size;

            if range_start > stream_pos {
                skip_stream(reader, range_start - stream_pos, &mut buf, cancel)?;
                stream_pos = range_start;
            }
            if !range.mapped {
                // Skip blocks that are listed as explicitly unmapped.
                skip_stream(reader, range_end - range_start, &mut buf, cancel)?;
                stream_pos = range_end;
                continue;
            }

            let mut remaining = range_end - range_start;
            let mut disk_offset = range_start;
            let mut hasher = if verify_checksums && range.checksum.is_some() {
                Some(Sha256::new())
            } else {
                None
            };

            while remaining > 0 {
                check_cancel(cancel)?;
                let n = remaining.min(chunk_len as u64) as usize;
                let slice = &mut buf.as_mut_slice()[..n];
                read_exact_stream(reader, slice, cancel)?;
                if let Some(h) = hasher.as_mut() {
                    h.update(&*slice);
                }
                target.write_at(disk_offset, slice)?;
                disk_offset += n as u64;
                remaining -= n as u64;
                stream_pos += n as u64;
                bytes_written += n as u64;
                reporter.progress(
                    bytes_written,
                    "writing",
                    &format!(
                        "Writing mapped data: blocks {}-{}",
                        range.start_block, range.end_block
                    ),
                    false,
                );
            }

            if let (Some(expected), Some(hasher)) = (&range.checksum, hasher) {
                let actual = hex::encode(hasher.finalize());
                if actual != expected.to_lowercase() {
                    return Err(format!(
                        "Checksum mismatch in bmap range blocks {}-{}: expected {expected}, got {actual}",
                        range.start_block, range.end_block
                    ));
                }
                bytes_verified += range_end - range_start;
                ranges_verified += 1;
                reporter.progress(
                    bytes_written,
                    "verifying",
                    &format!(
                        "Verified range blocks {}-{}",
                        range.start_block, range.end_block
                    ),
                    true,
                );
            }
        }

        check_cancel(cancel)?;
        reporter.progress(bytes_written, "finishing", "Flushing data to disk", true);
        target.flush()?;
        reporter.finish(bytes_written, "finishing", "Flash complete");
        Ok(FlashStats {
            bytes_written,
            bytes_verified,
            ranges_verified,
        })
    } else {
        // Raw sequential flash without a bmap.
        let chunk_len = unit_chunk_len(sector, CHUNK_CAP);
        let mut buf = AlignedBuffer::new(chunk_len, 4096);
        let mut reporter = Reporter::new("flash", image_size, callback);
        reporter.progress(0, "preparing", "Preparing raw image transfer", true);

        let sector_usize = sector as usize;
        let mut offset: u64 = 0;
        let mut done: u64 = 0;

        loop {
            check_cancel(cancel)?;
            let mut filled = 0usize;
            while filled < chunk_len {
                check_cancel(cancel)?;
                match reader.read(&mut buf.as_mut_slice()[filled..chunk_len]) {
                    Ok(0) => break,
                    Ok(n) => filled += n,
                    Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                    Err(e) => return Err(format!("Error reading image stream: {e}")),
                }
            }
            if filled == 0 {
                break;
            }
            let padded = ((filled + sector_usize - 1) / sector_usize) * sector_usize;
            if padded > filled {
                for b in &mut buf.as_mut_slice()[filled..padded] {
                    *b = 0;
                }
            }
            target.write_at(offset, &buf.as_slice()[..padded])?;
            offset += padded as u64;
            done += filled as u64;
            reporter.progress(done, "writing", "Writing image data", false);
        }

        check_cancel(cancel)?;
        reporter.progress(done, "finishing", "Flushing data to disk", true);
        target.flush()?;
        reporter.finish(done, "finishing", "Flash complete");
        Ok(FlashStats {
            bytes_written: done,
            bytes_verified: 0,
            ranges_verified: 0,
        })
    }
}

pub fn flash<F: FnMut(Progress)>(
    req: &FlashRequest,
    cancel: &AtomicBool,
    callback: F,
) -> Result<FlashResult, String> {
    let started = Instant::now();

    let (info, bmap) = image::probe_image_with_bmap(&req.image_path, req.bmap_path.as_deref())?;
    if info.bmap_checksum_valid == Some(false) {
        return Err(
            "The .bmap file checksum is invalid (the bmap file may be corrupted or edited)".into(),
        );
    }
    if info.image_size_bytes == 0 {
        return Err("Image is empty".into());
    }

    let disk = winio::get_physical_disk(req.disk_index)?;
    if !disk.is_candidate {
        return Err(format!(
            "Refusing to write to disk {} ({} / {}): only USB, SD or MMC targets are allowed",
            disk.index, disk.model, disk.bus_type
        ));
    }
    if info.image_size_bytes > disk.size_bytes {
        return Err(format!(
            "Image size ({} bytes) is larger than the target disk ({} bytes)",
            info.image_size_bytes, disk.size_bytes
        ));
    }

    let raw = RawDisk::open(req.disk_index, true)?;
    let mut warnings = raw.warnings.clone();
    if raw.geometry.bytes_per_sector != disk.sector_size {
        warnings.push(format!(
            "Sector size changed while opening the disk ({} -> {})",
            disk.sector_size, raw.geometry.bytes_per_sector
        ));
    }

    let mut target = RawDiskTarget(raw);
    let image_path = Path::new(&req.image_path);
    let mut reader = image::open_image_stream(image_path, info.compressed)?;

    let result = flash_stream(
        &mut reader,
        bmap.as_ref(),
        info.image_size_bytes,
        &mut target,
        req.verify_checksums,
        cancel,
        callback,
    )?;

    let checksum_ok = result.ranges_verified > 0;
    Ok(FlashResult {
        bytes_written: result.bytes_written,
        bytes_verified: result.bytes_verified,
        ranges_verified: result.ranges_verified,
        checksum_ok,
        elapsed_ms: started.elapsed().as_millis() as u64,
        warnings,
    })
}

pub(crate) fn dump_stream<R: Read, W: Write, F: FnMut(Progress)>(
    reader: &mut R,
    writer: &mut W,
    length: u64,
    compress: bool,
    cancel: &AtomicBool,
    callback: &mut F,
) -> Result<u64, String> {
    let mut reporter = Reporter::new("dump", length, callback);
    let message = if compress {
        "Reading disk and compressing image"
    } else {
        "Reading disk and writing image"
    };
    reporter.progress(0, "reading", "Preparing disk dump", true);

    let chunk = 4 * 1024 * 1024usize;
    let mut buf = vec![0u8; chunk];
    let mut done: u64 = 0;
    loop {
        check_cancel(cancel)?;
        let n = match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(format!("Failed to read disk during dump: {e}")),
        };
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("Failed to write output image: {e}"))?;
        done += n as u64;
        reporter.progress(done, "reading", message, false);
    }
    writer
        .flush()
        .map_err(|e| format!("Failed to flush output image: {e}"))?;
    check_cancel(cancel)?;
    // 100% is emitted by the caller only after the file is finalized (gzip
    // trailer written) and flushed to disk with sync_all/flush_file_buffers.
    reporter.emit_custom(
        done,
        length,
        99.0,
        "finishing",
        "Flushing output file to disk",
    );
    Ok(done)
}

/// Sequential reader over a raw physical disk.
struct DiskReader {
    disk: RawDisk,
    offset: u64,
    remaining: u64,
    buf: AlignedBuffer,
    buf_len: usize,
    pos: usize,
    filled: usize,
}

impl DiskReader {
    fn new(disk: RawDisk, length: u64) -> Self {
        let sector = disk.geometry.bytes_per_sector as usize;
        let chunk = unit_chunk_len(sector as u64, CHUNK_CAP);
        let buf = AlignedBuffer::new(chunk, 4096);
        Self {
            disk,
            offset: 0,
            remaining: length,
            buf,
            buf_len: chunk,
            pos: 0,
            filled: 0,
        }
    }
}

impl Read for DiskReader {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if self.pos == self.filled {
            if self.remaining == 0 || out.is_empty() {
                return Ok(0);
            }
            let sector = self.disk.geometry.bytes_per_sector as u64;
            let want = self.remaining.min(self.buf_len as u64);
            // Unbuffered reads must be sector multiples.
            let want = (want / sector) * sector;
            if want == 0 {
                return Err(io::Error::new(
                    io::ErrorKind::Other,
                    format!(
                        "Remaining dump length ({}) is not aligned to the sector size ({sector})",
                        self.remaining
                    ),
                ));
            }
            self.disk
                .read_exact_at(self.offset, &mut self.buf.as_mut_slice()[..want as usize])
                .map_err(|e| io::Error::new(io::ErrorKind::Other, e))?;
            self.offset += want;
            self.remaining -= want;
            self.filled = want as usize;
            self.pos = 0;
        }
        let n = (self.filled - self.pos).min(out.len());
        out[..n].copy_from_slice(&self.buf.as_slice()[self.pos..self.pos + n]);
        self.pos += n;
        Ok(n)
    }
}

pub fn dump<F: FnMut(Progress)>(
    req: &DumpRequest,
    cancel: &AtomicBool,
    mut callback: F,
) -> Result<DumpResult, String> {
    let started = Instant::now();

    let disk = winio::get_physical_disk(req.disk_index)?;
    let mut warnings: Vec<String> = Vec::new();
    let length = match disks::inspect_disk(req.disk_index) {
        Ok(inspect) if req.trim_to_partitions && inspect.has_partition_table => {
            inspect.trimmed_size_bytes.min(disk.size_bytes)
        }
        Ok(_) => disk.size_bytes,
        Err(e) => {
            warnings.push(format!(
                "Could not inspect the partition table ({e}); dumping the full disk"
            ));
            disk.size_bytes
        }
    };
    if length == 0 {
        return Err("Nothing to dump: the disk has zero size".into());
    }
    let sector = disk.sector_size as u64;
    if length % sector != 0 {
        return Err(format!(
            "Dump length ({length}) is not aligned to the disk sector size ({sector})"
        ));
    }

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

    let raw = RawDisk::open(req.disk_index, false)?;
    warnings.extend(raw.warnings.clone());
    let mut reader = DiskReader::new(raw, length);

    let result = (|cb: &mut F| -> Result<(u64, u64), String> {
        let file = File::create(output_path)
            .map_err(|e| format!("Cannot create '{}': {e}", output_path.display()))?;
        if req.compress_gzip {
            let mut encoder = GzEncoder::new(file, Compression::new(6));
            let uncompressed =
                dump_stream(&mut reader, &mut encoder, length, true, cancel, cb)?;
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
            let uncompressed = dump_stream(&mut reader, &mut out, length, false, cancel, cb)?;
            out.sync_all()
                .map_err(|e| format!("Failed to sync output image: {e}"))?;
            let written = out
                .metadata()
                .map_err(|e| format!("Cannot stat output image: {e}"))?
                .len();
            Ok((written, uncompressed))
        }
    })(&mut callback);

    match result {
        Ok((bytes_written, uncompressed_bytes)) => {
            emit_dump_complete(&mut callback, uncompressed_bytes, started);
            Ok(DumpResult {
                bytes_written,
                uncompressed_bytes,
                elapsed_ms: started.elapsed().as_millis() as u64,
                warnings: std::mem::take(&mut warnings),
            })
        }
        Err(e) => {
            // Do not leave a partial/corrupt image behind.
            let _ = std::fs::remove_file(output_path);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::MultiGzDecoder;
    use std::io::Cursor;

    struct VecTarget {
        data: Vec<u8>,
        sector: u32,
    }

    impl VecTarget {
        fn new(size: usize, sector: u32, fill: u8) -> Self {
            Self {
                data: vec![fill; size],
                sector,
            }
        }
    }

    impl BlockTarget for VecTarget {
        fn sector_size(&self) -> u32 {
            self.sector
        }

        fn write_at(&mut self, offset: u64, data: &[u8]) -> Result<(), String> {
            if offset % self.sector as u64 != 0 || data.len() % self.sector as usize != 0 {
                return Err("unaligned write".into());
            }
            let start = offset as usize;
            if start + data.len() > self.data.len() {
                return Err("write beyond end of target".into());
            }
            self.data[start..start + data.len()].copy_from_slice(data);
            Ok(())
        }

        fn flush(&mut self) -> Result<(), String> {
            Ok(())
        }
    }

    fn build_bmap(payload: &[u8], mapped_ranges: &[(u64, u64)]) -> Bmap {
        let block = 4096u64;
        let blocks = payload.len() as u64 / block;
        let mut ranges_xml = String::new();
        let mut mapped_count = 0u64;
        for &(start, end) in mapped_ranges {
            let start_byte = (start * block) as usize;
            let end_byte = ((end + 1) * block) as usize;
            let chk = hex::encode(Sha256::digest(&payload[start_byte..end_byte]));
            ranges_xml.push_str(&format!(
                "<Range chksum=\"{chk}\"> {start}-{end} </Range>"
            ));
            mapped_count += end - start + 1;
        }
        let xml = format!(
            r#"<bmap version="2.0"><ImageSize> {} </ImageSize><BlockSize> 4096 </BlockSize>
            <BlocksCount> {blocks} </BlocksCount><MappedBlocksCount> {mapped_count} </MappedBlocksCount>
            <ChecksumType> sha256 </ChecksumType><BmapFileChecksum> 0000 </BmapFileChecksum>
            <BlockMap>{ranges_xml}</BlockMap></bmap>"#,
            payload.len()
        );
        Bmap::parse(&xml).unwrap()
    }

    #[test]
    fn bmap_flash_writes_only_mapped_ranges_and_verifies() {
        let block = 4096usize;
        let payload: Vec<u8> = (0..8usize)
            .flat_map(|b| vec![(b as u8) + 1; block])
            .collect();
        let bmap = build_bmap(&payload, &[(0, 0), (3, 5), (7, 7)]);
        let mut target = VecTarget::new(payload.len(), 4096, 0xEE);
        let cancel = AtomicBool::new(false);
        let mut last_percent = 0.0f64;
        let mut progress_count = 0usize;

        let stats = flash_stream(
            &mut Cursor::new(payload.clone()),
            Some(&bmap),
            payload.len() as u64,
            &mut target,
            true,
            &cancel,
            |p| {
                last_percent = p.percent;
                progress_count += 1;
            },
        )
        .unwrap();

        assert_eq!(stats.bytes_written, 5 * block as u64);
        assert_eq!(stats.bytes_verified, 5 * block as u64);
        assert_eq!(stats.ranges_verified, 3);
        assert_eq!(last_percent, 100.0);
        assert!(progress_count >= 2);

        // Mapped blocks match the image.
        for b in [0usize, 3, 4, 5, 7] {
            assert_eq!(
                &target.data[b * block..(b + 1) * block],
                &payload[b * block..(b + 1) * block]
            );
        }
        // Unmapped blocks are untouched.
        for b in [1usize, 2, 6] {
            assert!(target.data[b * block..(b + 1) * block].iter().all(|&x| x == 0xEE));
        }
    }

    #[test]
    fn bmap_flash_works_from_gzip_stream() {
        let block = 4096usize;
        let payload: Vec<u8> = (0..4usize)
            .flat_map(|b| vec![(b as u8) * 11; block])
            .collect();
        let bmap = build_bmap(&payload, &[(1, 2)]);
        let mut enc = GzEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&payload).unwrap();
        let gz = enc.finish().unwrap();
        let mut reader = MultiGzDecoder::new(Cursor::new(gz));
        let mut target = VecTarget::new(payload.len(), 4096, 0);
        let cancel = AtomicBool::new(false);
        let stats = flash_stream(
            &mut reader,
            Some(&bmap),
            payload.len() as u64,
            &mut target,
            true,
            &cancel,
            |_| {},
        )
        .unwrap();
        assert_eq!(stats.ranges_verified, 1);
        assert_eq!(&target.data[block..3 * block], &payload[block..3 * block]);
        assert!(target.data[..block].iter().all(|&x| x == 0));
    }

    #[test]
    fn bmap_flash_detects_checksum_mismatch() {
        let block = 4096usize;
        let payload = vec![0x5Au8; block];
        let bmap = build_bmap(&payload, &[(0, 0)]);
        let mut corrupted = payload.clone();
        corrupted[10] = 0x00;
        let cancel = AtomicBool::new(false);
        let mut target = VecTarget::new(block, 4096, 0);
        let err = flash_stream(
            &mut Cursor::new(corrupted),
            Some(&bmap),
            payload.len() as u64,
            &mut target,
            true,
            &cancel,
            |_| {},
        )
        .unwrap_err();
        assert!(err.contains("Checksum mismatch"), "got: {err}");
    }

    #[test]
    fn raw_flash_pads_last_sector_and_aligns_writes() {
        let payload = vec![0x7Au8; 5000];
        let mut target = VecTarget::new(8192, 4096, 0);
        let cancel = AtomicBool::new(false);
        let mut final_percent = 0.0;
        let stats = flash_stream(
            &mut Cursor::new(payload.clone()),
            None,
            payload.len() as u64,
            &mut target,
            false,
            &cancel,
            |p| final_percent = p.percent,
        )
        .unwrap();
        assert_eq!(stats.bytes_written, 5000);
        assert_eq!(final_percent, 100.0);
        assert_eq!(&target.data[..5000], &payload[..]);
        assert!(target.data[5000..8192].iter().all(|&x| x == 0));
    }

    #[test]
    fn cancel_stops_operation() {
        let payload = vec![1u8; 8192];
        let cancel = AtomicBool::new(true);
        let mut target = VecTarget::new(8192, 4096, 0);
        let err = flash_stream(
            &mut Cursor::new(payload),
            None,
            8192,
            &mut target,
            false,
            &cancel,
            |_| {},
        )
        .unwrap_err();
        assert_eq!(err, CANCELLED_MSG);
    }

    #[test]
    fn dump_stream_gz_roundtrip() {
        let source: Vec<u8> = (0..20000u16).map(|i| (i % 251) as u8).collect();
        let cancel = AtomicBool::new(false);
        let mut gz_out: Vec<u8> = Vec::new();
        {
            let mut events: Vec<(f64, String, String)> = Vec::new();
            let mut encoder = GzEncoder::new(&mut gz_out, Compression::new(6));
            let written = {
                let mut cb = |p: Progress| events.push((p.percent, p.phase, p.message));
                dump_stream(
                    &mut Cursor::new(source.clone()),
                    &mut encoder,
                    20000,
                    true,
                    &cancel,
                    &mut cb,
                )
                .unwrap()
            };
            assert_eq!(written, 20000);
            assert!(events
                .iter()
                .any(|(pct, phase, _)| (*pct - 99.0).abs() < 0.01 && phase == "finishing"));
            assert!(!events.iter().any(|(pct, _, _)| *pct >= 100.0));
            encoder.finish().unwrap();
        }
        let mut decoded = Vec::new();
        MultiGzDecoder::new(Cursor::new(gz_out))
            .read_to_end(&mut decoded)
            .unwrap();
        assert_eq!(decoded, source);
    }

    /// File-backed target used by the optional real-image smoke test.
    struct FileTarget {
        file: File,
        sector: u32,
    }

    impl BlockTarget for FileTarget {
        fn sector_size(&self) -> u32 {
            self.sector
        }

        fn write_at(&mut self, offset: u64, data: &[u8]) -> Result<(), String> {
            use std::io::{Seek, SeekFrom};
            if offset % self.sector as u64 != 0 || data.len() % self.sector as usize != 0 {
                return Err("unaligned write".into());
            }
            self.file
                .seek(SeekFrom::Start(offset))
                .map_err(|e| e.to_string())?;
            self.file.write_all(data).map_err(|e| e.to_string())
        }

        fn flush(&mut self) -> Result<(), String> {
            self.file.sync_all().map_err(|e| e.to_string())
        }
    }

    /// Optional end-to-end smoke test against a real Yocto image:
    /// set YOCTO_TEST_IMAGE to a .wic.gz path with a companion .wic.bmap.
    #[test]
    fn real_yocto_image_flash_smoke() {
        let Ok(image_path) = std::env::var("YOCTO_TEST_IMAGE") else {
            return;
        };
        let (info, bmap) = image::probe_image_with_bmap(&image_path, None).expect("probe image");
        let bmap = bmap.expect("companion .bmap expected");
        assert_eq!(info.bmap_checksum_valid, Some(true));
        let out_path = std::env::temp_dir().join(format!(
            "yocto-dump-flash-smoke-{}.img",
            std::process::id()
        ));
        let file = std::fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .read(true)
            .write(true)
            .open(&out_path)
            .unwrap();
        file.set_len(info.image_size_bytes).unwrap();
        let mut target = FileTarget { file, sector: 4096 };
        let cancel = AtomicBool::new(false);
        let mut reader = image::open_image_stream(Path::new(&image_path), info.compressed).unwrap();
        let stats = flash_stream(
            &mut reader,
            Some(&bmap),
            info.image_size_bytes,
            &mut target,
            true,
            &cancel,
            |_| {},
        )
        .unwrap();
        assert_eq!(stats.bytes_written, bmap.mapped_bytes());
        assert_eq!(stats.ranges_verified as usize, bmap.ranges.len());
        drop(target);

        // Verify MBR signature landed at byte 510 and an unmapped block stayed zero.
        use std::io::{Seek, SeekFrom};
        let mut f = File::open(&out_path).unwrap();
        f.seek(SeekFrom::Start(0)).unwrap();
        let mut mbr = vec![0u8; 512];
        f.read_exact(&mut mbr).unwrap();
        assert_eq!(&mbr[510..512], &[0x55, 0xAA]);
        let block4 = 4 * 4096u64;
        f.seek(SeekFrom::Start(block4)).unwrap();
        let mut gap = vec![0u8; 4096];
        f.read_exact(&mut gap).unwrap();
        assert!(gap.iter().all(|&b| b == 0), "unmapped block 4 should stay zero");
        let _ = std::fs::remove_file(&out_path);
    }
}
