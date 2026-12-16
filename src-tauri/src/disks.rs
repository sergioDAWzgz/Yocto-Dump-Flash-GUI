//! Physical disk listing and partition-table analysis (MBR + GPT).

use serde::Serialize;

use crate::winio;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInfo {
    pub index: u32,
    pub path: String,
    pub model: String,
    pub vendor: String,
    pub serial: String,
    pub bus_type: String,
    pub size_bytes: u64,
    pub sector_size: u32,
    pub is_candidate: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PartitionInfo {
    pub index: u32,
    pub start_bytes: u64,
    pub size_bytes: u64,
    #[serde(rename = "type")]
    pub partition_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInspect {
    pub index: u32,
    pub full_size_bytes: u64,
    pub trimmed_size_bytes: u64,
    pub has_partition_table: bool,
    pub partitions: Vec<PartitionInfo>,
}

pub struct PartitionAnalysis {
    pub partitions: Vec<PartitionInfo>,
    pub has_partition_table: bool,
    pub trimmed_size_bytes: u64,
}

fn u32_le(b: &[u8]) -> u32 {
    u32::from_le_bytes(b[0..4].try_into().unwrap())
}

fn u64_le(b: &[u8]) -> u64 {
    u64::from_le_bytes(b[0..8].try_into().unwrap())
}

fn mbr_type_name(t: u8) -> String {
    match t {
        0x01 => "FAT12".into(),
        0x04 | 0x06 | 0x0e => "FAT16".into(),
        0x07 => "NTFS/exFAT".into(),
        0x0b | 0x0c => "FAT32".into(),
        0x0f => "Extended".into(),
        0x82 => "Linux swap".into(),
        0x83 => "Linux".into(),
        0xee => "GPT protective".into(),
        0xef => "EFI System".into(),
        other => format!("0x{other:02x}"),
    }
}

/// Format a mixed-endian GPT partition type GUID as uppercase canonical text.
fn gpt_guid(ent: &[u8]) -> String {
    let d1 = u32_le(&ent[0..4]);
    let d2 = u16::from_le_bytes(ent[4..6].try_into().unwrap());
    let d3 = u16::from_le_bytes(ent[6..8].try_into().unwrap());
    format!(
        "{d1:08X}-{d2:04X}-{d3:04X}-{:02X}{:02X}-{:02X}{:02X}{:02X}{:02X}{:02X}{:02X}",
        ent[8], ent[9], ent[10], ent[11], ent[12], ent[13], ent[14], ent[15]
    )
}

fn gpt_type_name(ent: &[u8]) -> String {
    match gpt_guid(ent).as_str() {
        "C12A7328-F81F-11D2-BA4B-00A0C93EC93B" => "EFI System".into(),
        "EBD0A0A2-B9E5-4433-87C0-68B6B72699C7" => "Microsoft Data".into(),
        "0FC63DAF-8483-4772-8E79-3D69D8477DE4" => "Linux".into(),
        "0657FD6D-A4AB-43C4-84E5-0933C84B4F4F" => "Linux swap".into(),
        "21686148-6449-6E6F-744E-656564454649" => "BIOS boot".into(),
        _ => "GPT".into(),
    }
}

fn parse_gpt(d: &[u8], sector: usize, disk_size: u64) -> Option<PartitionAnalysis> {
    if d.len() < sector + 92 || &d[sector..sector + 8] != b"EFI PART" {
        return None;
    }
    let h = &d[sector..];
    let alternate_lba = u64_le(&h[32..40]);
    let entries_lba = u64_le(&h[72..80]);
    let num_entries = u32_le(&h[80..84]) as usize;
    let entry_size = u32_le(&h[84..88]) as usize;
    if entry_size < 128 || num_entries == 0 || num_entries > 1024 {
        return None;
    }

    let mut partitions = Vec::new();
    let entries_off = entries_lba.checked_mul(sector as u64)? as usize;
    let mut max_end: u64 = 0;

    for i in 0..num_entries {
        let off = entries_off + i * entry_size;
        if off + entry_size > d.len() {
            break;
        }
        let ent = &d[off..off + entry_size];
        if ent[0..16].iter().all(|&b| b == 0) {
            continue;
        }
        let first_lba = u64_le(&ent[32..40]);
        let last_lba = u64_le(&ent[40..48]);
        if last_lba < first_lba {
            continue;
        }
        let start = first_lba.saturating_mul(sector as u64);
        let size = (last_lba - first_lba + 1).saturating_mul(sector as u64);
        let end = start.saturating_add(size);
        max_end = max_end.max(end);
        partitions.push(PartitionInfo {
            index: (i + 1) as u32,
            start_bytes: start,
            size_bytes: size,
            partition_type: gpt_type_name(ent),
        });
    }

    let alt_end = alternate_lba
        .checked_add(1)
        .and_then(|lba| lba.checked_mul(sector as u64))
        .unwrap_or(0);
    let mut trimmed = max_end;
    if alt_end > 0 && alt_end <= disk_size {
        trimmed = trimmed.max(alt_end);
    }
    if trimmed == 0 || trimmed > disk_size {
        trimmed = disk_size;
    }
    Some(PartitionAnalysis {
        has_partition_table: true,
        partitions,
        trimmed_size_bytes: trimmed,
    })
}

fn parse_mbr(d: &[u8], sector: usize, disk_size: u64) -> PartitionAnalysis {
    let mut partitions = Vec::new();
    let mut max_end: u64 = 0;
    for slot in 0..4usize {
        let off = 446 + slot * 16;
        if off + 16 > d.len() {
            break;
        }
        let ent = &d[off..off + 16];
        let ptype = ent[4];
        let start_lba = u32_le(&ent[8..12]) as u64;
        let sectors = u32_le(&ent[12..16]) as u64;
        if ptype == 0 || sectors == 0 {
            continue;
        }
        let start = start_lba.saturating_mul(sector as u64);
        let size = sectors.saturating_mul(sector as u64);
        max_end = max_end.max(start.saturating_add(size));
        partitions.push(PartitionInfo {
            index: (slot + 1) as u32,
            start_bytes: start,
            size_bytes: size,
            partition_type: mbr_type_name(ptype),
        });
    }
    let trimmed = if max_end > 0 && max_end <= disk_size {
        max_end
    } else {
        disk_size
    };
    PartitionAnalysis {
        has_partition_table: !partitions.is_empty(),
        partitions,
        trimmed_size_bytes: trimmed,
    }
}

/// Analyze the first bytes of a disk (MBR or GPT). Pure function, unit-testable.
pub fn analyze_partitions(prefix: &[u8], disk_size: u64, sector_size: u32) -> PartitionAnalysis {
    let sector = sector_size.max(512) as usize;
    let fallback = PartitionAnalysis {
        partitions: Vec::new(),
        has_partition_table: false,
        trimmed_size_bytes: disk_size,
    };
    if prefix.len() < 512 || prefix[510] != 0x55 || prefix[511] != 0xAA {
        return fallback;
    }
    if let Some(gpt) = parse_gpt(prefix, sector, disk_size) {
        return gpt;
    }
    let mbr = parse_mbr(prefix, sector, disk_size);
    if mbr.has_partition_table {
        mbr
    } else {
        fallback
    }
}

pub fn list_disks() -> Result<Vec<DiskInfo>, String> {
    let disks = winio::list_physical_disks()?;
    Ok(disks
        .into_iter()
        .map(|d| DiskInfo {
            index: d.index,
            path: format!("\\\\.\\PhysicalDrive{}", d.index),
            model: d.model,
            vendor: d.vendor,
            serial: d.serial,
            bus_type: d.bus_type,
            size_bytes: d.size_bytes,
            sector_size: d.sector_size,
            is_candidate: d.is_candidate,
        })
        .collect())
}

pub fn inspect_disk(index: u32) -> Result<DiskInspect, String> {
    let disk = winio::get_physical_disk(index)?;
    let prefix_len = 64 * 1024u64;
    let prefix = winio::read_disk_prefix(index, prefix_len)?;
    let analysis = analyze_partitions(&prefix, disk.size_bytes, disk.sector_size);
    Ok(DiskInspect {
        index,
        full_size_bytes: disk.size_bytes,
        trimmed_size_bytes: analysis.trimmed_size_bytes,
        has_partition_table: analysis.has_partition_table,
        partitions: analysis.partitions,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_mbr() -> Vec<u8> {
        let mut d = vec![0u8; 64 * 1024];
        d[510] = 0x55;
        d[511] = 0xAA;
        // p1: FAT32 at LBA 16384, 524288 sectors
        let e1 = 446;
        d[e1 + 4] = 0x0c;
        d[e1 + 8..e1 + 12].copy_from_slice(&16384u32.to_le_bytes());
        d[e1 + 12..e1 + 16].copy_from_slice(&524288u32.to_le_bytes());
        // p2: Linux at LBA 540672, 1476216 sectors
        let e2 = 446 + 16;
        d[e2 + 4] = 0x83;
        d[e2 + 8..e2 + 12].copy_from_slice(&540672u32.to_le_bytes());
        d[e2 + 12..e2 + 16].copy_from_slice(&1476216u32.to_le_bytes());
        d
    }

    #[test]
    fn analyzes_edm_imx8mm_mbr_layout() {
        let disk_size = 1_032_646_656u64;
        let a = analyze_partitions(&build_mbr(), disk_size, 512);
        assert!(a.has_partition_table);
        assert_eq!(a.partitions.len(), 2);
        assert_eq!(a.partitions[0].partition_type, "FAT32");
        assert_eq!(a.partitions[0].start_bytes, 8 * 1024 * 1024);
        assert_eq!(a.partitions[0].size_bytes, 256 * 1024 * 1024);
        assert_eq!(a.partitions[1].partition_type, "Linux");
        assert_eq!(a.trimmed_size_bytes, disk_size);
    }

    #[test]
    fn trims_to_last_partition_end() {
        let mut d = build_mbr();
        // shrink the Linux partition so it no longer reaches the end of the disk
        let e2 = 446 + 16;
        d[e2 + 8..e2 + 12].copy_from_slice(&540672u32.to_le_bytes());
        d[e2 + 12..e2 + 16].copy_from_slice(&1000u32.to_le_bytes());
        let disk_size = 4 * 1024 * 1024 * 1024u64;
        let a = analyze_partitions(&d, disk_size, 512);
        assert_eq!(a.trimmed_size_bytes, (540672u64 + 1000) * 512);
    }

    #[test]
    fn analyzes_gpt_layout() {
        let sector = 512usize;
        let mut d = vec![0u8; 64 * 1024];
        d[510] = 0x55;
        d[511] = 0xAA;
        d[446 + 4] = 0xEE;
        d[446 + 8..446 + 12].copy_from_slice(&1u32.to_le_bytes());
        d[446 + 12..446 + 16].copy_from_slice(&2047u32.to_le_bytes());
        // GPT header at LBA 1
        let h = &mut d[sector..];
        h[0..8].copy_from_slice(b"EFI PART");
        h[32..40].copy_from_slice(&2047u64.to_le_bytes()); // alternate LBA
        h[72..80].copy_from_slice(&2u64.to_le_bytes()); // entry array at LBA 2
        h[80..84].copy_from_slice(&128u32.to_le_bytes());
        h[84..88].copy_from_slice(&128u32.to_le_bytes());
        // first entry: Linux filesystem
        let ents = &mut d[2 * sector..];
        let linux_guid: [u8; 16] = [
            0xAF, 0x3D, 0xC6, 0x0F, 0x83, 0x84, 0x72, 0x47, 0x8E, 0x79, 0x3D, 0x69, 0xD8, 0x47,
            0x7D, 0xE4,
        ];
        ents[0..16].copy_from_slice(&linux_guid);
        ents[32..40].copy_from_slice(&2048u64.to_le_bytes());
        ents[40..48].copy_from_slice(&10239u64.to_le_bytes());

        let disk_size = 2048u64 * 512;
        let a = analyze_partitions(&d, disk_size, 512);
        assert!(a.has_partition_table);
        assert_eq!(a.partitions.len(), 1);
        assert_eq!(a.partitions[0].partition_type, "Linux");
        assert_eq!(a.partitions[0].start_bytes, 2048 * 512);
        assert_eq!(a.partitions[0].size_bytes, (10240 - 2048) * 512);
        assert_eq!(a.trimmed_size_bytes, disk_size);
    }

    #[test]
    fn empty_or_garbage_disk_has_no_table() {
        let d = vec![0u8; 64 * 1024];
        let a = analyze_partitions(&d, 10_000_000, 512);
        assert!(!a.has_partition_table);
        assert!(a.partitions.is_empty());
        assert_eq!(a.trimmed_size_bytes, 10_000_000);
    }
}
