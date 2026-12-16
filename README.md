# Yocto Dump & Flash

Windows desktop utility (Tauri 2 + Rust) to **flash Yocto disk images onto
boards** and to **dump an already-flashed board back into a flashable image**.

Built for boards whose storage (eMMC, microSD, USB disk) is exposed to the PC as
a raw USB/physical disk — for example an NXP i.MX 8M Mini board booted into
U-Boot with the USB Mass Storage gadget (`ums`), or a microSD card in a USB
card reader.

## Features

- **Flash image**: writes raw `.wic`/`.img` or gzip-compressed `.wic.gz`/`.img.gz`
  images to a physical disk.
  - Automatic companion `.bmap` detection (`image.wic.gz` → `image.wic.bmap`),
    with `.bmap` file checksum validation and per-range SHA-256 verification
    while writing.
  - When a `.bmap` is present, only mapped blocks are transferred (faster) and
    skipped blocks are reported; without it the whole image is written
    sequentially (last sector zero-padded to the sector size).
- **Dump disk**: reads a board's disk into a `.wic`/`.img` (optionally gzip
  compressed).
  - By default it trims the dump at the end of the last partition (for GPT, up
    to the backup GPT header), reproducing the original `wic` image size so the
    result can be flashed back directly.
  - Full-disk dump is available when trimming is disabled.
- **Safety**:
  - Only disks reported as USB, SD, MMC or removable can be selected for
    flashing; fixed system disks are refused by the backend.
  - Before writing, mounted volumes on the target are locked and dismounted.
  - Destructive flash requires an explicit confirmation inside the app.
  - The release executable carries a `requireAdministrator` manifest (UAC).
- Progress events (percent, bytes, speed), cooperative cancellation, and clear
  errors. Partial dump outputs are deleted on failure/cancel.

## Using it with an i.MX8M board (eDM-SBC-iMX8Mm or similar)

1. Boot the board into the U-Boot console on its debug UART and expose the
   storage as a USB mass-storage device, for example:
   ```
   => ums 0 mmc <device>
   ```
   Use `mmc list` in U-Boot to find the device number for the on-board eMMC
   (Linux sees the eMMC as `mmcblk2` and the microSD as `mmcblk1` on the
   eDM-SBC-iMX8Mm). `ums 0 mmc 2` exposes the eMMC through USB OTG; `0` is the
   USB gadget controller. Alternatively use a microSD card in a card reader.
2. Connect the USB OTG port to the PC. Windows enumerates a USB disk.
3. Start **Yocto Dump & Flash** (the release build asks for Administrator via
   UAC).
4. **Flash**: choose a `.wic.gz`/`.wic` image (its `.bmap` next to it is picked
   up automatically), select the USB disk, confirm and flash.
5. **Dump**: select the USB disk, choose an output path (`.wic.gz` or `.wic`),
   keep *Trim to end of last partition* enabled and dump. The resulting image
   has the same layout as the original Yocto `wic` image and can be flashed
   back with this tool or `bmaptool`.

> Note: when dumping, close any program using the disk; Windows mounts the
> partitions of U-Boot UMS/card-reader disks automatically. Dumping read-only
> does not alter the source disk.

## Development

Requirements: Windows 10/11, Rust (MSVC toolchain), Node.js/npm, WebView2
runtime (included in Windows 10/11), Visual Studio Build Tools.

```powershell
npm install            # installs @tauri-apps/cli
cargo test --manifest-path src-tauri/Cargo.toml
npm run dev            # run the app in development (run terminal as Administrator for raw disk access)
npm run build          # build the NSIS installer + release exe under src-tauri/target/release/bundle/
```

Debug builds (`cargo test`, `npm run dev`) do **not** embed the
`requireAdministrator` manifest so tests can run from a normal shell; run the
debug app from an elevated terminal when accessing physical disks. Release
builds embed the manifest and trigger UAC.

### Optional real-image smoke test

Set `YOCTO_TEST_IMAGE` to a real Yocto `.wic.gz` (with its companion
`.wic.bmap`) to exercise the full decompress → bmap map → checksum-verify path
against a temporary sparse file:

```powershell
$env:YOCTO_TEST_IMAGE = 'C:\path\to\image.wic.gz'
cargo test --manifest-path src-tauri/Cargo.toml real_yocto_image_flash_smoke -- --nocapture
```

### Layout

```
ui/                         Static frontend (HTML/CSS/JS, no bundler)
src-tauri/
  src/lib.rs                Tauri commands + operation state/events
  src/winio.rs              Win32 raw disk I/O (CreateFileW/DeviceIoControl,
                            FILE_FLAG_NO_BUFFERING, volume lock/dismount),
                            disk enumeration, storage descriptors
  src/disks.rs              Disk list + MBR/GPT partition analysis & trimming
  src/image.rs              Image probing (raw/gzip/.bmap companion discovery)
  src/bmap.rs               bmap XML parser, file checksum + range checksum rules
  src/ops.rs                Flash/dump engines, progress, cancellation, tests
  tests/fixtures/           Real `.wic.bmap` used by unit tests
  build.rs                  Tauri build + requireAdministrator manifest (release)
```

## Current limitations

- Transport is raw physical-disk access (U-Boot UMS / card reader). UUU
  serial-download, fastboot and SSH transports are not implemented yet.
- bmap v2.0 with SHA-256 only (the format produced by Yocto/bmaptool).
- Dumping does not generate a `.bmap` sidecar; flashing a dumped image without
  a bmap writes the full image sequentially.
- For gzip images larger than 4 GiB *without* a `.bmap`, the uncompressed size
  read from the gzip trailer wraps modulo 2^32, so the progress total may be
  wrong (the data written is still correct).
- Windows only.
