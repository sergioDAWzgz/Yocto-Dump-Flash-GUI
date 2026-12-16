//! Raw physical-disk access on Windows via Win32 (CreateFileW / DeviceIoControl).
//!
//! All disk transfers use FILE_FLAG_NO_BUFFERING, so buffers must be aligned
//! (we use 4096-byte alignment) and offsets/lengths must be multiples of the
//! device sector size.

use std::alloc::{alloc_zeroed, dealloc, handle_alloc_error, Layout};
use std::ffi::c_void;
use std::ptr;

use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, GENERIC_READ, GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE,
};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FindFirstVolumeW, FindNextVolumeW, FindVolumeClose, FlushFileBuffers, ReadFile,
    SetFilePointerEx, WriteFile, FILE_BEGIN, FILE_FLAG_NO_BUFFERING, FILE_SHARE_READ,
    FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows_sys::Win32::System::IO::DeviceIoControl;

const IOCTL_DISK_GET_DRIVE_GEOMETRY_EX: u32 = 0x0007_00A0;
const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
const IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS: u32 = 0x0056_0000;
const FSCTL_LOCK_VOLUME: u32 = 0x0009_0018;
const FSCTL_DISMOUNT_VOLUME: u32 = 0x0009_0020;

/// Aligned zero-initialized buffer for unbuffered disk I/O.
pub struct AlignedBuffer {
    ptr: *mut u8,
    len: usize,
    layout: Layout,
}

// The allocation is owned exclusively by this value.
unsafe impl Send for AlignedBuffer {}

impl AlignedBuffer {
    pub fn new(len: usize, align: usize) -> Self {
        assert!(len > 0, "buffer length must be positive");
        let layout = Layout::from_size_align(len, align.max(4096)).expect("invalid layout");
        let ptr = unsafe { alloc_zeroed(layout) };
        if ptr.is_null() {
            handle_alloc_error(layout);
        }
        Self { ptr, len, layout }
    }

    pub fn len(&self) -> usize {
        self.len
    }

    pub fn as_slice(&self) -> &[u8] {
        unsafe { std::slice::from_raw_parts(self.ptr, self.len) }
    }

    pub fn as_mut_slice(&mut self) -> &mut [u8] {
        unsafe { std::slice::from_raw_parts_mut(self.ptr, self.len) }
    }
}

