//! Parser and checksum verifier for Yocto/bmaptool `.bmap` files (XML v2.0).

use sha2::{Digest, Sha256};

#[derive(Debug, Clone)]
pub struct BmapRange {
    /// First block of the range (inclusive).
    pub start_block: u64,
    /// Last block of the range (inclusive).
    pub end_block: u64,
    pub mapped: bool,
    /// Lowercase hex SHA-256 of the range bytes, if present.
    pub checksum: Option<String>,
}

impl BmapRange {
    pub fn block_count(&self) -> u64 {
        self.end_block - self.start_block + 1
    }
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct Bmap {
    pub version: String,
    pub image_size: u64,
    pub block_size: u64,
    pub blocks_count: u64,
    pub mapped_blocks_count: u64,
    pub checksum_type: String,
    pub file_checksum: String,
    pub ranges: Vec<BmapRange>,
}

fn strip_comments(xml: &str) -> String {
    let mut out = String::with_capacity(xml.len());
    let mut rest = xml;
    while let Some(start) = rest.find("<!--") {
        out.push_str(&rest[..start]);
        match rest[start + 4..].find("-->") {
            Some(end) => rest = &rest[start + 4 + end + 3..],
            None => {
                rest = "";
                break;
            }
        }
    }
    out.push_str(rest);
    out
}

fn tag_text(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = xml.find(&open)? + open.len();
    let end = xml[start..].find(&close)? + start;
    Some(xml[start..end].trim().to_string())
}

fn attr_value(attrs: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=\"");
    let start = attrs.find(&needle)? + needle.len();
    let end = attrs[start..].find('"')? + start;
    Some(attrs[start..end].to_string())
}

fn parse_u64(xml: &str, tag: &str) -> Result<u64, String> {
    tag_text(xml, tag)
        .ok_or_else(|| format!("bmap: missing <{tag}>"))?
        .parse::<u64>()
        .map_err(|e| format!("bmap: invalid <{tag}>: {e}"))
}

fn parse_range_bounds(text: &str) -> Result<(u64, u64), String> {
    let t = text.trim();
    if let Some((a, b)) = t.split_once('-') {
        let start = a
            .trim()
            .parse::<u64>()
            .map_err(|e| format!("bmap: invalid range start '{t}': {e}"))?;
        let end = b
            .trim()
            .parse::<u64>()
            .map_err(|e| format!("bmap: invalid range end '{t}': {e}"))?;
        Ok((start, end))
    } else {
        let block = t
            .parse::<u64>()
            .map_err(|e| format!("bmap: invalid single-block range '{t}': {e}"))?;
        Ok((block, block))
    }
}

