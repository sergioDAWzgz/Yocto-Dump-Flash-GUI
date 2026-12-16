# Yocto Dump & Flash

Windows desktop utility (Tauri 2 + Rust) to **flash Yocto disk images onto
boards** and to **dump an already-flashed board back into a flashable image**.

It supports four connection transports:

| Transport | Flash | Dump | How it connects |
|-----------|:-----:|:----:|-----------------|
| **Raw disk** | yes | yes | U-Boot USB Mass Storage (`ums`), microSD/U disk in a card reader |
| **UUU** | yes | no | NXP mfgtools `uuu.exe` over USB serial download (SDP / fastboot) |
| **Fastboot** | yes | no | Native USB fastboot protocol (`download` + `flash:<partition>`) |
| **SSH** | yes | yes | Booted Linux board via the Windows OpenSSH client (`ssh.exe`) |

## Dependencies (bundled / managed by the app)

| Dependency | What the app does |
|------------|-------------------|
| **`uuu.exe`** (NXP mfgtools, BSD) | **Bundled in the installer** (`resources/uuu/uuu.exe`, release `uuu_1.5.243`, license in `resources/uuu/LICENSE.txt`) and auto-detected. If it is missing, the UUU panel has a **Download UUU** button that fetches the pinned official release into the app data folder and verifies its SHA-256. |
| **Fastboot client** | Not needed: the fastboot protocol is implemented natively inside the app (`nusb`). |
| **WinUSB driver (Fastboot)** | Windows requires a WinUSB driver bound to the fastboot USB interface. The Fastboot panel has a **Download & open Zadig** helper that fetches the pinned Zadig 2.9 release (SHA-256 verified) into the app data folder and opens it so you can install the WinUSB driver for the device; then press Refresh. Driver binding itself is a manual, user-confirmed step in Zadig. |
| **OpenSSH Client (`ssh.exe`)** | Uses the Windows OpenSSH Client if present. When the SSH panel is opened and `ssh.exe` is missing, the app shows an **Install OpenSSH Client** button that runs `Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0` (the standard Windows optional feature) and re-checks the client. |

All downloads go through the Windows built-in `curl.exe` and are rejected if the
SHA-256 does not match. The app never downloads or installs drivers silently.

## Auto-updater

The app checks the latest GitHub release of this repository on startup
(silently ignoring network errors) and via the **Check for updates** button in
the header. When a newer version exists it shows an update prompt with release
notes and offers **Download & install**: the installer asset and
`SHA256SUMS.txt` are fetched from the release, the SHA-256 is verified, and the
NSIS installer is launched in silent update mode (`/S /UPDATE /R`), which
closes and restarts the app automatically. Downloads use `curl.exe` and report
progress through the `update-progress` event.

## SSH network scan

In both SSH panels, **Scan network** probes the local IPv4 subnet(s) for TCP
port 22 and resolves the MAC address of every responder via ARP (`SendARP`).
The UI filters results by manufacturer MAC prefix (default `70:F1:76`,
Data Modul AG, the eDM-SBC-iMX8Mm board maker; editable, comma-separated,
partial prefixes allowed) so unrelated SSH devices on the LAN are hidden by
default. Picking a result fills the Host field; the SSH probe/Test connection
flow is unchanged. Subnets larger than `/23` are limited to the local `/24`.

## Interface language

The UI selects its language automatically from the Windows display locale
(`GetUserDefaultLocaleName`, exposed to the frontend by the `get_system_locale`
command): Spanish (`es-*`) shows the bundled Spanish catalog, every other locale
falls back to English. All translations are offline in `ui/i18n.js` (no network
translation); adding another language is just adding a dictionary there. For
testing or preview, `?lang=es` / `?lang=en` overrides the detected language.

## Features

- **Raw disk transport** (UMS / SD reader):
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
  - Only disks reported as USB, SD, MMC or removable can be selected for
    flashing; fixed system disks are refused by the backend. Mounted volumes on
    the target are locked and dismounted before writing.