impl Drop for AlignedBuffer {
    fn drop(&mut self) {
        unsafe { dealloc(self.ptr, self.layout) };
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn last_error() -> std::io::Error {
    std::io::Error::from_raw_os_error(unsafe { GetLastError() } as i32)
}

unsafe fn ioctl(
    handle: HANDLE,
    code: u32,
    in_buf: *const c_void,
    in_len: u32,
    out_buf: *mut c_void,
    out_len: u32,
) -> Result<u32, std::io::Error> {
    let mut returned: u32 = 0;
    let ok = DeviceIoControl(
        handle,
        code,
        in_buf,
        in_len,
        out_buf,
        out_len,
        &mut returned,
        ptr::null_mut(),
    );
    if ok == 0 {
        Err(last_error())
    } else {
        Ok(returned)
    }
}

fn friendly_open_error(err: &std::io::Error, path: &str) -> String {
    match err.raw_os_error() {
        Some(5) => format!(
            "Access denied opening {path}. Run the application as Administrator and close any Explorer window using the disk."
        ),
        Some(32) | Some(33) => format!(
            "The device {path} is in use by another process. Close Explorer windows or tools using the disk and retry."
        ),
        _ => format!("Failed to open {path}: {err}"),
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Geometry {
    pub bytes_per_sector: u32,
    pub disk_size: u64,
}

fn query_geometry(handle: HANDLE) -> Result<Geometry, String> {
    let mut buf = [0u8; 256];
    let returned = unsafe {
        ioctl(
            handle,
            IOCTL_DISK_GET_DRIVE_GEOMETRY_EX,
            ptr::null(),
            0,
            buf.as_mut_ptr() as *mut c_void,
            buf.len() as u32,
        )
    }
    .map_err(|e| format!("IOCTL_DISK_GET_DRIVE_GEOMETRY_EX failed: {e}"))?;
    if returned < 32 {
        return Err("Disk geometry response was too short".into());
    }
    let bytes_per_sector = u32::from_le_bytes(buf[20..24].try_into().unwrap());
    let disk_size = i64::from_le_bytes(buf[24..32].try_into().unwrap());
    if bytes_per_sector == 0 || disk_size <= 0 {
        return Err("Disk geometry reported an invalid size".into());
    }
    Ok(Geometry {
        bytes_per_sector,
        disk_size: disk_size as u64,
    })
}

#[derive(Debug, Clone, Default)]
struct StorageDescriptor {
    vendor: String,
    model: String,
    serial: String,
    bus_type_code: u32,
    removable: bool,
}

fn c_string(buf: &[u8], limit: usize, offset: usize) -> String {
    if offset == 0 || offset >= limit || offset >= buf.len() {
        return String::new();
    }
    let end = buf[offset..limit]
        .iter()
        .position(|&b| b == 0)
        .map(|i| offset + i)
        .unwrap_or(limit);
    String::from_utf8_lossy(&buf[offset..end]).trim().to_string()
}

fn query_storage_descriptor(handle: HANDLE) -> StorageDescriptor {
    // STORAGE_PROPERTY_QUERY { PropertyId = StorageDeviceProperty(0), QueryType = PropertyStandardQuery(0) }
    let mut query = [0u8; 12];
    query[0..4].copy_from_slice(&0u32.to_le_bytes());
    query[4..8].copy_from_slice(&0u32.to_le_bytes());

    let mut out = vec![0u8; 1024];
    let returned = unsafe {
        ioctl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            query.as_ptr() as *const c_void,
            query.len() as u32,
            out.as_mut_ptr() as *mut c_void,
            out.len() as u32,
        )
    };
    let Ok(returned) = returned else {
        return StorageDescriptor::default();
    };
    let n = returned as usize;
    if n < 36 {
        return StorageDescriptor::default();
    }
    let declared_size = u32::from_le_bytes(out[4..8].try_into().unwrap()) as usize;
    let limit = declared_size.min(n).min(out.len());
    let vendor_off = u32::from_le_bytes(out[12..16].try_into().unwrap()) as usize;
    let product_off = u32::from_le_bytes(out[16..20].try_into().unwrap()) as usize;
    let serial_off = u32::from_le_bytes(out[24..28].try_into().unwrap()) as usize;
    let bus_type_code = u32::from_le_bytes(out[28..32].try_into().unwrap());
    StorageDescriptor {
        vendor: c_string(&out, limit, vendor_off),
        model: c_string(&out, limit, product_off),
        serial: c_string(&out, limit, serial_off),
        bus_type_code,
        removable: out[10] != 0,
    }
}

pub fn bus_type_name(code: u32) -> &'static str {
    match code {
        1 => "SCSI",
        2 => "ATAPI",
        3 => "ATA",
        4 => "1394",
        7 => "USB",
        8 => "RAID",
        10 => "SAS",
        11 => "SATA",
        12 => "SD",
        13 => "MMC",
        14 => "Virtual",
        15 => "File-backed",
        16 => "Storage Spaces",
        17 => "NVMe",
        _ => "Unknown",
    }
}

fn is_candidate_bus(code: u32, removable: bool) -> bool {
    matches!(code, 7 | 12 | 13) || removable
}

#[derive(Debug, Clone)]
pub struct PhysicalDisk {
    pub index: u32,
    pub vendor: String,
    pub model: String,
    pub serial: String,
    pub bus_type: String,
    pub size_bytes: u64,
    pub sector_size: u32,
    pub is_candidate: bool,
}

fn open_probe_handle(path: &str) -> Result<HANDLE, std::io::Error> {
    let wpath = wide(path);
    let handle = unsafe {
        CreateFileW(
            wpath.as_ptr(),
            GENERIC_READ,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            ptr::null(),
            OPEN_EXISTING,
            0,
            ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        Err(last_error())
    } else {
        Ok(handle)
    }
}

/// Enumerate physical disks (`\\.\PhysicalDrive0..N`).
pub fn list_physical_disks() -> Result<Vec<PhysicalDisk>, String> {
    let mut disks = Vec::new();
    for index in 0..64u32 {
        let path = format!("\\\\.\\PhysicalDrive{index}");
        let handle = match open_probe_handle(&path) {
            Ok(h) => h,
            Err(err) => match err.raw_os_error() {
                // ERROR_FILE_NOT_FOUND / ERROR_PATH_NOT_FOUND: no more disks
                Some(2) | Some(3) => break,
                Some(5) if index == 0 => {
                    return Err(friendly_open_error(&err, &path));
                }
                _ => {
                    if index == 0 {
                        return Err(friendly_open_error(&err, &path));
                    }
                    break;
                }
            },
        };
        let geometry = match query_geometry(handle) {
            Ok(g) => g,
            Err(e) => {
                unsafe { CloseHandle(handle) };
                return Err(format!("{path}: {e}"));
            }
        };
        let desc = query_storage_descriptor(handle);
        unsafe { CloseHandle(handle) };

        let bus_type = bus_type_name(desc.bus_type_code).to_string();
        let is_candidate = is_candidate_bus(desc.bus_type_code, desc.removable);
        disks.push(PhysicalDisk {
            index,
            vendor: desc.vendor,
            model: if desc.model.is_empty() {
                "Unknown device".to_string()
            } else {
                desc.model
            },
            serial: desc.serial,
            bus_type,
            size_bytes: geometry.disk_size,
            sector_size: geometry.bytes_per_sector,
            is_candidate,
        });
    }
    Ok(disks)
}

pub fn get_physical_disk(index: u32) -> Result<PhysicalDisk, String> {
    list_physical_disks()?
        .into_iter()
        .find(|d| d.index == index)
        .ok_or_else(|| format!("Physical disk {index} was not found"))
}

/// One DISK_EXTENT entry is 24 bytes: DiskNumber (u32), pad, StartingOffset (i64), ExtentLength (i64).
fn volume_is_on_disk(volume_path_no_slash: &str, disk_index: u32) -> bool {
    let path = wide(volume_path_no_slash);
    let handle = unsafe {
        CreateFileW(
            path.as_ptr(),
            GENERIC_READ,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            ptr::null(),
            OPEN_EXISTING,
            0,
            ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return false;
    }
    let mut out = [0u8; 1024];
    let result = unsafe {
        ioctl(
            handle,
            IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS,
            ptr::null(),
            0,
            out.as_mut_ptr() as *mut c_void,
            out.len() as u32,
        )
    };
    unsafe { CloseHandle(handle) };
    let Ok(returned) = result else {
        return false;
    };
    if (returned as usize) < 4 {
        return false;
    }
    let count = u32::from_le_bytes(out[0..4].try_into().unwrap()) as usize;
    for i in 0..count.min(16) {
        let off = 4 + i * 24;
        if off + 24 > out.len() {
            break;
        }
        let disk_number = u32::from_le_bytes(out[off..off + 4].try_into().unwrap());
        if disk_number == disk_index {
            return true;
        }
    }
    false
}

/// Lock and dismount every mounted volume that lives on `disk_index`.
/// Returns the open handles (keeping the locks alive) and any warnings.
fn lock_volumes_for_disk(disk_index: u32) -> (Vec<HANDLE>, Vec<String>) {
    let mut locks = Vec::new();
    let mut warnings = Vec::new();
    let mut buf = [0u16; 1024];

    let find_handle = unsafe { FindFirstVolumeW(buf.as_mut_ptr(), buf.len() as u32) };
    if find_handle == INVALID_HANDLE_VALUE {
        return (locks, warnings);
    }

    loop {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let volume = String::from_utf16_lossy(&buf[..len]);
        let trimmed = volume.trim_end_matches('\\');

        if !trimmed.is_empty() && volume_is_on_disk(trimmed, disk_index) {
            let wpath = wide(trimmed);
            let handle = unsafe {
                CreateFileW(
                    wpath.as_ptr(),
                    GENERIC_READ | GENERIC_WRITE,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    ptr::null(),
                    OPEN_EXISTING,
                    0,
                    ptr::null_mut(),
                )
            };
            if handle == INVALID_HANDLE_VALUE {
                warnings.push(format!(
                    "Could not open volume {trimmed} for locking (it may still be mounted)"
                ));
            } else {
                let locked = unsafe {
                    ioctl(
                        handle,
                        FSCTL_LOCK_VOLUME,
                        ptr::null(),
                        0,
                        ptr::null_mut(),
                        0,
                    )
                };
                if locked.is_ok() {
                    // Best effort unmount so Windows does not touch the disk while we write.
                    let _ = unsafe {
                        ioctl(
                            handle,
                            FSCTL_DISMOUNT_VOLUME,
                            ptr::null(),
                            0,
                            ptr::null_mut(),
                            0,
                        )
                    };
                    locks.push(handle);
                } else {
                    warnings.push(format!(
                        "Could not lock volume {trimmed}; close Explorer windows using the disk"
                    ));
                    unsafe { CloseHandle(handle) };
                }
            }
        }

        let has_next = unsafe { FindNextVolumeW(find_handle, buf.as_mut_ptr(), buf.len() as u32) };
        if has_next == 0 {
            break;
        }
    }
    unsafe { FindVolumeClose(find_handle) };
    (locks, warnings)
}

/// Open physical disk for raw unbuffered I/O.
pub struct RawDisk {
    handle: HANDLE,
    pub index: u32,
    pub geometry: Geometry,
    locks: Vec<HANDLE>,
    pub warnings: Vec<String>,
}

unsafe impl Send for RawDisk {}

impl RawDisk {
    pub fn open(index: u32, write: bool) -> Result<RawDisk, String> {
        let path = format!("\\\\.\\PhysicalDrive{index}");

        // Probe geometry first with a buffered handle.
        let probe = open_probe_handle(&path).map_err(|e| friendly_open_error(&e, &path))?;
        let geometry = query_geometry(probe);
        unsafe { CloseHandle(probe) };
        let geometry = geometry?;

        // Only writing requires locking/dismounting mounted volumes. Read-only
        // access (inspection, dump) must not disturb mounted file systems.
        let (locks, warnings) = if write {
            lock_volumes_for_disk(index)
        } else {
            (Vec::new(), Vec::new())
        };

        let wpath = wide(&path);
        let access = if write {
            GENERIC_READ | GENERIC_WRITE
        } else {
            GENERIC_READ
        };
        let handle = unsafe {
            CreateFileW(
                wpath.as_ptr(),
                access,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_NO_BUFFERING,
                ptr::null_mut(),
            )
        };
        if handle == INVALID_HANDLE_VALUE {
            let err = last_error();
            for h in locks {
                unsafe { CloseHandle(h) };
            }
            return Err(friendly_open_error(&err, &path));
        }

        Ok(RawDisk {
            handle,
            index,
            geometry,
            locks,
            warnings,
        })
    }

    fn seek(&self, offset: u64) -> Result<(), String> {
        let ok = unsafe { SetFilePointerEx(self.handle, offset as i64, ptr::null_mut(), FILE_BEGIN) };
        if ok == 0 {
            Err(format!("Seek to offset {offset} failed: {}", last_error()))
        } else {
            Ok(())
        }
    }

    fn check_alignment(&self, offset: u64, len: usize) -> Result<(), String> {
        let sector = self.geometry.bytes_per_sector as u64;
        if offset % sector != 0 || (len as u64) % sector != 0 {
            return Err(format!(
                "Unbuffered disk I/O requires sector-aligned offsets and lengths (sector={sector}, offset={offset}, len={len})"
            ));
        }
        Ok(())
    }

    /// Read exactly `buf.len()` bytes at `offset`. The buffer backing memory
    /// must be 4096-byte aligned and `buf.len()` a multiple of the sector size.
    pub fn read_exact_at(&self, offset: u64, buf: &mut [u8]) -> Result<(), String> {
        self.check_alignment(offset, buf.len())?;
        if offset.saturating_add(buf.len() as u64) > self.geometry.disk_size {
            return Err(format!(
                "Read beyond end of disk {0} (offset {offset}, len {1}, disk size {2})",
                self.index,
                buf.len(),
                self.geometry.disk_size
            ));
        }
        self.seek(offset)?;
        let mut done = 0usize;
        while done < buf.len() {
            let mut got: u32 = 0;
            let remaining = (buf.len() - done) as u32;
            let ptr = unsafe { buf.as_mut_ptr().add(done) };
            let ok = unsafe { ReadFile(self.handle, ptr, remaining, &mut got, ptr::null_mut()) };
            if ok == 0 {
                return Err(format!(
                    "Read from disk {} at offset {} failed: {}",
                    self.index,
                    offset + done as u64,
                    last_error()
                ));
            }
            if got == 0 {
                return Err(format!(
                    "Unexpected end of disk {} while reading {} bytes at offset {offset}",
                    self.index,
                    buf.len()
                ));
            }
            done += got as usize;
        }
        Ok(())
    }

    /// Write `buf` at `offset`. The buffer backing memory must be 4096-byte
    /// aligned and `buf.len()` a multiple of the sector size.
    pub fn write_all_at(&self, offset: u64, buf: &[u8]) -> Result<(), String> {
        self.check_alignment(offset, buf.len())?;
        if offset.saturating_add(buf.len() as u64) > self.geometry.disk_size {
            return Err(format!(
                "Write beyond end of disk {} (offset {offset}, len {}, disk size {})",
                self.index,
                buf.len(),
                self.geometry.disk_size
            ));
        }
        self.seek(offset)?;
        let mut done = 0usize;
        while done < buf.len() {
            let mut wrote: u32 = 0;
            let remaining = (buf.len() - done) as u32;
            let ptr = unsafe { buf.as_ptr().add(done) };
            let ok = unsafe { WriteFile(self.handle, ptr, remaining, &mut wrote, ptr::null_mut()) };
            if ok == 0 {
                return Err(format!(
                    "Write to disk {} at offset {} failed: {}",
                    self.index,
                    offset + done as u64,
                    last_error()
                ));
            }
            if wrote == 0 {
                return Err(format!(
                    "Write to disk {} at offset {} wrote 0 bytes",
                    self.index,
                    offset + done as u64
                ));
            }
            done += wrote as usize;
        }
        Ok(())
    }

    pub fn flush(&self) -> Result<(), String> {
        let ok = unsafe { FlushFileBuffers(self.handle) };
        if ok == 0 {
            Err(format!("FlushFileBuffers failed: {}", last_error()))
        } else {
            Ok(())
        }
    }
}

impl Drop for RawDisk {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.handle);
            for h in self.locks.drain(..) {
                CloseHandle(h);
            }
        }
    }
}

/// Read a prefix of the disk (rounded up to the sector size) for partition
/// table inspection. Returns the raw prefix.
pub fn read_disk_prefix(index: u32, bytes: u64) -> Result<Vec<u8>, String> {
    let disk = RawDisk::open(index, false)?;
    let sector = disk.geometry.bytes_per_sector as u64;
    let aligned_len = ((bytes + sector - 1) / sector) * sector;
    let max_aligned = (disk.geometry.disk_size / sector) * sector;
    let len = aligned_len.min(max_aligned);
    if len == 0 {
        return Ok(Vec::new());
    }
    let mut buf = AlignedBuffer::new(len as usize, 4096);
    disk.read_exact_at(0, buf.as_mut_slice())?;
    Ok(buf.as_slice()[..bytes.min(len) as usize].to_vec())
}