impl Bmap {
    pub fn parse(xml: &str) -> Result<Bmap, String> {
        let clean = strip_comments(xml);
        let version = {
            let head = clean
                .find("<bmap")
                .ok_or_else(|| "bmap: missing <bmap> element".to_string())?;
            let tag_end = clean[head..]
                .find('>')
                .ok_or_else(|| "bmap: malformed <bmap> element".to_string())?
                + head;
            attr_value(&clean[head..tag_end], "version").unwrap_or_default()
        };
        let image_size = parse_u64(&clean, "ImageSize")?;
        let block_size = parse_u64(&clean, "BlockSize")?;
        let blocks_count = parse_u64(&clean, "BlocksCount")?;
        let mapped_blocks_count = match tag_text(&clean, "MappedBlocksCount") {
            Some(t) => t
                .parse::<u64>()
                .map_err(|e| format!("bmap: invalid <MappedBlocksCount>: {e}"))?,
            None => 0,
        };
        let checksum_type = tag_text(&clean, "ChecksumType")
            .unwrap_or_else(|| "sha256".to_string())
            .to_lowercase();
        let file_checksum = tag_text(&clean, "BmapFileChecksum").unwrap_or_default();

        if block_size == 0 {
            return Err("bmap: BlockSize must be greater than zero".into());
        }
        if checksum_type != "sha256" {
            return Err(format!(
                "bmap: unsupported checksum type '{checksum_type}' (only sha256 is supported)"
            ));
        }

        let mut ranges = Vec::new();
        let mut search = clean.as_str();
        while let Some(rel) = search.find("<Range") {
            let tag_start = rel;
            let after = &search[tag_start + "<Range".len()..];
            // Must be followed by whitespace or '>', not e.g. <RangeFoo>
            let next_char = after.chars().next();
            if !matches!(next_char, Some('>') | Some(' ') | Some('\t') | Some('\n') | Some('\r')) {
                search = &search[tag_start + 6..];
                continue;
            }
            let tag_end_rel = after
                .find('>')
                .ok_or_else(|| "bmap: unterminated <Range> tag".to_string())?;
            let attrs = &after[..tag_end_rel];
            let content_start = tag_start + "<Range".len() + tag_end_rel + 1;
            let close_rel = search[content_start..]
                .find("</Range>")
                .ok_or_else(|| "bmap: missing </Range>".to_string())?;
            let content = &search[content_start..content_start + close_rel];
            let (start_block, end_block) = parse_range_bounds(content)?;
            if end_block < start_block {
                return Err(format!(
                    "bmap: invalid range {content:?} (end < start)"
                ));
            }
            let mapped = match attr_value(attrs, "map") {
                Some(v) => v != "0" && !v.eq_ignore_ascii_case("false"),
                None => true,
            };
            let checksum = attr_value(attrs, "chksum").map(|s| s.to_lowercase());
            ranges.push(BmapRange {
                start_block,
                end_block,
                mapped,
                checksum,
            });
            search = &search[content_start + close_rel + "</Range>".len()..];
        }

        let bmap = Bmap {
            version,
            image_size,
            block_size,
            blocks_count,
            mapped_blocks_count,
            checksum_type,
            file_checksum,
            ranges,
        };
        bmap.validate()?;
        Ok(bmap)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.blocks_count == 0 {
            return Err("bmap: BlocksCount is zero".into());
        }
        let total_bytes = self
            .blocks_count
            .checked_mul(self.block_size)
            .ok_or_else(|| "bmap: BlocksCount * BlockSize overflows".to_string())?;
        if self.image_size > total_bytes {
            return Err(format!(
                "bmap: ImageSize ({}) exceeds BlocksCount * BlockSize ({total_bytes})",
                self.image_size
            ));
        }
        let mut prev_end: Option<u64> = None;
        let mut mapped_total = 0u64;
        for r in &self.ranges {
            if r.end_block >= self.blocks_count {
                return Err(format!(
                    "bmap: range {}-{} exceeds block count {}",
                    r.start_block, r.end_block, self.blocks_count
                ));
            }
            if let Some(prev) = prev_end {
                if r.start_block <= prev {
                    return Err(format!(
                        "bmap: ranges overlap or are unsorted at block {}",
                        r.start_block
                    ));
                }
            }
            prev_end = Some(r.end_block);
            if r.mapped {
                mapped_total = mapped_total
                    .checked_add(r.block_count())
                    .ok_or_else(|| "bmap: mapped block count overflows".to_string())?;
            }
        }
        if self.mapped_blocks_count != 0 && mapped_total != self.mapped_blocks_count {
            return Err(format!(
                "bmap: MappedBlocksCount ({}) does not match listed mapped ranges ({mapped_total})",
                self.mapped_blocks_count
            ));
        }
        Ok(())
    }

    pub fn mapped_bytes(&self) -> u64 {
        self.ranges
            .iter()
            .filter(|r| r.mapped)
            .map(|r| r.block_count() * self.block_size)
            .sum()
    }

    #[allow(dead_code)]
    pub fn mapped_blocks(&self) -> u64 {
        self.ranges
            .iter()
            .filter(|r| r.mapped)
            .map(|r| r.block_count())
            .sum()
    }

    /// Compute the bmap file's own checksum: SHA-256 of the raw XML with the
    /// `<BmapFileChecksum>` value replaced by ASCII '0' characters.
    /// Returns the computed lowercase hex digest.
    pub fn compute_file_checksum(raw: &[u8]) -> Result<String, String> {
        const OPEN: &[u8] = b"<BmapFileChecksum>";
        const CLOSE: &[u8] = b"</BmapFileChecksum>";
        let find = |haystack: &[u8], needle: &[u8]| -> Option<usize> {
            haystack
                .windows(needle.len())
                .position(|w| w == needle)
        };
        let open_pos = find(raw, OPEN).ok_or_else(|| "bmap: missing <BmapFileChecksum>".to_string())?;
        let content_start = open_pos + OPEN.len();
        let close_rel = find(&raw[content_start..], CLOSE)
            .ok_or_else(|| "bmap: missing </BmapFileChecksum>".to_string())?;
        let content_end = content_start + close_rel;

        let mut hex_start = content_start;
        while hex_start < content_end && raw[hex_start].is_ascii_whitespace() {
            hex_start += 1;
        }
        let mut hex_end = hex_start;
        while hex_end < content_end && raw[hex_end].is_ascii_hexdigit() {
            hex_end += 1;
        }
        if hex_end == hex_start {
            return Err("bmap: <BmapFileChecksum> is empty".into());
        }

        let mut patched = raw.to_vec();
        for b in &mut patched[hex_start..hex_end] {
            *b = b'0';
        }
        let mut hasher = Sha256::new();
        hasher.update(&patched);
        Ok(hex::encode(hasher.finalize()))
    }