- **UUU transport** (flash only):
  - Wraps NXP's `uuu.exe` (`-v -b emmc_all|sd_all <bootloader> <image>`).
  - Uses the bundled `uuu.exe` (auto-detected in installer resources, the app
    data download folder, `PATH`, next to the app, or select it manually; a
    missing `uuu.exe` can be downloaded with the **Download UUU** button), a
    bootloader file (`flash.bin` / `imx-boot`), and the `.wic` / `.wic.gz` image.
  - `uuu` cannot handle file paths containing spaces; the app rejects them with
    a clear message before launching.
  - Live progress is parsed from `uuu` verbose output; the last log lines are
    shown in the completion summary or error message.
  - The board must be connected via USB OTG and started in serial-download mode
    (reset/boot switch). Windows automatically loads the WinUSB driver via the
    WCID descriptors used by NXP bootloaders; older Windows may need Zadig.
  - Dumping is not supported over UUU.
- **Fastboot transport** (flash only):
  - Native implementation of the USB fastboot protocol using `nusb` (no
    `fastboot.exe` required). Lists fastboot devices, queries `getvar` info and
    the partition list, then streams the image with `download:<size>` +
    `flash:<partition>` (gzip images are decompressed on the fly; `.bmap` is
    not used).
  - Target can be a GPT partition name, MBR generic name (e.g. `mmcsd...`),
    U-Boot partition syntax (e.g. `0.1`) or `gpt`/`mbr` to write the partition
    table. `reboot` after flashing is optional.
  - On Windows the fastboot interface needs a WinUSB driver; use the built-in
    **Download & open Zadig** helper to get and launch Zadig, install WinUSB for
    the device, then Refresh. Put the board in fastboot from U-Boot with
    `fastboot usb 0`.
  - Dumping is not supported: the fastboot protocol has no generic read-back
    command.
- **SSH transport** (flash and dump):
  - Uses the Windows OpenSSH client (`C:\Windows\System32\OpenSSH\ssh.exe` or
    `PATH`). If it is missing the app offers to install the Windows optional
    feature `OpenSSH.Client`.
  - Password authentication, including an empty password (as configured by
    default in the bring-up Yocto image), supplied through the app's own
    executable acting as `SSH_ASKPASS` helper. Passwords are never logged or
    displayed.
  - **Probe** (Test connection) reports kernel, whether the device path is a
    block device, its size, and the partition table.
  - **Flash**: streams the uncompressed image into
    `dd of=<device> bs=4M conv=fsync` on the target.
  - **Dump**: streams `dd if=<device> bs=4M` to a local `.wic`/`.img` (optional
    gzip), with optional trim to the last partition end based on the target's
    partition table.
  - `.bmap` sparse flashing is not used over SSH (the full image stream is
    written).
  - Host keys are not persisted (`StrictHostKeyChecking=no`,
    `UserKnownHostsFile=NUL`) because boards are reflashed frequently.
- **Safety**:
  - Destructive flashes require an explicit erase acknowledgement inside the
    app (Raw disk, UUU, Fastboot, SSH flash).
  - Partial dump outputs are deleted on failure/cancel.
  - The release executable carries a `requireAdministrator` manifest (UAC).
- Progress events (percent, bytes, speed), cooperative cancellation for every
  transport, and clear errors. UUU progress shows percent-only when byte totals
  are not known.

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

### Optional smoke tests

Set the matching environment variables before `cargo test` to exercise paths
that need external artifacts:

```powershell
# Real Yocto image + bmap: decompress -> bmap map -> checksum verify
$env:YOCTO_TEST_IMAGE = 'C:\path\to\image.wic.gz'

# Real uuu.exe: version probe and cancellation of a waiting uuu process
$env:YOCTO_TEST_UUU_EXE = 'C:\path\to\uuu.exe'

# Windows OpenSSH option validation / connection failure message
$env:YOCTO_TEST_SSH_FAIL = '1'

# Fake ssh executable for the full SSH flash/probe/dump streaming round-trip
# (set YDF_FAKE_SSH_FILE inside the test; see ssh.rs)
$env:YOCTO_TEST_FAKE_SSH = 'C:\path\to\fake_ssh.exe'
```

