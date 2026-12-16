//! Image discovery: raw `.wic`/`.img`, gzip-compressed `.gz`, and companion `.bmap`.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use flate2::bufread::MultiGzDecoder;
use serde::Serialize;

use crate::bmap::Bmap;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInfo {
    pub path: String,
    pub file_name: String,
    pub compressed: bool,
    pub file_size_bytes: u64,
    pub image_size_bytes: u64,
    pub bmap_path: Option<String>,
    pub bmap_block_size: Option<u64>,
    pub bmap_blocks: Option<u64>,
    pub bmap_mapped_blocks: Option<u64>,
    pub bmap_checksum_valid: Option<bool>,
}

pub fn is_gzip_file(path: &Path) -> Result<bool, String> {
    let mut f = File::open(path).map_err(|e| format!("Cannot open '{}': {e}", path.display()))?;
    let mut magic = [0u8; 2];
    let n = f
        .read(&mut magic)
        .map_err(|e| format!("Cannot read '{}': {e}", path.display()))?;
    Ok(n == 2 && magic == [0x1f, 0x8b])
}

pub fn companion_bmap_path(image_path: &Path) -> PathBuf {
    let s = image_path.to_string_lossy();
    let lower = s.to_lowercase();
    let base = if lower.ends_with(".gz") {
        &s[..s.len() - 3]
    } else if lower.ends_with(".bz2") {
        &s[..s.len() - 4]
    } else if lower.ends_with(".xz") {
        &s[..s.len() - 3]
    } else {
        &s[..]
    };
    PathBuf::from(format!("{base}.bmap"))
}

fn gzip_uncompressed_size(path: &Path) -> Result<u64, String> {
    let mut f = File::open(path).map_err(|e| format!("Cannot open '{}': {e}", path.display()))?;
    let len = f
        .metadata()
        .map_err(|e| format!("Cannot stat '{}': {e}", path.display()))?
        .len();
    if len < 4 {
        return Err("Gzip file is too small to be valid".into());
    }
    f.seek(SeekFrom::End(-4))
        .map_err(|e| format!("Cannot seek in '{}': {e}", path.display()))?;
    let mut isize = [0u8; 4];
    f.read_exact(&mut isize)
        .map_err(|e| format!("Cannot read gzip ISIZE: {e}"))?;
    Ok(u32::from_le_bytes(isize) as u64)
}

/// Inspect an image and its optional companion/override `.bmap`.
/// Returns the public `ImageInfo` plus the parsed bmap for the flash engine.
pub fn probe_image_with_bmap(
    path: &str,
    bmap_override: Option<&str>,
) -> Result<(ImageInfo, Option<Bmap>), String> {
    let image_path = Path::new(path);
    let meta = std::fs::metadata(image_path)
        .map_err(|e| format!("Cannot access image '{}': {e}", path))?;
    if !meta.is_file() {
        return Err(format!("'{path}' is not a file"));
    }
    let file_size_bytes = meta.len();
    let compressed = is_gzip_file(image_path)?;
    let file_name = image_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string());

    let bmap_path: Option<PathBuf> = match bmap_override {
        Some(p) if !p.trim().is_empty() => {
            let pb = PathBuf::from(p);
            if !pb.is_file() {
                return Err(format!("Bmap file '{p}' was not found"));
            }
            Some(pb)
        }
        _ => {
            let candidate = companion_bmap_path(image_path);
            if candidate.is_file() {
                Some(candidate)
            } else {
                None
            }
        }
    };

    let mut bmap_checksum_valid: Option<bool> = None;
    let mut parsed_bmap: Option<Bmap> = None;

    if let Some(ref bp) = bmap_path {
        let raw = std::fs::read(bp)
            .map_err(|e| format!("Cannot read bmap '{}': {e}", bp.display()))?;
        let text = std::str::from_utf8(&raw)
            .map_err(|_| format!("Bmap '{}' is not valid UTF-8/XML", bp.display()))?;
        let bmap = Bmap::parse(text).map_err(|e| format!("{}: {e}", bp.display()))?;
        bmap_checksum_valid = Some(
            Bmap::verify_file_checksum(&raw).map_err(|e| format!("{}: {e}", bp.display()))?,
        );
        parsed_bmap = Some(bmap);
    }

    let image_size_bytes = if let Some(ref bmap) = parsed_bmap {
        bmap.image_size
    } else if compressed {
        gzip_uncompressed_size(image_path)?
    } else {
        file_size_bytes
    };

    let (bmap_path_str, bmap_block_size, bmap_blocks, bmap_mapped_blocks) = match &parsed_bmap {
        Some(b) => (
            bmap_path.as_ref().map(|p| p.to_string_lossy().to_string()),
            Some(b.block_size),
            Some(b.blocks_count),
            Some(b.mapped_blocks_count),
        ),
        None => (None, None, None, None),
    };

    let info = ImageInfo {
        path: path.to_string(),
        file_name,
        compressed,
        file_size_bytes,
        image_size_bytes,
        bmap_path: bmap_path_str,
        bmap_block_size,
        bmap_blocks,
        bmap_mapped_blocks,
        bmap_checksum_valid,
    };
    Ok((info, parsed_bmap))
}