    /// Verify the checksum embedded in `raw` against the computed digest.
    pub fn verify_file_checksum(raw: &[u8]) -> Result<bool, String> {
        const OPEN: &[u8] = b"<BmapFileChecksum>";
        const CLOSE: &[u8] = b"</BmapFileChecksum>";
        let find = |haystack: &[u8], needle: &[u8]| -> Option<usize> {
            haystack
                .windows(needle.len())
                .position(|w| w == needle)
        };
        let open_pos = find(raw, OPEN).ok_or_else(|| "bmap: missing <BmapFileChecksum>".to_string())?;
        let content_start = open_pos + OPEN.len();
        let close_rel = find(&raw[content_start..], CLOSE)
            .ok_or_else(|| "bmap: missing </BmapFileChecksum>".to_string())?;
        let content_end = content_start + close_rel;
        let stored = String::from_utf8_lossy(&raw[content_start..content_end])
            .trim()
            .to_lowercase();
        let computed = Self::compute_file_checksum(raw)?;
        Ok(stored == computed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_BMAP: &str = include_str!("../tests/fixtures/sample.wic.bmap");

    #[test]
    fn parses_real_yocto_bmap() {
        let bmap = Bmap::parse(SAMPLE_BMAP).expect("valid bmap");
        assert_eq!(bmap.version, "2.0");
        assert_eq!(bmap.block_size, 4096);
        assert_eq!(bmap.image_size, 1_032_646_656);
        assert_eq!(bmap.blocks_count, 252_111);
        assert_eq!(bmap.mapped_blocks_count, 117_793);
        assert_eq!(bmap.ranges.len(), 11);
        assert_eq!(bmap.ranges[0].start_block, 0);
        assert_eq!(bmap.ranges[0].end_block, 2);
        assert_eq!(bmap.mapped_blocks(), 117_793);
        assert_eq!(bmap.mapped_bytes(), 117_793 * 4096);
    }

    #[test]
    fn verifies_real_bmap_file_checksum() {
        assert!(Bmap::verify_file_checksum(SAMPLE_BMAP.as_bytes()).unwrap());
        // Any byte change outside the checksum field must invalidate it.
        let tampered = SAMPLE_BMAP.replace("<BlockSize> 4096 </BlockSize>", "<BlockSize> 8192 </BlockSize>");
        assert!(!Bmap::verify_file_checksum(tampered.as_bytes()).unwrap());
    }

    #[test]
    fn rejects_overlapping_ranges() {
        let xml = r#"<bmap version="2.0"><ImageSize> 8192 </ImageSize><BlockSize> 4096 </BlockSize>
            <BlocksCount> 2 </BlocksCount><MappedBlocksCount> 2 </MappedBlocksCount>
            <ChecksumType> sha256 </ChecksumType><BmapFileChecksum> 0000 </BmapFileChecksum>
            <BlockMap><Range> 0-1 </Range><Range> 1-1 </Range></BlockMap></bmap>"#;
        assert!(Bmap::parse(xml).is_err());
    }

    #[test]
    fn parses_unmapped_ranges() {
        let xml = r#"<bmap version="2.0"><ImageSize> 12288 </ImageSize><BlockSize> 4096 </BlockSize>
            <BlocksCount> 3 </BlocksCount><MappedBlocksCount> 1 </MappedBlocksCount>
            <ChecksumType> sha256 </ChecksumType><BmapFileChecksum> 0000 </BmapFileChecksum>
            <BlockMap><Range map="1"> 0 </Range><Range map="0"> 1-2 </Range></BlockMap></bmap>"#;
        let bmap = Bmap::parse(xml).unwrap();
        assert_eq!(bmap.mapped_blocks(), 1);
        assert_eq!(bmap.mapped_bytes(), 4096);
    }
}