### Layout

```
ui/                         Static frontend (HTML/CSS/JS, no bundler)
  i18n.js                   Offline localization (English + Spanish catalogs,
                            OS locale detection, backend message patterns)
src-tauri/
  src/lib.rs                Tauri commands + operation state/events
  src/locale.rs             Windows OS locale detection (GetUserDefaultLocaleName)
  src/winio.rs              Win32 raw disk I/O (CreateFileW/DeviceIoControl,
                            FILE_FLAG_NO_BUFFERING, volume lock/dismount),
                            disk enumeration, storage descriptors
  src/disks.rs              Disk list + MBR/GPT partition analysis & trimming
  src/image.rs              Image probing (raw/gzip/.bmap companion discovery)
  src/bmap.rs               bmap XML parser, file checksum + range checksum rules
  src/ops.rs                Flash/dump engines, progress, cancellation, tests
  src/uuu.rs                UUU transport: uuu.exe discovery/probe, scripted flash,
                            verbose-output progress parser, cancellation
  src/fastboot.rs           Fastboot transport: USB device discovery (nusb),
                            fastboot protocol, getvar/partitions, download+flash
  src/ssh.rs                SSH transport: OpenSSH wrapper, askpass helper env,
                            remote probe, streamed flash/dump via dd, client
                            detection/installation
  src/deps.rs               Dependency management: bundled resource lookup,
                            SHA-256-verified downloads via curl.exe, Zadig helper
  src/update.rs             GitHub Releases update check + verified installer
                            download/launch (/S /UPDATE /R)
  src/network.rs            Local IPv4/SSH port 22 scan + ARP MAC resolution
  resources/uuu/            Bundled uuu.exe (uuu_1.5.243) + NXP license
  tests/fixtures/           Real `.wic.bmap` used by unit tests
  build.rs                  Tauri build + requireAdministrator manifest (release)
```

## Current limitations

- bmap v2.0 with SHA-256 only (the format produced by Yocto/bmaptool); bmap
  sparse flashing/verification is only used by the Raw disk transport.
- UUU and Fastboot cannot dump a board (protocols are flash-oriented).
- Fastboot flashes a single partition target per operation; whole-image
  flashing with `wic` is done through UUU or the Raw disk transport.
- UUU rejects file paths with spaces (an upstream uuu script-substitution
  limitation). `uuu.exe` is bundled, with on-demand SHA-256-verified download as
  a fallback.
- Fastboot on Windows still requires a WinUSB driver bound to the fastboot
  interface; the app downloads and opens Zadig to help, but does not bind the
  driver silently.
- SSH assumes a POSIX shell on the target with `dd`, `uname`, `basename`,
  `/sys/class/block` and optionally `blockdev`; partition analysis assumes
  512-byte logical sectors. Host keys are not verified.
- Dumping does not generate a `.bmap` sidecar; flashing a dumped image without
  a bmap writes the full image sequentially.
- For gzip images larger than 4 GiB *without* a `.bmap`, the uncompressed size
  read from the gzip trailer wraps modulo 2^32, so the progress total may be
  wrong (the data written is still correct; SSH/Fastboot also report an error
  for a zero wrapped size).
- Auto-update expects releases with a `*-setup.exe` asset and a `SHA256SUMS.txt`
  asset; it verifies the checksum over HTTPS but does not use code signing.
- The network scan only sees the local L2 subnet(s); MAC addresses cannot be
  resolved for hosts reached through a router. SendARP behavior depends on
  Windows ARP; discovered results are filtered client-side by MAC prefix.
- Windows only.