pub fn probe_image(path: &str) -> Result<ImageInfo, String> {
    probe_image_with_bmap(path, None).map(|(info, _)| info)
}

/// Probe only what is needed to stream the uncompressed image (ignores any
/// `.bmap` sidecar). Used by transports that flash the raw stream (SSH,
/// fastboot, UUU) and do not do sparse/bmap writes.
pub fn probe_image_stream(path: &str) -> Result<ImageInfo, String> {
    let image_path = Path::new(path);
    let meta = std::fs::metadata(image_path)
        .map_err(|e| format!("Cannot access image '{}': {e}", path))?;
    if !meta.is_file() {
        return Err(format!("'{path}' is not a file"));
    }
    let file_size_bytes = meta.len();
    let compressed = is_gzip_file(image_path)?;
    let image_size_bytes = if compressed {
        gzip_uncompressed_size(image_path)?
    } else {
        file_size_bytes
    };
    let file_name = image_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string());
    Ok(ImageInfo {
        path: path.to_string(),
        file_name,
        compressed,
        file_size_bytes,
        image_size_bytes,
        bmap_path: None,
        bmap_block_size: None,
        bmap_blocks: None,
        bmap_mapped_blocks: None,
        bmap_checksum_valid: None,
    })
}

/// Open the uncompressed byte stream of the image.
pub fn open_image_stream(path: &Path, compressed: bool) -> Result<Box<dyn Read>, String> {
    let file = File::open(path).map_err(|e| format!("Cannot open '{}': {e}", path.display()))?;
    if compressed {
        Ok(Box::new(MultiGzDecoder::new(std::io::BufReader::new(file))))
    } else {
        Ok(Box::new(file))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "yocto-dump-flash-test-{tag}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn probes_raw_and_gzip_and_bmap() {
        let dir = temp_dir("probe");
        let raw_path = dir.join("demo.wic.gz");
        let payload = vec![0xABu8; 3 * 4096];
        let mut enc = GzEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&payload).unwrap();
        let gz = enc.finish().unwrap();
        std::fs::write(&raw_path, &gz).unwrap();

        // Without bmap: uncompressed size comes from gzip ISIZE.
        let info = probe_image(raw_path.to_str().unwrap()).unwrap();
        assert!(info.compressed);
        assert_eq!(info.image_size_bytes, payload.len() as u64);
        assert!(info.bmap_path.is_none());

        // Companion bmap is detected by stripping ".gz".
        let bmap_xml = r#"<bmap version="2.0"><ImageSize> 12288 </ImageSize><BlockSize> 4096 </BlockSize>
            <BlocksCount> 3 </BlocksCount><MappedBlocksCount> 3 </MappedBlocksCount>
            <ChecksumType> sha256 </ChecksumType><BmapFileChecksum> 0000 </BmapFileChecksum>
            <BlockMap><Range> 0-2 </Range></BlockMap></bmap>"#;
        std::fs::write(dir.join("demo.wic.bmap"), bmap_xml).unwrap();
        let info = probe_image(raw_path.to_str().unwrap()).unwrap();
        assert_eq!(info.bmap_block_size, Some(4096));
        assert_eq!(info.bmap_mapped_blocks, Some(3));
        assert_eq!(info.image_size_bytes, 12288);
        assert!(info.bmap_path.is_some());

        // Raw file probe.
        let raw = dir.join("plain.img");
        std::fs::write(&raw, [1u8, 2, 3, 4]).unwrap();
        let info = probe_image(raw.to_str().unwrap()).unwrap();
        assert!(!info.compressed);
        assert_eq!(info.image_size_bytes, 4);

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_missing_image() {
        let err = probe_image("Z:\\definitely\\missing\\image.wic").unwrap_err();
        assert!(err.contains("Cannot access image"));
    }
}
