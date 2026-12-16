/* ==========================================================================
   Yocto Dump & Flash — frontend logic
   No framework, no dependencies. Talks to the Rust backend through
   window.__TAURI__ (withGlobalTauri). Falls back to a simulated backend when
   the page is opened in a regular browser for design preview.
   ========================================================================== */

(function () {
  'use strict';

  // -------------------------------------------------------------------------
  // Constants and tiny helpers
  // -------------------------------------------------------------------------

  const MiB = 1024 * 1024;
  const GiB = 1024 * MiB;

  const PHASE_LABELS = {
    preparing: 'Preparing',
    writing: 'Writing',
    reading: 'Reading',
    verifying: 'Verifying',
    compressing: 'Compressing',
    finishing: 'Finishing',
  };

  const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  const ICON_PATHS = {
    check: '<path d="m5 12.5 4.4 4.4L19 7.3"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    xCircle: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    alertCircle: '<circle cx="12" cy="12" r="9"/><path d="M12 7.6v5"/><path d="M12 16.2h.01"/>',
    warning: '<path d="M10.3 3.9 2.6 17.1A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.9L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.2"/><path d="M12 16.6h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8h.01"/>',
    shield: '<path d="M12 3 5 6v5.2c0 4.4 2.9 7.9 7 9.8 4.1-1.9 7-5.4 7-9.8V6l-7-3Z"/><path d="m9.2 12.1 2 2 3.6-4"/>',
    image: '<rect x="3" y="4.5" width="18" height="15" rx="2.6"/><circle cx="8.3" cy="9.6" r="1.4"/><path d="m3.5 17 4.6-4.4 3.4 3.2 3.1-2.8 6 5.4"/>',
    arrowRight: '<path d="M4.5 12h15"/><path d="m14 6.5 5.5 5.5-5.5 5.5"/>',
    drive: '<rect x="3" y="4.5" width="18" height="15" rx="2.6"/><path d="M3 15h18"/><path d="M7.3 11.6h.01"/><path d="M11 11.6h.01"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.2L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.6 4.2L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
    bolt: '<path d="M13 2.5 4.8 13.4h5.9L9.8 21.5l8.4-11.1h-6L13 2.5Z"/>',
    minus: '<path d="M6 12h12"/>',
    usb: '<path d="M9 2.5v5.5"/><path d="M15 2.5v5.5"/><path d="M6 8h12v3.6a6 6 0 0 1-12 0V8Z"/><path d="M12 17.6V21.5"/>',
    terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2.6"/><path d="m7 9.6 3 2.4-3 2.4"/><path d="M12.5 15h4.5"/>',
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z"/>',
    chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
    network: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3Z"/>',
    download: '<path d="M12 4v11"/><path d="m7.5 10.8 4.5 4.5 4.5-4.5"/><path d="M4.5 19.5h15"/>',
    eye: '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
    eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 6.2A9.6 9.6 0 0 1 12 5.8c6 0 9.5 6.2 9.5 6.2a16 16 0 0 1-2.7 3.5"/><path d="M6.2 7.6A16.4 16.4 0 0 0 2.5 12S6 18.2 12 18.2c1.4 0 2.7-.3 3.8-.8"/><path d="M10 10a2.8 2.8 0 0 0 4 4"/>',
  };

  function icon(name, size, extraClass) {
    const s = size || 16;
    const cls = extraClass ? 'icon ' + extraClass : 'icon';
    return '<svg class="' + cls + '" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON_PATHS[name] || '') + '</svg>';
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return HTML_ESCAPES[ch];
    });
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function clamp(value, low, high) {
    return Math.min(high, Math.max(low, value));
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '—';
    if (n < 1024) return Math.round(n) + ' B';
    const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    let value = n;
    let unit = -1;
    do {
      value /= 1024;
      unit += 1;
    } while (value >= 1024 && unit < units.length - 1);
    return value.toFixed(1) + ' ' + units[unit];
  }

  function formatSpeed(bytesPerSec) {
    const n = Number(bytesPerSec);
    if (!Number.isFinite(n) || n <= 0) return '—';
    return (n / (1024 * 1024)).toFixed(1) + ' MB/s';
  }

  function formatDuration(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 0) return '—';
    const total = Math.round(n / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = function (v) { return String(v).padStart(2, '0'); };
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
  }

  function formatCount(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  }

  function basename(path) {
    const parts = String(path == null ? '' : path).split(/[\\/]/);
    return parts[parts.length - 1] || '';
  }

  function errMessage(err) {
    if (typeof err === 'string') return err;
    if (err && typeof err.message === 'string') return err.message;
    if (err && typeof err.error === 'string') return err.error;
    try {
      return JSON.stringify(err);
    } catch (_) {
      return String(err);
    }
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function phaseLabel(phase) {
    if (PHASE_LABELS[phase]) return PHASE_LABELS[phase];
    return phase ? String(phase) : 'Working';
  }

  function diskTitle(disk) {
    if (!disk) return 'Unknown disk';
    const vendor = String(disk.vendor || '').trim();
    const model = String(disk.model || '').trim() || ('Disk ' + disk.index);
    if (!vendor) return model;
    if (model.toLowerCase().indexOf(vendor.toLowerCase()) === 0) return model;
    return vendor + ' ' + model;
  }

  function physicalDriveLabel(disk) {
    if (!disk) return '';
    const match = /PhysicalDrive\d+/i.exec(String(disk.path || ''));
    if (match) return match[0];
    return String(disk.path || ('Disk ' + disk.index));
  }

  function busLabel(busType) {
    const label = String(busType || 'Unknown').trim() || 'Unknown';
    return label;
  }

  function busSlug(busType) {
    return busLabel(busType).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  }

  function diskSignature(disk) {
    if (!disk) return '';
    return [disk.index, disk.path, disk.vendor, disk.model, disk.serial, disk.busType, disk.sizeBytes].join('|');
  }

  function imageName(info) {
    if (!info) return '';
    return String(info.fileName || basename(info.path || '') || 'image');
  }

  function bmapMappedBytes(info) {
    if (!info || !info.bmapPath) return 0;
    return num(info.bmapMappedBlocks) * num(info.bmapBlockSize);
  }

  function partKind(type) {
    const t = String(type || '').toLowerCase();
    if (t.indexOf('fat') !== -1 || t.indexOf('exfat') !== -1) return 'fat';
    if (t.indexOf('linux') !== -1 || t.indexOf('ext') !== -1 || t === '0x83') return 'linux';
    if (t.indexOf('swap') !== -1 || t === '0x82') return 'swap';
    if (t.indexOf('empty') !== -1) return 'empty';
    return 'other';
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  // -------------------------------------------------------------------------
  // Connection transports (Raw disk, UUU, Fastboot, SSH)
  // -------------------------------------------------------------------------

  const UUU_STORAGE_KEY = 'yocto-flash.uuuExecutablePath';

  const TRANSPORTS = [
    { id: 'raw', name: 'Raw disk', hint: 'UMS / SD card reader', icon: 'drive' },
    { id: 'uuu', name: 'UUU', hint: 'NXP serial download', icon: 'usb' },
    { id: 'fastboot', name: 'Fastboot', hint: 'USB fastboot', icon: 'bolt' },
    { id: 'ssh', name: 'SSH', hint: 'Booted Linux board', icon: 'terminal' },
  ];

  const UUU_TARGET_NAMES = { emmc: 'eMMC (emmc_all)', sd: 'microSD (sd_all)' };
  const UUU_TARGET_SHORT = { emmc: 'eMMC', sd: 'microSD' };

  const UUU_NOT_FOUND_MESSAGE = 'uuu.exe was not found. Use Download UUU to fetch it again, or select your own copy with Browse…';

  const SSH_CLIENT_NOT_FOUND_FALLBACK = 'ssh.exe was not found on this PC. Install the Windows OpenSSH Client to test, flash, or dump over SSH.';
  const SSH_CLIENT_INSTALL_BUSY_TEXT = 'Installing OpenSSH Client… (this can take a minute)';
  const ZADIG_FALLBACK_MESSAGE = 'Zadig was downloaded and opened. Select the fastboot device (check its VID:PID above), choose the WinUSB driver, click Install Driver, close Zadig, then press Refresh.';

  function transportName(id) {
    const found = TRANSPORTS.find(function (t) { return t.id === id; });
    return found ? found.name : 'Raw disk';
  }

  function uuuTargetName(value) {
    return UUU_TARGET_NAMES[value] || UUU_TARGET_NAMES.emmc;
  }

  function uuuTargetShort(value) {
    return UUU_TARGET_SHORT[value] || UUU_TARGET_SHORT.emmc;
  }

  function hex4(value) {
    return '0x' + (Number(value) >>> 0).toString(16).toUpperCase().padStart(4, '0');
  }

  function fastbootVidPid(device) {
    const d = device || {};
    return hex4(d.vendorId) + ':' + hex4(d.productId);
  }

  function fastbootDeviceLabel(device) {
    if (!device) return 'Fastboot device';
    const name = String(device.product || '').trim();
    return name || 'Fastboot device';
  }

  function hostLabel(host, username, port) {
    const h = String(host || '').trim() || 'host';
    const u = String(username || '').trim();
    const base = u ? u + '@' + h : h;
    const p = String(port == null ? '' : port).trim();
    return (!p || p === '22') ? base : base + ':' + p;
  }

  function sshConfigKey(st) {
    return [String(st.host).trim(), String(st.port).trim(), String(st.username).trim(), String(st.password), String(st.devicePath).trim()].join('\u0001');
  }

  function parsePort(value) {
    const text = String(value == null ? '' : value).trim();
    if (!/^\d+$/.test(text)) return null;
    const n = Number(text);
    return (n >= 1 && n <= 65535) ? n : null;
  }

  function sshConfigProblem(st) {
    if (!String(st.host).trim()) return 'Enter the host name or IP address.';
    if (parsePort(st.port) == null) return 'Enter a port between 1 and 65535.';
    if (!String(st.username).trim()) return 'Enter a username.';
    if (!String(st.devicePath).trim()) return 'Enter the device path (for example /dev/mmcblk2).';
    return '';
  }

  function sshRequestConfig(st) {
    return {
      host: String(st.host).trim(),
      port: parsePort(st.port),
      username: String(st.username).trim(),
      password: String(st.password),
      devicePath: String(st.devicePath).trim(),
    };
  }

  function loadRememberedUuuPath() {
    try {
      const value = window.localStorage.getItem(UUU_STORAGE_KEY);
      return typeof value === 'string' ? value : '';
    } catch (_) {
      return '';
    }
  }

  function rememberUuuPath(path) {
    try {
      if (path) window.localStorage.setItem(UUU_STORAGE_KEY, String(path));
    } catch (_) {
      // Storage is optional; ignore blocked or full storage.
    }
  }

  // -------------------------------------------------------------------------
  // Backend abstraction: real Tauri runtime or simulated preview
  // -------------------------------------------------------------------------

  const runtime = window.__TAURI__;
  const hasTauri = Boolean(runtime && runtime.core && typeof runtime.core.invoke === 'function');
  const previewMode = !hasTauri;

  function createRuntimeApi() {
    return {
      listDisks: function () {
        return runtime.core.invoke('list_disks');
      },
      inspectDisk: function (diskIndex) {
        return runtime.core.invoke('inspect_disk', { diskIndex: diskIndex });
      },
      probeImage: function (path) {
        return runtime.core.invoke('probe_image', { path: path });
      },
      pickImageFile: function () {
        return runtime.core.invoke('pick_image_file');
      },
      pickOutputFile: function (defaultName) {
        return runtime.core.invoke('pick_output_file', { defaultName: defaultName });
      },
      startFlash: function (request) {
        return runtime.core.invoke('start_flash', { request: request });
      },
      startDump: function (request) {
        return runtime.core.invoke('start_dump', { request: request });
      },
      pickExecutableFile: function () {
        return runtime.core.invoke('pick_executable_file');
      },
      pickBootloaderFile: function () {
        return runtime.core.invoke('pick_bootloader_file');
      },
      probeUuu: function (executablePath) {
        return runtime.core.invoke('probe_uuu', { executablePath: executablePath });
      },
      downloadUuu: function () {
        return runtime.core.invoke('download_uuu');
      },
      startUuu: function (request) {
        return runtime.core.invoke('start_uuu', { request: request });
      },
      listFastbootDevices: function () {
        return runtime.core.invoke('list_fastboot_devices');
      },
      downloadZadig: function () {
        return runtime.core.invoke('download_zadig');
      },
      probeFastbootDevice: function (deviceId) {
        return runtime.core.invoke('probe_fastboot_device', { deviceId: deviceId });
      },
      startFastbootFlash: function (request) {
        return runtime.core.invoke('start_fastboot_flash', { request: request });
      },
      sshProbe: function (request) {
        return runtime.core.invoke('ssh_probe', { request: request });
      },
      startSshFlash: function (request) {
        return runtime.core.invoke('start_ssh_flash', { request: request });
      },
      startSshDump: function (request) {
        return runtime.core.invoke('start_ssh_dump', { request: request });
      },
      checkSshClient: function () {
        return runtime.core.invoke('check_ssh_client');
      },
      installSshClient: function () {
        return runtime.core.invoke('install_ssh_client');
      },
      cancelOperation: function () {
        return runtime.core.invoke('cancel_operation');
      },
      listenProgress: function (handler) {
        if (!runtime.event || typeof runtime.event.listen !== 'function') {
          return Promise.resolve(function () {});
        }
        return runtime.event.listen('operation-progress', function (event) {
          handler(event ? event.payload : null);
        });
      },
    };
  }

  function createMockApi() {
    const wait = function (ms) {
      return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
    };

    // Preview edge cases can be forced from the URL, e.g.
    // index.html?previewSshMissing=1&previewUuuMissing=1
    const previewFlags = (function () {
      let params = null;
      try {
        params = new URLSearchParams(window.location.search || '');
      } catch (_) {
        params = null;
      }
      const on = function (name) {
        if (!params) return false;
        const value = params.get(name);
        return value === '1' || value === 'true';
      };
      return { sshMissing: on('previewSshMissing'), uuuMissing: on('previewUuuMissing') };
    })();

    const mockDisks = [
      {
        index: 1,
        path: '\\\\.\\PhysicalDrive1',
        model: 'Ultra Fit 32GB',
        vendor: 'SanDisk',
        serial: '4C530001120612116394',
        busType: 'USB',
        sizeBytes: 31_221_956_608,
        sectorSize: 512,
        isCandidate: true,
      },
      {
        index: 2,
        path: '\\\\.\\PhysicalDrive2',
        model: 'Professional 1066x 64GB',
        vendor: 'Lexar',
        serial: 'LX64G20260117A',
        busType: 'SD',
        sizeBytes: 63_864_569_856,
        sectorSize: 512,
        isCandidate: true,
      },
      {
        index: 3,
        path: '\\\\.\\PhysicalDrive3',
        model: 'eMMC 5.1 32GB',
        vendor: 'Kingston',
        serial: '0x8F3A21C4',
        busType: 'MMC',
        sizeBytes: 30_576_541_696,
        sectorSize: 512,
        isCandidate: true,
      },
      {
        index: 0,
        path: '\\\\.\\PhysicalDrive0',
        model: '990 PRO 1TB',
        vendor: 'Samsung',
        serial: 'S6Z1NJ0T812345',
        busType: 'NVMe',
        sizeBytes: 1_000_204_886_016,
        sectorSize: 512,
        isCandidate: false,
      },
    ];

    function buildLayout(fullSizeBytes, partSpecs) {
      let start = 1 * MiB;
      const partitions = partSpecs.map(function (spec, i) {
        const sizeBytes = spec.mib * MiB;
        const entry = { index: i + 1, startBytes: start, sizeBytes: sizeBytes, type: spec.type };
        start += sizeBytes;
        return entry;
      });
      return {
        fullSizeBytes: fullSizeBytes,
        trimmedSizeBytes: start,
        hasPartitionTable: true,
        partitions: partitions,
      };
    }

    const layouts = {
      1: buildLayout(31_221_956_608, [
        { mib: 256, type: 'FAT32' },
        { mib: 720, type: 'Linux' },
        { mib: 1900, type: 'Linux' },
      ]),
      2: buildLayout(63_864_569_856, [
        { mib: 64, type: 'FAT32' },
        { mib: 3584, type: 'Linux' },
      ]),
      3: {
        fullSizeBytes: 30_576_541_696,
        trimmedSizeBytes: 30_576_541_696,
        hasPartitionTable: false,
        partitions: [],
      },
    };

    const FulL_3G = 3 * GiB;
    const mockImages = [
      {
        path: 'C:\\images\\yocto-gateway-2026.04.wic.gz',
        fileName: 'yocto-gateway-2026.04.wic.gz',
        compressed: true,
        fileSizeBytes: 914_358_272,
        imageSizeBytes: FulL_3G,
        bmapPath: 'C:\\images\\yocto-gateway-2026.04.wic.bmap',
        bmapBlockSize: 4096,
        bmapBlocks: 786_432,
        bmapMappedBlocks: 368_640,
        bmapChecksumValid: true,
      },
      {
        path: 'D:\\builds\\core-image-minimal-imx8mp.wic',
        fileName: 'core-image-minimal-imx8mp.wic',
        compressed: false,
        fileSizeBytes: 2_254_857_830,
        imageSizeBytes: 2_254_857_830,
        bmapPath: null,
        bmapBlockSize: null,
        bmapBlocks: null,
        bmapMappedBlocks: null,
        bmapChecksumValid: null,
      },
      {
        path: 'C:\\images\\console-image-rpi4.img.gz',
        fileName: 'console-image-rpi4.img.gz',
        compressed: true,
        fileSizeBytes: 643_825_664,
        imageSizeBytes: 4 * GiB,
        bmapPath: 'C:\\images\\console-image-rpi4.img.bmap',
        bmapBlockSize: 4096,
        bmapBlocks: 1_048_576,
        bmapMappedBlocks: 524_288,
        bmapChecksumValid: false,
      },
    ];

    const mockUuu = {
      path: 'C:\\tools\\mfgtools\\uuu.exe',
      version: '1.5.165',
    };
    const mockUuuDownloaded = {
      found: true,
      path: 'C:\\Users\\Demo\\AppData\\Local\\YoctoDumpFlash\\uuu\\uuu.exe',
      version: 'uuu (Universal Update Utility) for nxp imx chips -- libuuu_1.5.243-0-g230f1b1',
      message: 'UUU is ready.',
    };
    const mockSshClientReady = {
      found: true,
      path: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe',
      version: 'OpenSSH_for_Windows_9.5p1, LibreSSL 3.8.2',
      message: 'Windows OpenSSH Client is available.',
    };
    const mockSshClientMissing = {
      found: false,
      path: null,
      version: null,
      message: 'ssh.exe was not found on this PC. Install the Windows OpenSSH Client to test, flash, or dump over SSH.',
    };
    const mockZadigResult = {
      path: 'C:\\Users\\Demo\\AppData\\Local\\YoctoDumpFlash\\zadig\\zadig-2.9.exe',
      launched: true,
      message: 'Zadig was downloaded and opened. Select the fastboot device, install the WinUSB driver, then press Refresh.',
    };
    let mockUuuDownloadedFlag = false;
    let mockSshInstalledFlag = false;
    const mockBootloaders = [
      'C:\\images\\flash.bin',
      'C:\\images\\imx-boot-imx8mmevk-sd.bin-flash_evk',
    ];
    const mockFastbootDevices = [
      { id: 'usb:0x0525:0xA4A5:0A1B2C3D4E5F', vendorId: 0x0525, productId: 0xA4A5, product: 'i.MX 8M Mini EVK', serial: '0A1B2C3D4E5F' },
      { id: 'usb:0x18D1:0xD00D:FB0000000002', vendorId: 0x18D1, productId: 0xD00D, product: '', serial: 'FB0000000002' },
    ];
    const mockSshPartitions = [
      { index: 1, startBytes: 2 * MiB, sizeBytes: 64 * MiB, type: 'FAT32' },
      { index: 2, startBytes: 66 * MiB, sizeBytes: 1024 * MiB, type: 'Linux' },
      { index: 3, startBytes: 1090 * MiB, sizeBytes: 2 * GiB, type: 'Linux' },
    ];
    const mockSshDeviceSize = 30_576_541_696;
    const mockSshTrimmedSize = 1090 * MiB + 2 * GiB;

    const listeners = new Set();
    let mockCancel = null;
    let pickImageCalls = 0;
    let pickBootloaderCalls = 0;

    function mockFastbootProbe(deviceId) {
      const dev = mockFastbootDevices.find(function (d) { return d.id === deviceId; }) || mockFastbootDevices[0];
      return {
        product: dev.product || 'Fastboot device',
        serial: dev.serial,
        bootloaderVersion: 'U-Boot 2024.01-imx8mp',
        protocolVersion: '0.4',
        partitions: [
          { name: 'boot', sizeBytes: 64 * MiB, type: 'raw' },
          { name: 'rootfs', sizeBytes: 1024 * MiB, type: 'raw' },
          { name: 'gpt', sizeBytes: null, type: 'GPT' },
          { name: 'mbr', sizeBytes: null, type: 'MBR' },
          { name: '0.1', sizeBytes: null, type: 'U-Boot syntax' },
        ],
      };
    }

    function mockSshProbe(request) {
      const devicePath = String(request.devicePath || '');
      const exists = /^\/dev\//.test(devicePath);
      const isBlock = exists && /^\/dev\/(mmcblk|sd|nvme|loop|disk)/.test(devicePath);
      const usable = exists && isBlock;
      const data = {
        host: String(request.host || ''),
        devicePath: devicePath,
        deviceExists: exists,
        isBlockDevice: isBlock,
        deviceSizeBytes: usable ? mockSshDeviceSize : null,
        trimmedSizeBytes: usable ? mockSshTrimmedSize : null,
        hasPartitionTable: usable,
        partitions: usable ? clone(mockSshPartitions) : [],
        kernel: 'Linux 6.6.22-imx8mp #1 SMP PREEMPT',
        warnings: [],
      };
      if (usable && !/mmcblk|sd/.test(devicePath)) {
        data.warnings.push('This block device is not an eMMC or SD card. Verify the target path before flashing.');
      }
      return data;
    }

    function emitMock(payload) {
      listeners.forEach(function (listener) {
        try {
          listener(payload);
        } catch (_) {
          // A broken listener must not break the simulation.
        }
      });
    }

    function findDisk(index) {
      const n = Number(index);
      return mockDisks.find(function (d) { return d.index === n; }) || mockDisks[0];
    }

    function layoutFor(index) {
      const disk = findDisk(index);
      if (layouts[disk.index]) return layouts[disk.index];
      return {
        fullSizeBytes: disk.sizeBytes,
        trimmedSizeBytes: disk.sizeBytes,
        hasPartitionTable: false,
        partitions: [],
      };
    }

    function findImage(path) {
      const wanted = String(path || '').toLowerCase();
      return mockImages.find(function (img) { return img.path.toLowerCase() === wanted; }) || null;
    }

    function synthesizeImage(path) {
      const fileName = basename(path) || 'image.wic';
      const compressed = /\.gz$/i.test(fileName);
      const imageSizeBytes = 2 * GiB;
      return {
        path: String(path),
        fileName: fileName,
        compressed: compressed,
        fileSizeBytes: compressed ? Math.round(imageSizeBytes * 0.36) : imageSizeBytes,
        imageSizeBytes: imageSizeBytes,
        bmapPath: null,
        bmapBlockSize: null,
        bmapBlocks: null,
        bmapMappedBlocks: null,
        bmapChecksumValid: null,
      };
    }

    // Generic simulated operation. `spec.step(t, done)` returns the phase/message
    // (and for zeroTotal specs a percent) for the current progress fraction.
    function simulate(spec) {
      return new Promise(function (resolve, reject) {
        const startedAt = Date.now();
        const perfStart = (window.performance && typeof window.performance.now === 'function') ? window.performance.now() : Date.now();
        const durationMs = spec.durationMs || 5200;
        const zeroTotal = Boolean(spec.zeroTotal);
        const total = zeroTotal ? 0 : Math.max(1, num(spec.total));
        let cancelled = false;
        let finished = false;
        let intervalId = null;
        let finishingTimer = null;

        function now() {
          const current = (window.performance && typeof window.performance.now === 'function') ? window.performance.now() : Date.now();
          return current - perfStart;
        }

        const cancel = function () { cancelled = true; };
        mockCancel = cancel;

        function cleanup() {
          if (intervalId) {
            window.clearInterval(intervalId);
            intervalId = null;
          }
          if (finishingTimer) {
            window.clearTimeout(finishingTimer);
            finishingTimer = null;
          }
          if (mockCancel === cancel) mockCancel = null;
        }

        function emit(phase, message, percent, done) {
          const value = zeroTotal ? 0 : done;
          const elapsedSec = now() / 1000;
          const bps = (!zeroTotal && elapsedSec > 0.05 && value > 0) ? value / elapsedSec : 0;
          emitMock({
            operation: spec.kind,
            done: Math.round(value),
            total: zeroTotal ? 0 : Math.round(total),
            percent: clamp(percent, 0, 100),
            phase: phase,
            message: message,
            bytesPerSec: Math.round(bps),
          });
        }

        function finish() {
          if (finished) return;
          finished = true;
          cleanup();
          if (cancelled) {
            reject('Operation cancelled');
            return;
          }
          resolve(spec.finish(Date.now() - startedAt));
        }

        emit('preparing', spec.preparingMessage || 'Preparing…', 0, 0);

        intervalId = window.setInterval(function () {
          if (cancelled) {
            cleanup();
            if (!finished) {
              finished = true;
              reject('Operation cancelled');
            }
            return;
          }

          const t = Math.min(1, now() / durationMs);
          if (zeroTotal) {
            const step = spec.step(t, 0);
            emit(step.phase, step.message, step.percent || 0, 0);
          } else {
            const done = total * t;
            const step = spec.step(t, done);
            emit(step.phase, step.message, (done / total) * 100, done);
          }

          if (t >= 1) {
            window.clearInterval(intervalId);
            intervalId = null;
            emit('finishing', spec.finishingMessage || 'Finalizing…', 100, zeroTotal ? 0 : total);
            finishingTimer = window.setTimeout(finish, 280);
          }
        }, 140);
      });
    }

    function rawFlashSpec(request) {
      const disk = findDisk(request.diskIndex);
      const image = findImage(request.imagePath) || synthesizeImage(request.imagePath);
      const total = Math.max(1, num(image.imageSizeBytes));
      return {
        kind: 'flash',
        total: total,
        durationMs: 5600,
        preparingMessage: 'Preparing image and target disk…',
        finishingMessage: 'Finalizing flash…',
        step: function (t) {
          const verify = Boolean(request.bmapPath && request.verifyChecksums);
          if (t < 0.88) return { phase: 'writing', message: 'Writing image data to PhysicalDrive' + disk.index + '…' };
          if (verify && t < 0.96) return { phase: 'verifying', message: 'Verifying mapped ranges and checksums…' };
          return { phase: 'finishing', message: 'Finalizing flash…' };
        },
        finish: function (elapsedMs) {
          const hasBmap = Boolean(request.bmapPath);
          const verify = hasBmap && Boolean(request.verifyChecksums);
          const mappedBytes = image.bmapMappedBlocks && image.bmapBlockSize
            ? num(image.bmapMappedBlocks) * num(image.bmapBlockSize)
            : 0;
          const blocks = num(image.bmapMappedBlocks);
          return {
            bytesWritten: total,
            bytesVerified: verify ? mappedBytes : 0,
            rangesVerified: verify ? Math.ceil(blocks / 16) : 0,
            checksumOk: verify ? image.bmapChecksumValid !== false : true,
            elapsedMs: elapsedMs,
            warnings: [],
          };
        },
      };
    }

    function rawDumpSpec(request) {
      const disk = findDisk(request.diskIndex);
      const layout = layoutFor(request.diskIndex);
      const canTrim = Boolean(
        layout.hasPartitionTable &&
        Array.isArray(layout.partitions) &&
        layout.partitions.length > 0 &&
        layout.trimmedSizeBytes > 0
      );
      const total = Math.max(1, request.trimToPartitions && canTrim ? layout.trimmedSizeBytes : layout.fullSizeBytes);
      return {
        kind: 'dump',
        total: total,
        durationMs: 5600,
        preparingMessage: 'Reading partition layout…',
        finishingMessage: request.compressGzip ? 'Finalizing compressed image…' : 'Finalizing image file…',
        step: function (t) {
          if (t < 0.86) return { phase: 'reading', message: 'Reading PhysicalDrive' + disk.index + '…' };
          if (t < 0.96 && request.compressGzip) return { phase: 'compressing', message: 'Compressing image with gzip…' };
          return { phase: 'finishing', message: request.compressGzip ? 'Finalizing compressed image…' : 'Finalizing image file…' };
        },
        finish: function (elapsedMs) {
          const written = request.compressGzip ? Math.round(total * 0.37) : total;
          return {
            bytesWritten: written,
            uncompressedBytes: total,
            elapsedMs: elapsedMs,
            warnings: [],
          };
        },
      };
    }

    function uuuSpec(request) {
      const image = findImage(request.imagePath) || synthesizeImage(request.imagePath);
      const imageLabel = image.fileName || basename(request.imagePath) || 'image';
      const bootLabel = basename(request.bootloaderPath) || 'bootloader';
      return {
        kind: 'flash',
        zeroTotal: true,
        durationMs: 5200,
        preparingMessage: 'Starting uuu serial download…',
        finishingMessage: 'Done.',
        step: function (t) {
          if (t < 0.14) return { phase: 'preparing', message: 'Loading bootloader ' + bootLabel + '…', percent: 0 };
          if (t < 0.5) return { phase: 'writing', message: 'Sending ' + bootLabel + ' over USB…', percent: 0 };
          if (t < 0.88) return { phase: 'writing', message: 'Writing ' + imageLabel + ' to ' + uuuTargetShort(request.target) + '…', percent: 0 };
          return { phase: 'finishing', message: 'Waiting for uuu to finish…', percent: 60 };
        },
        finish: function (elapsedMs) {
          return {
            elapsedMs: elapsedMs,
            target: request.target,
            imageName: imageLabel,
            bootloaderName: bootLabel,
            logTail: [
              'uuu (Universal Update Utility) for nxp imx chips -- lib1.5.165',
              'Success 0   1/ 1 [=================100%=================] SDP: boot -f ' + bootLabel,
              '1   1 [=================100%=================] SDPV: write -f ' + imageLabel + ' -skp1',
              'Success 0   1/ 1 [=================100%=================] Done',
            ],
            warnings: [],
          };
        },
      };
    }

    function fastbootSpec(request) {
      const image = findImage(request.imagePath) || synthesizeImage(request.imagePath);
      const total = Math.max(1, num(image.imageSizeBytes));
      const imageLabel = image.fileName || basename(request.imagePath) || 'image';
      const partition = String(request.partition || 'partition');
      return {
        kind: 'flash',
        total: total,
        durationMs: 4400,
        preparingMessage: 'Preparing fastboot session…',
        finishingMessage: request.rebootAfter ? 'Rebooting device…' : 'Finalizing partition write…',
        step: function (t) {
          if (t < 0.1) return { phase: 'preparing', message: 'Preparing fastboot session…' };
          if (t < 0.9) return { phase: 'writing', message: 'Sending ' + imageLabel + ' to partition ' + partition + '…' };
          return { phase: 'finishing', message: request.rebootAfter ? 'Rebooting device…' : 'Finalizing partition write…' };
        },
        finish: function (elapsedMs) {
          return {
            partition: partition,
            bytesWritten: total,
            elapsedMs: elapsedMs,
            warnings: [],
            rebooted: Boolean(request.rebootAfter),
          };
        },
      };
    }

    function sshFlashSpec(request) {
      const image = findImage(request.imagePath) || synthesizeImage(request.imagePath);
      const total = Math.max(1, num(image.imageSizeBytes));
      const target = hostLabel(request.host, request.username, request.port);
      return {
        kind: 'flash',
        total: total,
        durationMs: 4800,
        preparingMessage: 'Opening SSH session to ' + target + '…',
        finishingMessage: 'Closing SSH session…',
        step: function (t) {
          if (t < 0.1) return { phase: 'preparing', message: 'Opening SSH session to ' + target + '…' };
          if (t < 0.92) return { phase: 'writing', message: 'Streaming image to ' + request.devicePath + ' on ' + target + '…' };
          return { phase: 'finishing', message: 'Closing SSH session…' };
        },
        finish: function (elapsedMs) {
          return {
            bytesWritten: total,
            bytesVerified: 0,
            rangesVerified: 0,
            checksumOk: false,
            elapsedMs: elapsedMs,
            warnings: [],
          };
        },
      };
    }

    function sshDumpSpec(request) {
      const probe = mockSshProbe(request);
      const full = num(probe.deviceSizeBytes) || mockSshDeviceSize;
      const canTrim = Boolean(
        probe.hasPartitionTable &&
        Array.isArray(probe.partitions) &&
        probe.partitions.length > 0 &&
        num(probe.trimmedSizeBytes) > 0
      );
      const total = Math.max(1, request.trimToPartitions && canTrim ? num(probe.trimmedSizeBytes) : full);
      const target = hostLabel(request.host, request.username, request.port);
      return {
        kind: 'dump',
        total: total,
        durationMs: 4800,
        preparingMessage: 'Reading partition layout from ' + request.devicePath + '…',
        finishingMessage: 'Closing SSH session…',
        step: function (t) {
          if (t < 0.1) return { phase: 'preparing', message: 'Reading partition layout from ' + request.devicePath + '…' };
          if (t < 0.9) return { phase: 'reading', message: 'Reading ' + request.devicePath + ' from ' + target + '…' };
          if (t < 0.97 && request.compressGzip) return { phase: 'compressing', message: 'Compressing image with gzip…' };
          return { phase: 'finishing', message: 'Closing SSH session…' };
        },
        finish: function (elapsedMs) {
          const written = request.compressGzip ? Math.round(total * 0.36) : total;
          return {
            bytesWritten: written,
            uncompressedBytes: total,
            elapsedMs: elapsedMs,
            warnings: [],
          };
        },
      };
    }

    return {
      listDisks: function () {
        return wait(420).then(function () { return clone(mockDisks); });
      },
      inspectDisk: function (diskIndex) {
        return wait(240).then(function () { return clone(layoutFor(diskIndex)); });
      },
      probeImage: function (path) {
        return wait(360).then(function () {
          return clone(findImage(path) || synthesizeImage(path));
        });
      },
      pickImageFile: function () {
        return wait(220).then(function () {
          const picked = mockImages[pickImageCalls % mockImages.length];
          pickImageCalls += 1;
          return picked.path;
        });
      },
      pickOutputFile: function (defaultName) {
        return wait(180).then(function () {
          return 'C:\\images\\' + (basename(defaultName) || 'disk-dump.wic.gz');
        });
      },
      pickExecutableFile: function () {
        return wait(160).then(function () { return mockUuu.path; });
      },
      pickBootloaderFile: function () {
        return wait(160).then(function () {
          const picked = mockBootloaders[pickBootloaderCalls % mockBootloaders.length];
          pickBootloaderCalls += 1;
          return picked;
        });
      },
      probeUuu: function (executablePath) {
        return wait(340).then(function () {
          const requested = typeof executablePath === 'string' && executablePath.trim() ? executablePath.trim() : null;
          if (requested && /not[-_ ]?found|missing/i.test(requested)) {
            return { found: false, path: null, version: null, message: UUU_NOT_FOUND_MESSAGE };
          }
          if (requested && requested.toLowerCase() === mockUuuDownloaded.path.toLowerCase()) {
            return clone(mockUuuDownloaded);
          }
          if (!requested) {
            if (previewFlags.uuuMissing && !mockUuuDownloadedFlag) {
              return { found: false, path: null, version: null, message: UUU_NOT_FOUND_MESSAGE };
            }
            if (mockUuuDownloadedFlag) return clone(mockUuuDownloaded);
          }
          return {
            found: true,
            path: requested || mockUuu.path,
            version: mockUuu.version,
            message: 'uuu.exe found.',
          };
        });
      },
      downloadUuu: function () {
        return wait(900).then(function () {
          mockUuuDownloadedFlag = true;
          return clone(mockUuuDownloaded);
        });
      },
      startUuu: function (request) {
        return simulate(uuuSpec(request));
      },
      listFastbootDevices: function () {
        return wait(380).then(function () { return clone(mockFastbootDevices); });
      },
      downloadZadig: function () {
        return wait(800).then(function () { return clone(mockZadigResult); });
      },
      probeFastbootDevice: function (deviceId) {
        return wait(300).then(function () {
          const dev = mockFastbootDevices.find(function (d) { return d.id === deviceId; });
          if (!dev) {
            throw 'Fastboot device ' + deviceId + ' is no longer connected. Reconnect the board in fastboot mode and refresh the list.';
          }
          return clone(mockFastbootProbe(dev.id));
        });
      },
      startFastbootFlash: function (request) {
        return simulate(fastbootSpec(request));
      },
      sshProbe: function (request) {
        return wait(520).then(function () {
          if (!request || !request.host) throw 'SSH connection failed: host is required.';
          if (/fail|unreachable|offline/i.test(request.host)) {
            throw 'SSH connection to ' + request.host + ':' + request.port + ' failed: connection timed out. Check the network link and that SSH is running on the board.';
          }
          if (/denied/i.test(request.username) || request.password === 'wrong') {
            throw 'SSH authentication failed for ' + request.username + '@' + request.host + ': permission denied (password).';
          }
          return clone(mockSshProbe(request));
        });
      },
      startSshFlash: function (request) {
        return simulate(sshFlashSpec(request));
      },
      startSshDump: function (request) {
        return simulate(sshDumpSpec(request));
      },
      checkSshClient: function () {
        return wait(260).then(function () {
          if (previewFlags.sshMissing && !mockSshInstalledFlag) return clone(mockSshClientMissing);
          return clone(mockSshClientReady);
        });
      },
      installSshClient: function () {
        return wait(previewFlags.sshMissing ? 1100 : 500).then(function () {
          mockSshInstalledFlag = true;
          return clone(mockSshClientReady);
        });
      },
      startFlash: function (request) {
        return simulate(rawFlashSpec(request));
      },
      startDump: function (request) {
        return simulate(rawDumpSpec(request));
      },
      cancelOperation: function () {
        return wait(80).then(function () {
          if (mockCancel) mockCancel();
        });
      },
      listenProgress: function (handler) {
        listeners.add(handler);
        return Promise.resolve(function () { listeners.delete(handler); });
      },
    };
  }

  const api = hasTauri ? createRuntimeApi() : createMockApi();

  // -------------------------------------------------------------------------
  // DOM references and state
  // -------------------------------------------------------------------------

  const els = {
    app: document.getElementById('app'),
    previewBanner: document.getElementById('previewBanner'),
    tabFlash: document.getElementById('tab-flash'),
    tabDump: document.getElementById('tab-dump'),
    refreshBtn: document.getElementById('refreshDisksBtn'),
    viewFlash: document.getElementById('view-flash'),
    viewDump: document.getElementById('view-dump'),
    flashTransportOptions: document.getElementById('flashTransportOptions'),
    dumpTransportOptions: document.getElementById('dumpTransportOptions'),
    flashSourceBody: document.getElementById('flashSourceBody'),
    flashTargetTitle: document.getElementById('flashTargetTitle'),
    flashTargetSub: document.getElementById('flashTargetSub'),
    flashDiskList: document.getElementById('flashDiskList'),
    flashDiskCount: document.getElementById('flashDiskCount'),
    flashDiskDetail: document.getElementById('flashDiskDetail'),
    flashTargetAlt: document.getElementById('flashTargetAlt'),
    dumpTargetTitle: document.getElementById('dumpTargetTitle'),
    dumpTargetSub: document.getElementById('dumpTargetSub'),
    dumpTargetAlt: document.getElementById('dumpTargetAlt'),
    flashOptionsBody: document.getElementById('flashOptionsBody'),
    flashActionZone: document.getElementById('flashActionZone'),
    dumpOutputPath: document.getElementById('dumpOutputPath'),
    dumpOutputHint: document.getElementById('dumpOutputHint'),
    browseOutputBtn: document.getElementById('browseOutputBtn'),
    dumpDiskList: document.getElementById('dumpDiskList'),
    dumpDiskCount: document.getElementById('dumpDiskCount'),
    dumpDiskDetail: document.getElementById('dumpDiskDetail'),
    dumpOptionsBody: document.getElementById('dumpOptionsBody'),
    dumpActionZone: document.getElementById('dumpActionZone'),
    statusIndicator: document.getElementById('statusIndicator'),
    statusText: document.getElementById('statusText'),
    toastRoot: document.getElementById('toastRoot'),
    modalRoot: document.getElementById('modalRoot'),
    operationLayer: document.getElementById('operationLayer'),
  };

  function idleInspect() {
    return { index: null, diskKey: null, status: 'idle', data: null, error: null };
  }

  function emptyProgress() {
    return { done: 0, total: 0, percent: 0, phase: 'preparing', message: '', bytesPerSec: 0 };
  }

  function idleOperation() {
    return {
      id: 0,
      status: 'idle',
      kind: null,
      transport: 'raw',
      context: null,
      secret: '',
      progress: emptyProgress(),
      result: null,
      error: null,
      errorIsCancel: false,
      cancelRequested: false,
      startedAt: 0,
      timer: null,
    };
  }

  function newSshState() {
    return {
      host: '',
      port: '22',
      username: 'root',
      password: '',
      devicePath: '/dev/mmcblk2',
      showPassword: false,
      probeToken: 0,
      probe: { status: 'idle', key: null, data: null, error: null },
    };
  }

  function newUuuState() {
    const remembered = loadRememberedUuuPath();
    return {
      executablePath: remembered,
      target: 'emmc',
      bootloaderPath: '',
      pickingExec: false,
      pickingBootloader: false,
      autoProbed: false,
      downloading: false,
      downloadError: null,
      probeToken: 0,
      probe: {
        status: 'idle',
        found: false,
        path: null,
        version: null,
        message: '',
        error: null,
        forPath: remembered.trim() || null,
      },
    };
  }

  function newFastbootState() {
    return {
      devices: [],
      listStatus: 'idle',
      listError: null,
      listToken: 0,
      selectedId: null,
      probeToken: 0,
      probe: { status: 'idle', deviceId: null, data: null, error: null },
      partition: '',
      rebootAfter: true,
      zadig: { status: 'idle', path: null, launched: false, message: '', error: null },
      zadigToken: 0,
    };
  }

  function newSshClientState() {
    return { status: 'checking', info: null, error: null, errorKind: null, pending: false, token: 0 };
  }

  const state = {
    view: 'flash',
    flashTransport: 'raw',
    dumpTransport: 'raw',
    disks: [],
    disksLoading: false,
    diskError: null,
    disksToken: 0,
    selectedDiskIndex: null,
    inspect: idleInspect(),
    inspectToken: 0,
    image: { status: 'empty', path: null, data: null, error: null },
    imageToken: 0,
    pickingImage: false,
    pendingFocusDiskIndex: null,
    verifyChecksums: true,
    compressGzip: true,
    trimToPartitions: true,
    outputPath: '',
    outputTouched: false,
    browsingOutput: false,
    confirm: null,
    operation: idleOperation(),
    preview: previewMode,
    uuu: newUuuState(),
    fastboot: newFastbootState(),
    sshFlash: newSshState(),
    sshDump: newSshState(),
    sshClient: newSshClientState(),
  };

  let operationSeq = 0;
  let lastFocusBeforeLayer = null;
  let toasts = [];
  let toastSeq = 0;
  const toastTimers = new Map();

  // -------------------------------------------------------------------------
  // Small selectors
  // -------------------------------------------------------------------------

  function getSelectedDisk() {
    if (state.selectedDiskIndex == null) return null;
    return state.disks.find(function (d) {
      return d.index === state.selectedDiskIndex && d.isCandidate;
    }) || null;
  }

  function orderedDisks() {
    const candidates = state.disks.filter(function (d) { return d.isCandidate; });
    const locked = state.disks.filter(function (d) { return !d.isCandidate; });
    return candidates.concat(locked);
  }

  function inspectMatchesSelection() {
    const disk = getSelectedDisk();
    return Boolean(disk && state.inspect.index === disk.index && state.inspect.diskKey === diskSignature(disk));
  }

  function getInspectedData() {
    if (!inspectMatchesSelection() || state.inspect.status !== 'ready') return null;
    return state.inspect.data;
  }

  function sshScopeState(scope) {
    return scope === 'dump' ? state.sshDump : state.sshFlash;
  }

  function sshExtrasId(scope) {
    return scope === 'dump' ? 'sshDumpExtras' : 'sshFlashExtras';
  }

  function sshPasswordId(scope) {
    return scope === 'dump' ? 'sshDumpPassword' : 'sshFlashPassword';
  }

  function sshClientSlotId(scope) {
    return scope === 'dump' ? 'sshClientDump' : 'sshClientFlash';
  }

  function sshTestNoteId(scope) {
    return scope === 'dump' ? 'sshDumpTestNote' : 'sshFlashTestNote';
  }

  function sshTestNoteText() {
    return sshClientReady()
      ? 'Press Enter in any field to test. Any change requires a new test.'
      : 'The OpenSSH Client is required to test and use this connection.';
  }

  function sshClientReady() {
    return state.sshClient.status === 'ready';
  }

  function sshClientHint() {
    const status = state.sshClient.status;
    if (status === 'missing') return 'Install the OpenSSH Client to continue.';
    if (status === 'installing') return 'Installing the OpenSSH Client…';
    if (status === 'error') return 'The OpenSSH Client is unavailable. Retry the check in the SSH panel.';
    return 'Checking for the Windows OpenSSH Client…';
  }

  // Ready SSH probe for a view; null when stale, idle, testing, failed, or missing the device.
  function sshProbeData(scope) {
    const st = sshScopeState(scope);
    const p = st.probe;
    if (p.status !== 'ready' || !p.data) return null;
    if (p.key !== sshConfigKey(st)) return null;
    return p.data;
  }

  function sshDumpCanTrim() {
    const data = sshProbeData('dump');
    if (!data || !data.deviceExists) return false;
    return Boolean(data.hasPartitionTable && num(data.trimmedSizeBytes) > 0);
  }

  function trimCapability() {
    if (state.dumpTransport === 'ssh') return sshDumpCanTrim();
    const data = getInspectedData();
    if (!data) return false;
    return Boolean(
      data.hasPartitionTable &&
      Array.isArray(data.partitions) &&
      data.partitions.length > 0 &&
      num(data.trimmedSizeBytes) > 0
    );
  }

  function isTrimEffective() {
    return Boolean(state.trimToPartitions && trimCapability());
  }

  function isBusy() {
    return state.operation.status === 'running' || state.operation.status === 'cancelling';
  }

  function canDismissOperation() {
    return state.operation.status === 'done' || state.operation.status === 'error' || state.operation.status === 'cancelled';
  }

  function lastPartition(data) {
    if (!data || !Array.isArray(data.partitions) || data.partitions.length === 0) return null;
    return data.partitions[data.partitions.length - 1];
  }

  // -------------------------------------------------------------------------
  // Output path helpers
  // -------------------------------------------------------------------------

  function suggestedOutputName() {
    let base;
    if (state.dumpTransport === 'ssh') {
      const device = basename(state.sshDump.devicePath.trim());
      base = (device || 'device') + '-dump';
    } else {
      const disk = getSelectedDisk();
      base = disk ? 'disk-' + disk.index + '-dump' : 'disk-dump';
    }
    return base + (state.compressGzip ? '.wic.gz' : '.wic');
  }

  function syncDefaultOutput() {
    if (!state.outputTouched || !state.outputPath.trim()) {
      state.outputTouched = false;
      state.outputPath = suggestedOutputName();
    }
  }

  // -------------------------------------------------------------------------
  // Rendering: header, status, layers
  // -------------------------------------------------------------------------

  function renderHeader() {
    const busy = isBusy();
    const tabs = [
      { el: els.tabFlash, view: 'flash' },
      { el: els.tabDump, view: 'dump' },
    ];
    tabs.forEach(function (tab) {
      const selected = state.view === tab.view;
      tab.el.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.el.tabIndex = selected ? 0 : -1;
      tab.el.disabled = busy;
    });
    els.viewFlash.hidden = state.view !== 'flash';
    els.viewDump.hidden = state.view !== 'dump';

    els.refreshBtn.disabled = busy || state.disksLoading;
    els.refreshBtn.classList.toggle('is-loading', state.disksLoading);
    els.refreshBtn.setAttribute('aria-busy', state.disksLoading ? 'true' : 'false');
  }

  function renderStatus() {
    const o = state.operation;
    let text = 'Ready';
    let tone = '';

    if (isBusy()) {
      tone = 'is-busy';
      text = o.status === 'cancelling'
        ? 'Cancelling operation…'
        : (o.kind === 'flash' ? 'Flashing image…' : 'Dumping disk…');
    } else if (o.status === 'done') {
      tone = 'is-ok';
      text = o.kind === 'flash' ? 'Flash complete' : 'Dump complete';
    } else if (o.status === 'error') {
      tone = 'is-error';
      text = o.kind === 'flash' ? 'Flash failed' : 'Dump failed';
    } else if (o.status === 'cancelled') {
      tone = 'is-warn';
      text = 'Operation cancelled';
    } else if (state.disksLoading) {
      tone = 'is-busy';
      text = 'Scanning disks…';
    } else if (state.diskError) {
      tone = 'is-error';
      text = 'Disk scan failed';
    } else {
      const disk = getSelectedDisk();
      if (state.view === 'flash' && state.flashTransport !== 'raw') {
        text = transportName(state.flashTransport) + ' selected';
      } else if (state.view === 'dump' && state.dumpTransport === 'ssh') {
        text = 'SSH dump selected';
      } else if (disk) text = diskTitle(disk) + ' selected';
      else if (state.disks.length > 0) text = 'Ready — select a disk';
    }

    els.statusText.textContent = text;
    els.statusIndicator.className = 'status-dot' + (tone ? ' ' + tone : '');
  }

  function syncLayers() {
    const confirmOpen = Boolean(state.confirm);
    const opOpen = state.operation.status !== 'idle';
    els.modalRoot.hidden = !confirmOpen;
    els.operationLayer.hidden = !opOpen;

    const anyOpen = confirmOpen || opOpen;
    els.app.inert = anyOpen;
    document.body.classList.toggle('has-layer', anyOpen);
  }

  // -------------------------------------------------------------------------
  // Rendering: connection transport selector (shared by Flash and Dump views)
  // -------------------------------------------------------------------------

  function transportOptionHTML(view, t, selected, blocked, busy) {
    const disabled = busy || blocked;
    const title = blocked
      ? t.name + ' is available for flashing only. Use Raw disk or SSH to dump a device.'
      : t.name + ' — ' + t.hint;
    return '<button type="button" class="transport-option" role="radio" aria-checked="' + (selected ? 'true' : 'false') + '"' +
      ' data-action="set-transport" data-view="' + esc(view) + '" data-transport="' + esc(t.id) + '"' +
      ' tabindex="' + (selected && !disabled ? '0' : '-1') + '"' +
      (disabled ? ' disabled aria-disabled="true"' : '') +
      ' title="' + esc(title) + '">' +
      '<span class="transport-icon" aria-hidden="true">' + icon(t.icon, 15) + '</span>' +
      '<span class="transport-text">' +
        '<span class="transport-name-line"><span class="transport-name">' + esc(t.name) + '</span>' +
        (blocked ? '<span class="transport-badge">flash only</span>' : '') + '</span>' +
        '<span class="transport-hint">' + esc(t.hint) + '</span>' +
      '</span>' +
    '</button>';
  }

  function focusTransportOption(view, id) {
    const btn = document.querySelector('button.transport-option[data-view="' + view + '"][data-transport="' + id + '"]');
    if (btn && !btn.disabled) {
      try {
        btn.focus({ preventScroll: true });
      } catch (_) {
        btn.focus();
      }
    }
  }

  function refocusSelector(selector) {
    const el = document.querySelector(selector);
    if (el && !el.disabled) {
      try {
        el.focus({ preventScroll: true });
      } catch (_) {
        el.focus();
      }
    }
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(String(value));
    return String(value).replace(/["\\]/g, '\\$&');
  }

  function renderTransportBars() {
    const busy = isBusy();
    const active = document.activeElement;
    const wasTransport = Boolean(active && active.classList && active.classList.contains('transport-option'));
    const activeView = wasTransport ? active.dataset.view : null;
    const activeId = wasTransport ? active.dataset.transport : null;

    els.flashTransportOptions.innerHTML = TRANSPORTS.map(function (t) {
      return transportOptionHTML('flash', t, state.flashTransport === t.id, false, busy);
    }).join('');
    els.dumpTransportOptions.innerHTML = TRANSPORTS.map(function (t) {
      const blocked = t.id !== 'raw' && t.id !== 'ssh';
      return transportOptionHTML('dump', t, state.dumpTransport === t.id, blocked, busy);
    }).join('');

    if (activeView && activeId) {
      const selector = 'button.transport-option[data-view="' + activeView + '"][data-transport="' + activeId + '"]';
      const btn = document.querySelector(selector);
      if (btn && !btn.disabled) {
        try {
          btn.focus({ preventScroll: true });
        } catch (_) {
          btn.focus();
        }
      }
    }
  }

  function renderAll(options) {
    const keepOperation = Boolean(options && options.keepOperation);
    renderHeader();
    renderTransportBars();
    renderFlashSource();
    renderDumpOutput();
    renderDiskLists();
    renderFlashTarget();
    renderDumpTarget();
    renderFlashOptions();
    renderDumpOptions();
    if (!state.confirm) renderConfirm();
    if (!(keepOperation && state.operation.status !== 'idle')) renderOperation();
    renderStatus();
    syncLayers();
  }

  // Lightweight re-render for input changes: keeps the target form DOM (and focus) intact.
  function renderDerived() {
    renderFlashOptions();
    renderDumpOptions();
    renderDumpOutput();
    renderStatus();
  }

  // Replace the target-alt content and start from the top of the card.
  function setAltHTML(alt, html) {
    alt.innerHTML = html;
    alt.scrollTop = 0;
  }

  // Scroll the target card's inner scroller just enough to show a probe result.
  function revealElement(el) {
    if (!el) return;
    const scroller = el.closest('.target-alt');
    if (!scroller) return;
    const box = el.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    if (view.height <= 0) return;
    if (box.bottom > view.bottom) scroller.scrollTop += (box.bottom - view.bottom) + 10;
    else if (box.top < view.top) scroller.scrollTop -= (view.top - box.top) + 10;
  }

  // -------------------------------------------------------------------------
  // Rendering: flash source (image drop zone + metadata)
  // -------------------------------------------------------------------------

  function bmapStripHTML(info, status) {
    if (status === 'probing') {
      return '<div class="bmap-strip"><span class="skeleton skeleton-dot"></span><div class="bmap-text"><span class="skeleton skeleton-line"></span></div></div>';
    }
    if (state.flashTransport !== 'raw') {
      return '<div class="bmap-strip"><span class="bmap-icon">' + icon('info', 15) + '</span><div class="bmap-text"><span class="bmap-title">No .bmap for ' + esc(transportName(state.flashTransport)) + '</span><span class="bmap-sub">.bmap is only used by the Raw disk transport</span></div></div>';
    }
    if (status !== 'ready' || !info) {
      return '<div class="bmap-strip"><span class="bmap-icon">' + icon('minus', 15) + '</span><div class="bmap-text"><span class="bmap-title">No .bmap sidecar</span><span class="bmap-sub">Checksum verification unavailable</span></div></div>';
    }
    if (!info.bmapPath) {
      return '<div class="bmap-strip"><span class="bmap-icon">' + icon('minus', 15) + '</span><div class="bmap-text"><span class="bmap-title">No .bmap sidecar</span><span class="bmap-sub">Checksum verification unavailable</span></div></div>';
    }

    const mapped = bmapMappedBytes(info);
    const detailParts = [];
    if (mapped > 0) detailParts.push('Mapped ' + formatBytes(mapped));
    if (info.bmapMappedBlocks != null) detailParts.push(formatCount(info.bmapMappedBlocks) + ' blocks');
    const detail = detailParts.join(' · ');

    if (info.bmapChecksumValid === true) {
      return '<div class="bmap-strip is-ok" title="' + esc(info.bmapPath) + '"><span class="bmap-icon">' + icon('checkCircle', 16) + '</span><div class="bmap-text"><span class="bmap-title">BMAP · checksum OK</span><span class="bmap-sub">' + esc(detail || 'Mapped ranges will be verified') + '</span></div></div>';
    }
    if (info.bmapChecksumValid === false) {
      return '<div class="bmap-strip is-danger" title="' + esc(info.bmapPath) + '"><span class="bmap-icon">' + icon('warning', 16) + '</span><div class="bmap-text"><span class="bmap-title">BMAP · checksum mismatch</span><span class="bmap-sub">' + esc(detail ? detail + ' · verification will fail' : 'The .bmap checksum is invalid') + '</span></div></div>';
    }
    return '<div class="bmap-strip is-warn" title="' + esc(info.bmapPath) + '"><span class="bmap-icon">' + icon('info', 16) + '</span><div class="bmap-text"><span class="bmap-title">BMAP present</span><span class="bmap-sub">' + esc(detail || 'Checksum not validated at load time') + '</span></div></div>';
  }

  function imageMetaHTML() {
    const img = state.image;
    if (img.status === 'probing') {
      return '<div class="image-meta">' +
        '<div class="meta-grid">' +
          '<div class="stat-tile"><span class="stat-label">Format</span><span class="stat-value"><span class="skeleton skeleton-line" style="width:48px"></span></span></div>' +
          '<div class="stat-tile"><span class="stat-label">Image size</span><span class="stat-value"><span class="skeleton skeleton-line" style="width:66px"></span></span></div>' +
          '<div class="stat-tile"><span class="stat-label">File size</span><span class="stat-value"><span class="skeleton skeleton-line" style="width:56px"></span></span></div>' +
        '</div>' +
        bmapStripHTML(null, 'probing') +
      '</div>';
    }

    const ready = img.status === 'ready' && img.data;
    const info = ready ? img.data : null;
    const format = ready
      ? (info.compressed ? '<span class="format-badge is-gzip">GZIP</span>' : '<span class="format-badge">RAW</span>')
      : '<span class="stat-value is-empty">—</span>';
    const imageSize = ready
      ? '<span title="' + esc(formatCount(info.imageSizeBytes) + ' bytes') + '">' + esc(formatBytes(info.imageSizeBytes)) + '</span>'
      : '<span class="stat-value is-empty">—</span>';
    const fileSize = ready
      ? '<span title="' + esc(formatCount(info.fileSizeBytes) + ' bytes') + '">' + esc(formatBytes(info.fileSizeBytes)) + '</span>'
      : '<span class="stat-value is-empty">—</span>';

    return '<div class="image-meta">' +
      '<div class="meta-grid">' +
        '<div class="stat-tile"><span class="stat-label">Format</span><span class="stat-value">' + format + '</span></div>' +
        '<div class="stat-tile"><span class="stat-label">Image size</span><span class="stat-value">' + imageSize + '</span></div>' +
        '<div class="stat-tile"><span class="stat-label">File size</span><span class="stat-value">' + fileSize + '</span></div>' +
      '</div>' +
      bmapStripHTML(info, ready ? 'ready' : 'empty') +
    '</div>';
  }

  function dropzoneHTML() {
    const img = state.image;

    if (img.status === 'empty') {
      return '<div class="dropzone" data-action="choose-image" data-dropzone title="Drop an image here or click to choose a file">' +
        '<div class="drop-icon">' + icon('image', 22) + '</div>' +
        '<div class="drop-copy"><span class="drop-title">Drop image here</span><span class="drop-sub">or pick a file from disk</span></div>' +
        '<button type="button" class="btn btn-secondary btn-small choose-btn" data-action="choose-image">Choose image</button>' +
      '</div>';
    }

    if (img.status === 'probing') {
      return '<div class="dropzone is-busy" data-dropzone aria-busy="true">' +
        '<div class="drop-icon"><span class="spinner" aria-hidden="true"></span></div>' +
        '<div class="drop-copy"><span class="drop-title">Inspecting image…</span><span class="drop-sub" title="' + esc(img.path) + '">' + esc(basename(img.path)) + '</span></div>' +
      '</div>';
    }

    if (img.status === 'error') {
      return '<div class="dropzone is-error" data-action="choose-image" data-dropzone title="Choose another image">' +
        '<div class="drop-icon">' + icon('alertCircle', 22) + '</div>' +
        '<div class="file-info"><span class="file-name" title="' + esc(basename(img.path)) + '">' + esc(basename(img.path)) + '</span><span class="file-path">Could not read this image</span></div>' +
        '<div class="file-actions">' +
          '<button type="button" class="btn btn-secondary btn-small" data-action="choose-image">Choose image</button>' +
          '<button type="button" class="icon-btn" data-action="clear-image" aria-label="Clear image" title="Clear image">' + icon('x', 15) + '</button>' +
        '</div>' +
      '</div>';
    }

    const info = img.data;
    const name = imageName(info);
    return '<div class="dropzone has-file" data-action="choose-image" data-dropzone title="Drop another image here or click to replace">' +
      '<div class="file-mark">' + icon('image', 22) + '</div>' +
      '<div class="file-info"><span class="file-name" title="' + esc(name) + '">' + esc(name) + '</span><span class="file-path" title="' + esc(info.path) + '">' + esc(info.path) + '</span></div>' +
      '<div class="file-actions">' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="choose-image">Replace</button>' +
        '<button type="button" class="icon-btn" data-action="clear-image" aria-label="Clear selected image" title="Clear image">' + icon('x', 15) + '</button>' +
      '</div>' +
    '</div>';
  }

  function renderFlashSource() {
    let errorHTML = '';
    if (state.image.status === 'error' && state.image.error) {
      errorHTML = '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>Image inspection failed</strong>' + esc(state.image.error) + '</div></div>';
    }
    els.flashSourceBody.innerHTML = '<div class="source-grid">' + dropzoneHTML() + imageMetaHTML() + '</div>' + errorHTML;
  }

  // -------------------------------------------------------------------------
  // Rendering: dump output
  // -------------------------------------------------------------------------

  function renderDumpOutput() {
    const input = els.dumpOutputPath;
    if (input.value !== state.outputPath) input.value = state.outputPath;

    const sshMode = state.dumpTransport === 'ssh';
    const sourceLabel = sshMode ? 'SSH device path' : 'selected disk';
    let hint;
    if (!state.outputPath.trim()) {
      hint = 'Enter a file name, or choose a folder with <strong>Browse…</strong>.';
    } else if (state.outputTouched) {
      hint = 'Custom output path. The file name and extension are kept exactly as entered.';
    } else {
      hint = 'Default name follows the ' + sourceLabel + ' and compression setting. Use <strong>Browse…</strong> to choose a folder, or type a path.';
    }
    els.dumpOutputHint.innerHTML = hint;
    els.browseOutputBtn.disabled = isBusy() || state.browsingOutput;
  }

  // -------------------------------------------------------------------------
  // Rendering: disks (list, empty states, details)
  // -------------------------------------------------------------------------

  function diskRowHTML(disk, selected, roving) {
    const candidate = Boolean(disk.isCandidate);
    const title = diskTitle(disk);
    const drive = physicalDriveLabel(disk);
    const bus = busLabel(disk.busType);
    const busClass = 'bus-' + busSlug(disk.busType);
    const serial = String(disk.serial || '').trim();
    const sizeText = formatBytes(disk.sizeBytes);
    const sizeTitle = formatCount(disk.sizeBytes) + ' bytes';

    const attrs = candidate
      ? 'tabindex="' + (roving ? '0' : '-1') + '" data-action="select-disk" data-disk-index="' + esc(disk.index) + '"'
      : 'disabled aria-disabled="true"';
    const rowTitle = candidate ? 'Select ' + title : 'System and fixed disks cannot be selected';

    return '<button type="button" class="disk-row' + (selected ? ' is-selected' : '') + '" role="radio" aria-checked="' + (selected ? 'true' : 'false') + '" ' + attrs + ' title="' + esc(rowTitle) + '">' +
      '<span class="radio-mark" aria-hidden="true"></span>' +
      '<span class="disk-main">' +
        '<span class="disk-title-line">' +
          '<span class="disk-model">' + esc(title) + '</span>' +
          '<span class="bus-badge ' + esc(busClass) + '">' + esc(bus) + '</span>' +
          (candidate ? '' : '<span class="system-tag">System / fixed disk</span>') +
        '</span>' +
        '<span class="disk-subline">' +
          '<span class="mono" title="' + esc(disk.path || drive) + '">' + esc(drive) + '</span>' +
          (serial ? '<span class="sep">·</span><span class="serial" title="' + esc('Serial: ' + serial) + '">SN ' + esc(serial) + '</span>' : '') +
        '</span>' +
      '</span>' +
      '<span class="disk-size" title="' + esc(sizeTitle) + '">' + esc(sizeText) + '</span>' +
    '</button>';
  }

  function skeletonRowsHTML() {
    let html = '';
    for (let i = 0; i < 3; i += 1) {
      html += '<div class="disk-row skeleton-row" aria-hidden="true">' +
        '<span class="skeleton skeleton-circle"></span>' +
        '<span class="disk-main"><span class="skeleton skeleton-line"></span><span class="skeleton skeleton-line line-short"></span></span>' +
        '<span class="skeleton skeleton-line" style="width:56px;flex:0 0 56px"></span>' +
      '</div>';
    }
    return html;
  }

  function emptyListHTML(kind) {
    if (kind === 'error') {
      return '<div class="empty-state" role="alert">' +
        '<div class="empty-art is-error">' + icon('alertCircle', 26) + '</div>' +
        '<div class="empty-title">Could not list disks</div>' +
        '<p class="empty-text">' + esc(state.diskError || 'The disk scan failed.') + '</p>' +
        '<div class="empty-actions"><button type="button" class="btn btn-secondary btn-small" data-action="refresh-disks">' + icon('refresh', 13) + '<span>Try again</span></button></div>' +
      '</div>';
    }
    return '<div class="empty-state">' +
      '<div class="empty-art">' + icon('drive', 26) + '</div>' +
      '<div class="empty-title">No disks detected</div>' +
      '<p class="empty-text">Connect a board in <strong>U-Boot UMS mode</strong> or insert a microSD card, then refresh. Administrator rights are required to enumerate physical disks.</p>' +
      '<div class="empty-actions"><button type="button" class="btn btn-secondary btn-small" data-action="refresh-disks">' + icon('refresh', 13) + '<span>Refresh disks</span></button></div>' +
    '</div>';
  }

  function renderDiskLists() {
    const candidates = state.disks.filter(function (d) { return d.isCandidate; });
    const hasSelection = candidates.some(function (d) { return d.index === state.selectedDiskIndex; });
    const rovingIndex = hasSelection ? state.selectedDiskIndex : (candidates[0] ? candidates[0].index : null);

    let listHTML = '';
    if (state.disksLoading && state.disks.length === 0) {
      listHTML = skeletonRowsHTML();
    } else if (state.diskError && state.disks.length === 0) {
      listHTML = emptyListHTML('error');
    } else if (state.disks.length === 0) {
      listHTML = emptyListHTML('empty');
    } else {
      if (candidates.length === 0) {
        listHTML += '<div class="list-note">' + icon('warning', 14) + '<span>No removable disks detected. Only system and fixed disks are present; connect a USB, SD, or MMC device and refresh.</span></div>';
      }
      if (state.diskError) {
        listHTML += '<div class="list-note">' + icon('warning', 14) + '<span>Refresh failed: ' + esc(state.diskError) + ' Showing the last known disk list.</span></div>';
      }
      listHTML += orderedDisks().map(function (disk) {
        return diskRowHTML(disk, disk.index === state.selectedDiskIndex, disk.index === rovingIndex);
      }).join('');
    }

    let countText;
    if (state.disksLoading) countText = 'Scanning…';
    else if (state.diskError && state.disks.length === 0) countText = 'Unavailable';
    else if (state.disks.length === 0) countText = '0 found';
    else countText = candidates.length + ' selectable';

    [els.flashDiskList, els.dumpDiskList].forEach(function (list) {
      list.innerHTML = listHTML;
      list.setAttribute('aria-busy', state.disksLoading ? 'true' : 'false');
    });
    els.flashDiskCount.textContent = countText;
    els.dumpDiskCount.textContent = countText;

    renderDiskDetail(els.flashDiskDetail, 'flash');
    renderDiskDetail(els.dumpDiskDetail, 'dump');

    if (state.pendingFocusDiskIndex != null) {
      const pending = state.pendingFocusDiskIndex;
      state.pendingFocusDiskIndex = null;
      const activeList = state.view === 'flash' ? els.flashDiskList : els.dumpDiskList;
      const row = activeList.querySelector('button[data-disk-index="' + Number(pending) + '"]');
      if (row && !row.disabled) {
        try {
          row.focus({ preventScroll: false });
        } catch (_) {
          row.focus();
        }
      }
    }
  }

  function partChipHTML(part) {
    const type = String(part.type || 'Unknown');
    const kind = partKind(type);
    const label = 'p' + part.index + ' ' + type + ' ' + formatBytes(part.sizeBytes);
    return '<span class="part-chip part-' + kind + '" title="' + esc(label + ' · starts at ' + formatBytes(part.startBytes)) + '">' +
      '<span class="part-num">p' + esc(part.index) + '</span>' +
      '<span class="part-type">' + esc(type) + '</span>' +
      '<span class="part-size">' + esc(formatBytes(part.sizeBytes)) + '</span>' +
    '</span>';
  }

  function detailEmptyHTML(message) {
    return '<div class="detail-empty">' + icon('info', 15) + '<span>' + esc(message) + '</span></div>';
  }

  function diskDetailHTML(mode) {
    const disk = getSelectedDisk();
    if (!disk) {
      if (state.disksLoading) {
        return '<div class="detail-loading"><span class="spinner" aria-hidden="true"></span><span>Scanning disks…</span></div>';
      }
      const anyCandidate = state.disks.some(function (d) { return d.isCandidate; });
      if (!anyCandidate && state.disks.length > 0) {
        return detailEmptyHTML('No removable disks are available. Connect a device and refresh to inspect its partition layout.');
      }
      return detailEmptyHTML('Select a candidate disk to inspect its partition layout.');
    }

    if (!inspectMatchesSelection()) {
      return '<div class="detail-loading"><span class="spinner" aria-hidden="true"></span><span>Reading partition table from ' + esc(physicalDriveLabel(disk)) + '…</span></div>';
    }

    if (state.inspect.status === 'loading' || state.inspect.status === 'idle') {
      return '<div class="detail-loading"><span class="spinner" aria-hidden="true"></span><span>Reading partition table from ' + esc(physicalDriveLabel(disk)) + '…</span></div>';
    }

    if (state.inspect.status === 'error') {
      return '<div class="detail-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="detail-error-body">Could not inspect this disk: ' + esc(state.inspect.error || 'unknown error') + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="retry-inspect">Retry</button>' +
      '</div>';
    }

    const data = state.inspect.data;
    if (!data) return detailEmptyHTML('No partition information is available for this disk.');

    const full = num(data.fullSizeBytes) || num(disk.sizeBytes);
    const trimmed = num(data.trimmedSizeBytes);
    const hasTable = Boolean(data.hasPartitionTable);
    const parts = Array.isArray(data.partitions) ? data.partitions : [];
    const hasParts = parts.length > 0;

    let meta;
    if (mode === 'dump') {
      meta = hasTable && hasParts && trimmed > 0
        ? 'Full disk <strong>' + esc(formatBytes(full)) + '</strong> · Trimmed <strong>' + esc(formatBytes(trimmed)) + '</strong>'
        : 'Full disk <strong>' + esc(formatBytes(full)) + '</strong>';
    } else {
      meta = 'Full disk <strong>' + esc(formatBytes(full)) + '</strong> · ' + esc(num(disk.sectorSize) || 512) + ' B sectors';
    }

    let html = '<div class="detail-head">' +
      '<span class="eyebrow">Partition layout</span>' +
      '<span class="detail-meta">' + meta + '</span>' +
    '</div>';

    if (hasTable && hasParts) {
      html += '<div class="partition-chips">' + parts.map(partChipHTML).join('') + '</div>';
    }

    if (mode === 'dump') {
      const last = lastPartition(data);
      if (hasTable && hasParts && trimmed > 0) {
        if (isTrimEffective()) {
          html += '<div class="detail-note is-info">' + icon('info', 14) + '<span><strong>Dump stops at ' + esc(formatBytes(trimmed)) + '</strong>, the end of partition p' + esc(last ? last.index : parts.length) + '. This reproduces a wic-like image.</span></div>';
        } else {
          html += '<div class="detail-note">' + icon('info', 14) + '<span><strong>Trim is off.</strong> The full disk (' + esc(formatBytes(full)) + ') will be read instead of stopping at ' + esc(formatBytes(trimmed)) + '.</span></div>';
        }
      } else if (hasTable && hasParts) {
        html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>Trimmed size unavailable.</strong> Trim is disabled and the full disk (' + esc(formatBytes(full)) + ') will be read.</span></div>';
      } else if (hasTable) {
        html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>No partitions found.</strong> Trim is unavailable; the full disk (' + esc(formatBytes(full)) + ') will be read.</span></div>';
      } else {
        html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>No partition table detected.</strong> Trim is unavailable — the full disk (' + esc(formatBytes(full)) + ') will be read.</span></div>';
      }
    } else if (!hasTable) {
      html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>No partition table detected.</strong> The image will be written as-is; make sure this is the intended target.</span></div>';
    } else if (!hasParts) {
      html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>No partitions found.</strong> The disk has a partition table but no readable partitions.</span></div>';
    }

    return html;
  }

  function renderDiskDetail(container, mode) {
    container.innerHTML = diskDetailHTML(mode);
  }

  // -------------------------------------------------------------------------
  // Rendering: transport target sections (UUU, Fastboot, SSH)
  // -------------------------------------------------------------------------

  function renderFlashTarget() {
    const t = state.flashTransport;
    const alt = els.flashTargetAlt;
    const rawMode = t === 'raw';
    els.flashDiskList.hidden = !rawMode;
    els.flashDiskDetail.hidden = !rawMode;
    alt.hidden = rawMode;
    els.flashDiskCount.hidden = false;

    if (rawMode) {
      els.flashTargetTitle.textContent = 'Target disk';
      els.flashTargetSub.textContent = 'Only removable and external disks are selectable.';
      setAltHTML(alt, '');
      return;
    }

    if (t === 'uuu') {
      els.flashTargetTitle.textContent = 'UUU target';
      els.flashTargetSub.textContent = 'Write over USB serial download with NXP mfgtools uuu.';
      els.flashDiskCount.hidden = true;
      setAltHTML(alt, uuuTargetHTML());
    } else if (t === 'fastboot') {
      const st = state.fastboot;
      els.flashTargetTitle.textContent = 'Fastboot target';
      els.flashTargetSub.textContent = 'Write the image to one partition of a USB fastboot device.';
      els.flashDiskCount.textContent = st.listStatus === 'loading'
        ? 'Scanning…'
        : (st.listStatus === 'error' && st.devices.length === 0 ? 'Unavailable' : st.devices.length + ' found');
      setAltHTML(alt, fastbootTargetHTML());
    } else {
      els.flashTargetTitle.textContent = 'SSH target';
      els.flashTargetSub.textContent = 'Flash a block device on a booted Linux board over SSH.';
      els.flashDiskCount.hidden = true;
      setAltHTML(alt, sshTargetHTML('flash'));
    }
  }

  function renderDumpTarget() {
    const sshMode = state.dumpTransport === 'ssh';
    els.dumpDiskList.hidden = sshMode;
    els.dumpDiskDetail.hidden = sshMode;
    els.dumpTargetAlt.hidden = !sshMode;
    els.dumpDiskCount.hidden = sshMode;

    if (!sshMode) {
      els.dumpTargetTitle.textContent = 'Source disk';
      els.dumpTargetSub.textContent = 'The disk is opened read-only. Nothing is written to it.';
      setAltHTML(els.dumpTargetAlt, '');
      return;
    }
    els.dumpTargetTitle.textContent = 'SSH source';
    els.dumpTargetSub.textContent = 'Read a block device from a booted Linux board. Nothing is written to it.';
    setAltHTML(els.dumpTargetAlt, sshTargetHTML('dump'));
  }

  // ---- UUU ----

  function uuuDownloadVisible() {
    const st = state.uuu;
    return st.downloading || Boolean(st.downloadError) || st.probe.status === 'notfound' || st.probe.status === 'error';
  }

  function uuuProbeStripHTML() {
    const st = state.uuu;
    const p = st.probe;
    if (st.downloadError) {
      return '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>UUU download failed</strong>' + esc(st.downloadError) + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="uuu-download"' + (isBusy() || st.downloading ? ' disabled' : '') + '>Retry</button>' +
      '</div>';
    }
    if (p.status === 'checking') {
      return '<div class="target-strip is-busy" role="status"><span class="spinner" aria-hidden="true"></span><div class="target-strip-body"><span class="target-strip-title">Checking for uuu.exe…</span></div></div>';
    }
    if (p.status === 'ready' && p.found) {
      return '<div class="target-strip is-ok">' + icon('checkCircle', 16) +
        '<div class="target-strip-body">' +
          '<span class="target-strip-title">uuu.exe found' + (p.version ? ' · ' + esc(p.version) : '') + '</span>' +
          '<span class="target-strip-sub mono" title="' + esc(p.path || '') + '">' + esc(p.path || '') + '</span>' +
        '</div></div>';
    }
    if (p.status === 'error') {
      return '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>UUU check failed</strong>' + esc(p.error || 'Could not check the executable.') + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="uuu-check-exec"' + (isBusy() || st.downloading ? ' disabled' : '') + '>Retry</button>' +
      '</div>';
    }
    if (p.status === 'notfound') {
      return '<div class="target-strip is-warn">' + icon('warning', 16) +
        '<div class="target-strip-body">' +
          '<span class="target-strip-title">UUU executable not found</span>' +
          '<span class="target-strip-sub">' + esc(p.message || UUU_NOT_FOUND_MESSAGE) + '</span>' +
        '</div>' +
      '</div>';
    }
    const idleText = state.uuu.executablePath.trim()
      ? 'Click <strong>Check</strong> to verify this executable.'
      : 'Not checked yet. Click <strong>Check</strong> to look for uuu.exe.';
    return '<div class="target-strip">' + icon('info', 16) +
      '<div class="target-strip-body"><span class="target-strip-sub">' + idleText + '</span></div>' +
    '</div>';
  }

  function uuuDownloadButtonInnerHTML() {
    const st = state.uuu;
    if (st.downloading) {
      return '<span class="spinner spinner-sm" aria-hidden="true"></span><span>Downloading uuu.exe…</span>';
    }
    return icon('download', 14) + '<span>Download UUU</span>';
  }

  function uuuTargetHTML() {
    const busy = isBusy();
    const st = state.uuu;
    const locked = busy || st.downloading;
    const dis = locked ? ' disabled' : '';
    const checking = st.probe.status === 'checking';
    const bootName = st.bootloaderPath ? basename(st.bootloaderPath) : '';
    const downloadVisible = uuuDownloadVisible();
    const targets = [
      { value: 'emmc', label: 'eMMC', mono: 'emmc_all' },
      { value: 'sd', label: 'microSD', mono: 'sd_all' },
    ];
    const segments = targets.map(function (t) {
      const on = st.target === t.value;
      return '<button type="button" class="segmented-option" role="radio" aria-checked="' + (on ? 'true' : 'false') + '"' +
        ' data-action="uuu-set-target" data-uuu-target="' + t.value + '" tabindex="' + (on ? '0' : '-1') + '"' + dis + '>' +
        '<span>' + esc(t.label) + '</span><span class="seg-mono">' + esc(t.mono) + '</span></button>';
    }).join('');

    return '<div class="target-alt-body">' +
      '<div class="target-block">' +
        '<label class="field-label" for="uuuExecInput">UUU executable</label>' +
        '<div class="field-row">' +
          '<input class="text-input mono" id="uuuExecInput" data-uuu-field="executablePath" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="Auto-detect uuu.exe (leave empty)" value="' + esc(st.executablePath) + '"' + dis + '>' +
          '<button type="button" class="btn btn-secondary btn-input" data-action="uuu-browse-exec"' + dis + '>' + icon('folder', 14) + '<span>Browse…</span></button>' +
          '<button type="button" class="btn btn-secondary btn-input" data-action="uuu-check-exec"' + (locked || checking ? ' disabled' : '') + '>' +
            (checking ? '<span class="spinner spinner-sm" aria-hidden="true"></span>' : icon('refresh', 14)) + '<span>Check</span>' +
          '</button>' +
          '<button type="button" class="btn btn-secondary btn-input btn-uuu-download" data-action="uuu-download"' + (downloadVisible ? '' : ' hidden') + (locked || !downloadVisible ? ' disabled' : '') + (st.downloading ? ' aria-busy="true"' : '') + '>' +
            uuuDownloadButtonInnerHTML() +
          '</button>' +
        '</div>' +
        '<p class="field-hint">UUU is bundled with the app and detected automatically — leave this empty to use it. You can also select your own <span class="mono">uuu.exe</span>; if it is missing, download it again.</p>' +
        '<div class="target-extras" id="uuuExtras" aria-live="polite">' + uuuProbeStripHTML() + '</div>' +
      '</div>' +
      '<div class="target-block">' +
        '<span class="field-label" id="uuuTargetLabel">Target</span>' +
        '<div class="segmented" role="radiogroup" aria-labelledby="uuuTargetLabel">' + segments + '</div>' +
      '</div>' +
      '<div class="target-block">' +
        '<span class="field-label">Bootloader image</span>' +
        '<div class="file-pick' + (bootName ? '' : ' is-empty') + '">' +
          '<span class="file-pick-mark" aria-hidden="true">' + icon('chip', 16) + '</span>' +
          '<span class="file-pick-info">' +
            '<span class="file-pick-name' + (bootName ? '' : ' is-empty') + '" title="' + esc(bootName) + '">' + esc(bootName || 'No bootloader selected') + '</span>' +
            '<span class="file-pick-path" title="' + esc(st.bootloaderPath) + '">' + esc(st.bootloaderPath || 'flash.bin / imx-boot from your Yocto deploy directory') + '</span>' +
          '</span>' +
          (st.bootloaderPath ? '<button type="button" class="icon-btn" data-action="uuu-clear-bootloader" aria-label="Clear bootloader image" title="Clear bootloader"' + dis + '>' + icon('x', 15) + '</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-small" data-action="uuu-choose-bootloader"' + dis + '>' + icon('folder', 13) + '<span>Choose bootloader…</span></button>' +
        '</div>' +
        '<p class="field-hint">Bootloader image required by UUU for serial download (flash.bin / imx-boot from your Yocto deploy dir).</p>' +
      '</div>' +
      '<div class="detail-note is-info">' + icon('info', 14) + '<span>UUU writes bootloader then the whole image (.wic, .wic.gz, .bz2, .zst) over USB serial download. Paths containing spaces are rejected by uuu; keep them space-free.</span></div>' +
    '</div>';
  }

  // ---- Fastboot ----

  function fastbootDeviceRowHTML(device, selected, busy) {
    const label = fastbootDeviceLabel(device);
    const serial = String(device.serial || '').trim();
    return '<button type="button" class="disk-row' + (selected ? ' is-selected' : '') + '" role="radio" aria-checked="' + (selected ? 'true' : 'false') + '"' +
      ' data-action="fastboot-select-device" data-device-id="' + esc(device.id) + '"' + (busy ? ' disabled' : '') +
      ' title="' + esc('Select ' + label) + '">' +
      '<span class="radio-mark" aria-hidden="true"></span>' +
      '<span class="disk-main">' +
        '<span class="disk-title-line">' +
          '<span class="disk-model">' + esc(label) + '</span>' +
          '<span class="bus-badge bus-usb">Fastboot</span>' +
        '</span>' +
        '<span class="disk-subline">' +
          '<span class="mono">' + esc(fastbootVidPid(device)) + '</span>' +
          (serial ? '<span class="sep">·</span><span class="serial" title="' + esc('Serial: ' + serial) + '">SN ' + esc(serial) + '</span>' : '') +
        '</span>' +
      '</span>' +
    '</button>';
  }

  function fastbootListHTML() {
    const st = state.fastboot;
    if (st.listStatus === 'loading' && st.devices.length === 0) {
      return skeletonRowsHTML();
    }
    if (st.listStatus === 'error' && st.devices.length === 0) {
      return '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>Could not list fastboot devices</strong>' + esc(st.listError || 'Unknown error.') + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="fastboot-refresh"' + (isBusy() ? ' disabled' : '') + '>Retry</button>' +
      '</div>';
    }
    if (st.devices.length === 0) {
      return '<div class="empty-state empty-state-compact">' +
        '<div class="empty-art">' + icon('bolt', 24) + '</div>' +
        '<div class="empty-title">No fastboot device found</div>' +
        '<p class="empty-text">In U-Boot run <span class="mono">fastboot usb 0</span>, connect USB OTG, and install a WinUSB driver for the fastboot interface if Windows shows it without a driver (e.g. Zadig).</p>' +
        '<div class="empty-actions"><button type="button" class="btn btn-secondary btn-small" data-action="fastboot-refresh"' + (isBusy() ? ' disabled' : '') + '>' + icon('refresh', 13) + '<span>Refresh</span></button></div>' +
      '</div>';
    }
    const busy = isBusy();
    let html = '';
    if (st.listError) {
      html += '<div class="list-note">' + icon('warning', 14) + '<span>Refresh failed: ' + esc(st.listError) + ' Showing the last known device list.</span></div>';
    }
    html += st.devices.map(function (d) {
      return fastbootDeviceRowHTML(d, d.id === st.selectedId, busy);
    }).join('');
    return html;
  }

  function fastbootExtrasHTML() {
    const st = state.fastboot;
    const probe = st.probe;
    const dev = st.devices.find(function (d) { return d.id === st.selectedId; }) || null;
    if (!st.selectedId) {
      return '<div class="detail-empty detail-empty-compact">' + icon('info', 15) + '<span>' +
        (st.devices.length > 0 ? 'Select a device to read its bootloader version and partitions.' : 'Devices appear here once a board is in fastboot mode.') +
      '</span></div>';
    }
    if (probe.status === 'loading' || probe.status === 'idle') {
      return '<div class="detail-loading detail-loading-compact"><span class="spinner" aria-hidden="true"></span><span>Reading ' + esc(dev ? fastbootDeviceLabel(dev) : 'fastboot device') + '…</span></div>';
    }
    if (probe.status === 'error') {
      return '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>Could not read this fastboot device</strong>' + esc(probe.error || 'Unknown error.') + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="fastboot-retry-probe"' + (isBusy() ? ' disabled' : '') + '>Retry</button>' +
      '</div>';
    }
    const data = probe.data;
    if (!data) return '';
    const parts = Array.isArray(data.partitions) ? data.partitions : [];
    const infoBits = [];
    if (data.protocolVersion) infoBits.push('Protocol ' + data.protocolVersion);
    if (data.bootloaderVersion) infoBits.push('Bootloader ' + data.bootloaderVersion);
    if (data.product) infoBits.push('Product ' + data.product);
    if (data.serial && !(dev && dev.serial === data.serial)) infoBits.push('SN ' + data.serial);

    let html = '<div class="target-strip is-ok">' + icon('checkCircle', 16) +
      '<div class="target-strip-body">' +
        '<span class="target-strip-title">Fastboot device ready</span>' +
        '<span class="target-strip-sub">' + esc(infoBits.join(' · ') || 'Device information read.') + '</span>' +
      '</div></div>';

    if (parts.length === 0) {
      html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>No partitions reported.</strong> Enter the partition name manually.</span></div>';
    } else {
      const busy = isBusy();
      const picked = st.partition.trim();
      html += '<div class="chips-block"><span class="field-label">Partitions · click to use</span><div class="partition-chips">' +
        parts.map(function (part) {
          const name = String(part.name || '');
          const size = part.sizeBytes == null ? '—' : formatBytes(part.sizeBytes);
          const kind = partKind(part.type);
          const title = name + ' · ' + (part.type || 'partition') + ' · ' + size;
          return '<button type="button" class="part-chip part-' + kind + (picked === name ? ' is-picked' : '') + '"' +
            ' data-action="fastboot-partition" data-partition-name="' + esc(name) + '" title="' + esc(title) + '"' + (busy ? ' disabled' : '') + '>' +
            '<span class="part-name">' + esc(name) + '</span>' +
            '<span class="part-size">' + esc(size) + '</span>' +
          '</button>';
        }).join('') +
      '</div></div>';
    }
    return html;
  }

  function fastbootZadigPending() {
    return state.fastboot.zadig.status === 'downloading';
  }

  function fastbootZadigButtonInnerHTML() {
    if (fastbootZadigPending()) {
      return '<span class="spinner spinner-sm" aria-hidden="true"></span><span>Downloading Zadig…</span>';
    }
    return icon('download', 13) + '<span>Download &amp; open Zadig</span>';
  }

  function fastbootZadigStatusHTML() {
    const z = state.fastboot.zadig;
    if (z.status === 'downloading') {
      return '<div class="target-strip is-busy" role="status" aria-busy="true"><span class="spinner" aria-hidden="true"></span>' +
        '<div class="target-strip-body"><span class="target-strip-title">Downloading Zadig…</span>' +
        '<span class="target-strip-sub">zadig-2.9.exe is saved to the app data folder and opened automatically.</span></div></div>';
    }
    if (z.status === 'done') {
      return '<div class="target-strip is-ok">' + icon('checkCircle', 16) +
        '<div class="target-strip-body">' +
          '<span class="target-strip-title">' + (z.launched ? 'Zadig opened' : 'Zadig downloaded') + '</span>' +
          '<span class="target-strip-sub">' + esc(z.message || ZADIG_FALLBACK_MESSAGE) + '</span>' +
          (z.path ? '<span class="target-strip-sub mono" title="' + esc(z.path) + '">' + esc(z.path) + '</span>' : '') +
        '</div></div>';
    }
    if (z.status === 'error') {
      return '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>Could not open Zadig</strong>' + esc(z.error || 'The download failed.') + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="fastboot-zadig"' + (isBusy() ? ' disabled' : '') + '>Retry</button>' +
      '</div>';
    }
    return '';
  }

  function fastbootWinusbHTML() {
    const pending = fastbootZadigPending();
    const disabled = isBusy() || pending;
    return '<div class="winusb-help" role="group" aria-labelledby="winusbHelpTitle">' +
      '<div class="winusb-head">' +
        '<span class="winusb-mark" aria-hidden="true">' + icon('usb', 15) + '</span>' +
        '<div class="winusb-copy">' +
          '<span class="winusb-title" id="winusbHelpTitle">WinUSB driver</span>' +
          '<span class="winusb-text">Windows needs a WinUSB driver for the fastboot interface.</span>' +
        '</div>' +
        '<button type="button" class="btn btn-secondary btn-small winusb-btn" data-action="fastboot-zadig"' + (disabled ? ' disabled' : '') + (pending ? ' aria-busy="true"' : '') + '>' +
          fastbootZadigButtonInnerHTML() +
        '</button>' +
      '</div>' +
      '<div class="winusb-status" id="fastbootZadigStatus" aria-live="polite">' + fastbootZadigStatusHTML() + '</div>' +
    '</div>';
  }

  function fastbootTargetHTML() {
    const st = state.fastboot;
    const busy = isBusy();
    const dis = busy ? ' disabled' : '';
    const loading = st.listStatus === 'loading';
    return '<div class="target-alt-body">' +
      '<div class="target-block">' +
        '<div class="target-block-head">' +
          '<span class="field-label">Fastboot devices</span>' +
          '<button type="button" class="btn btn-secondary btn-small" data-action="fastboot-refresh"' + (busy || loading ? ' disabled' : '') + '>' +
            (loading ? '<span class="spinner spinner-sm" aria-hidden="true"></span>' : icon('refresh', 13)) + '<span>Refresh</span>' +
          '</button>' +
        '</div>' +
        '<div class="fb-device-list" role="radiogroup" aria-label="Fastboot devices">' + fastbootListHTML() + '</div>' +
        '<div class="target-extras" id="fastbootExtras" aria-live="polite">' + fastbootExtrasHTML() + '</div>' +
      '</div>' +
      '<div class="target-block">' +
        fastbootWinusbHTML() +
      '</div>' +
      '<div class="target-block">' +
        '<label class="field-label" for="fastbootPartitionInput">Partition</label>' +
        '<input class="text-input mono" id="fastbootPartitionInput" data-fb-field="partition" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="boot, rootfs, gpt, mbr, 0.1" value="' + esc(st.partition) + '"' + dis + '>' +
        '<p class="field-hint">GPT partition name, MBR name (e.g. mmcsd...), or U-Boot partition syntax like 0.1; gpt/mbr write the partition table.</p>' +
      '</div>' +
      '<div class="target-block">' +
        '<label class="check-row compact-check' + (busy ? ' is-disabled' : '') + '">' +
          '<input type="checkbox" id="fastbootRebootAfter" data-option="rebootAfter"' + (st.rebootAfter ? ' checked' : '') + (busy ? ' disabled' : '') + '>' +
          '<span class="checkbox-ui" aria-hidden="true">' + icon('check', 12) + '</span>' +
          '<span class="check-text"><span class="check-title">Reboot device after flashing</span><span class="check-desc">Runs the fastboot reboot command once the partition is written.</span></span>' +
        '</label>' +
      '</div>' +
    '</div>';
  }

  // ---- SSH (flash + dump) ----

  function sshClientStripHTML() {
    const sc = state.sshClient;
    const busy = isBusy();
    if (sc.status === 'checking') {
      return '<div class="target-strip is-busy" role="status"><span class="spinner spinner-sm" aria-hidden="true"></span>' +
        '<div class="target-strip-body"><span class="target-strip-sub">Checking for the Windows OpenSSH Client…</span></div></div>';
    }
    if (sc.status === 'ready') {
      const version = sc.info && sc.info.version ? sc.info.version : '';
      return '<div class="ssh-client-ready">' + icon('checkCircle', 14) +
        '<span class="ssh-client-ready-title">OpenSSH Client ready</span>' +
        (version ? '<span class="ssh-client-ready-version" title="' + esc(version) + '">' + esc(version) + '</span>' : '') +
      '</div>';
    }
    if (sc.status === 'installing') {
      return '<div class="target-strip is-busy" role="status" aria-busy="true"><span class="spinner" aria-hidden="true"></span>' +
        '<div class="target-strip-body">' +
          '<span class="target-strip-title">' + esc(SSH_CLIENT_INSTALL_BUSY_TEXT) + '</span>' +
          '<span class="target-strip-sub">Windows is adding the OpenSSH Client optional feature. Keep the app open until it finishes.</span>' +
        '</div></div>';
    }
    if (sc.status === 'error') {
      const isInstall = sc.errorKind === 'install';
      return '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>' + (isInstall ? 'OpenSSH Client installation failed' : 'Could not check for the OpenSSH Client') + '</strong>' +
          esc(sc.error || 'Unknown error.') + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="' + (isInstall ? 'ssh-client-install' : 'ssh-client-check') + '"' + (busy ? ' disabled' : '') + '>Retry</button>' +
      '</div>';
    }
    const message = (sc.info && sc.info.message) ? sc.info.message : SSH_CLIENT_NOT_FOUND_FALLBACK;
    return '<div class="target-strip is-warn ssh-client-warning" role="status">' + icon('warning', 16) +
      '<div class="target-strip-body">' +
        '<span class="target-strip-title">OpenSSH Client not found</span>' +
        '<span class="target-strip-sub">' + esc(message) + '</span>' +
      '</div>' +
      '<button type="button" class="btn btn-secondary btn-small ssh-client-install-btn" data-action="ssh-client-install"' + (busy ? ' disabled' : '') + '>' +
        icon('download', 13) + '<span>Install OpenSSH Client</span>' +
      '</button>' +
    '</div>';
  }

  function sshExtrasHTML(scope) {
    const st = sshScopeState(scope);
    const p = st.probe;
    const targetText = hostLabel(st.host.trim() || 'host', st.username.trim(), st.port);

    if (p.status === 'testing') {
      return '<div class="target-strip is-busy" role="status"><span class="spinner" aria-hidden="true"></span>' +
        '<div class="target-strip-body"><span class="target-strip-title">Testing SSH connection…</span>' +
        '<span class="target-strip-sub">Connecting to ' + esc(targetText) + '</span></div></div>';
    }
    if (p.status === 'error') {
      return '<div class="inline-error" role="alert">' + icon('alertCircle', 16) +
        '<div class="inline-error-body"><strong>Connection test failed</strong>' + esc(p.error || 'Could not connect over SSH.') + '</div>' +
        '<button type="button" class="btn btn-secondary btn-small" data-action="ssh-test" data-ssh-scope="' + esc(scope) + '"' + (isBusy() ? ' disabled' : '') + '>Retry</button>' +
      '</div>';
    }
    if (p.status === 'ready' && p.data) {
      const d = p.data;
      const usable = d.deviceExists && d.isBlockDevice;
      const sizeText = d.deviceSizeBytes != null ? formatBytes(d.deviceSizeBytes) : 'size unknown';
      const warnings = Array.isArray(d.warnings) ? d.warnings.filter(function (w) { return typeof w === 'string' && w.trim().length > 0; }) : [];
      const parts = Array.isArray(d.partitions) ? d.partitions : [];
      let html = '';

      if (usable) {
        const subBits = ['Block device ' + d.devicePath + ' · ' + sizeText];
        if (d.hasPartitionTable && num(d.trimmedSizeBytes) > 0) subBits.push('Trimmed ' + formatBytes(d.trimmedSizeBytes));
        html += '<div class="target-strip is-ok">' + icon('checkCircle', 16) +
          '<div class="target-strip-body">' +
            '<span class="target-strip-title">' + esc(d.kernel || ('Connected to ' + targetText)) + '</span>' +
            '<span class="target-strip-sub">' + esc(subBits.join(' · ')) + '</span>' +
          '</div></div>';
        if (parts.length > 0) {
          html += '<div class="chips-block"><span class="field-label">Partitions</span><div class="partition-chips">' + parts.map(partChipHTML).join('') + '</div></div>';
        } else if (d.hasPartitionTable) {
          html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>No partitions found.</strong> Trim is unavailable; the full device will be ' + (scope === 'dump' ? 'read.' : 'written.') + '</span></div>';
        } else {
          html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span><strong>No partition table detected.</strong>' + (scope === 'dump' ? ' Trim is unavailable; the full device will be read.' : ' The whole device will be written.') + '</span></div>';
        }
      } else {
        let reason;
        if (!d.deviceExists) reason = d.devicePath + ' does not exist on ' + targetText + '.';
        else reason = d.devicePath + ' is not a block device.';
        html += '<div class="target-strip is-warn">' + icon('warning', 16) +
          '<div class="target-strip-body">' +
            '<span class="target-strip-title">Connected, but the device path is not usable</span>' +
            '<span class="target-strip-sub">' + esc(reason + (d.kernel ? ' · ' + d.kernel : '')) + '</span>' +
          '</div></div>';
      }

      if (warnings.length > 0) {
        html += '<div class="detail-note is-warn">' + icon('warning', 14) + '<span>' + warnings.map(esc).join('<br>') + '</span></div>';
      }
      return html;
    }

    return '<div class="target-strip">' + icon('info', 16) +
      '<div class="target-strip-body"><span class="target-strip-sub">Connection not tested. Click <strong>Test connection</strong> to verify the host, credentials, and device path.</span></div>' +
    '</div>';
  }

  function sshTargetHTML(scope) {
    const st = sshScopeState(scope);
    const busy = isBusy();
    const testing = st.probe.status === 'testing';
    const dis = busy ? ' disabled' : '';
    const pwdId = sshPasswordId(scope);
    const eyeLabel = st.showPassword ? 'Hide password' : 'Show password';
    const clientReady = sshClientReady();

    return '<div class="target-alt-body">' +
      '<div class="ssh-client-slot" id="' + esc(sshClientSlotId(scope)) + '" aria-live="polite">' + sshClientStripHTML() + '</div>' +
      '<div class="ssh-grid">' +
        '<div class="ssh-field span-4">' +
          '<label class="field-label" for="' + esc(scope) + 'SshHost">Host</label>' +
          '<input class="text-input" id="' + esc(scope) + 'SshHost" data-ssh-scope="' + esc(scope) + '" data-ssh-field="host" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="192.168.1.50 or board.local" value="' + esc(st.host) + '"' + dis + '>' +
        '</div>' +
        '<div class="ssh-field span-2">' +
          '<label class="field-label" for="' + esc(scope) + 'SshPort">Port</label>' +
          '<input class="text-input" id="' + esc(scope) + 'SshPort" data-ssh-scope="' + esc(scope) + '" data-ssh-field="port" type="text" inputmode="numeric" autocomplete="off" placeholder="22" value="' + esc(st.port) + '"' + dis + '>' +
        '</div>' +
        '<div class="ssh-field span-3">' +
          '<label class="field-label" for="' + esc(scope) + 'SshUser">Username</label>' +
          '<input class="text-input" id="' + esc(scope) + 'SshUser" data-ssh-scope="' + esc(scope) + '" data-ssh-field="username" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="root" value="' + esc(st.username) + '"' + dis + '>' +
        '</div>' +
        '<div class="ssh-field span-3">' +
          '<label class="field-label" for="' + pwdId + '">Password</label>' +
          '<div class="password-wrap">' +
            '<input class="text-input" id="' + pwdId + '" data-ssh-scope="' + esc(scope) + '" data-ssh-field="password" type="' + (st.showPassword ? 'text' : 'password') + '" autocomplete="off" placeholder="empty password for default image" value="' + esc(st.password) + '"' + dis + '>' +
            '<button type="button" class="password-toggle" data-action="toggle-password" data-ssh-scope="' + esc(scope) + '" aria-label="' + esc(eyeLabel) + '" aria-pressed="' + (st.showPassword ? 'true' : 'false') + '" title="' + esc(eyeLabel) + '"' + dis + '>' + icon(st.showPassword ? 'eyeOff' : 'eye', 16) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="ssh-field span-6">' +
          '<label class="field-label" for="' + esc(scope) + 'SshDevice">Device path</label>' +
          '<input class="text-input" id="' + esc(scope) + 'SshDevice" data-ssh-scope="' + esc(scope) + '" data-ssh-field="devicePath" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="/dev/mmcblk2" value="' + esc(st.devicePath) + '"' + dis + '>' +
          '<p class="field-hint">mmcblk2 = eMMC, mmcblk1 = microSD on eDM-SBC-iMX8Mm.</p>' +
        '</div>' +
      '</div>' +
      '<div class="ssh-test-row">' +
        '<button type="button" class="btn btn-secondary" data-action="ssh-test" data-ssh-scope="' + esc(scope) + '"' + (busy || testing || !clientReady ? ' disabled' : '') + (testing ? ' aria-busy="true"' : '') + '>' +
          (testing ? '<span class="spinner spinner-sm" aria-hidden="true"></span>' : icon('network', 15)) +
          '<span>' + (testing ? 'Testing…' : 'Test connection') + '</span>' +
        '</button>' +
        '<span class="ssh-test-note" id="' + esc(sshTestNoteId(scope)) + '">' + esc(sshTestNoteText()) + '</span>' +
      '</div>' +
      '<div class="target-extras" id="' + sshExtrasId(scope) + '" aria-live="polite">' + sshExtrasHTML(scope) + '</div>' +
    '</div>';
  }

  // -------------------------------------------------------------------------
  // Rendering: options and action zones
  // -------------------------------------------------------------------------

  function checkRowHTML(options) {
    return '<label class="check-row' + (options.disabled ? ' is-disabled' : '') + '">' +
      '<input type="checkbox" id="' + esc(options.id) + '" data-option="' + esc(options.option) + '"' + (options.checked ? ' checked' : '') + (options.disabled ? ' disabled' : '') + '>' +
      '<span class="checkbox-ui" aria-hidden="true">' + icon('check', 12) + '</span>' +
      '<span class="check-text"><span class="check-title">' + esc(options.title) + '</span><span class="check-desc">' + esc(options.description) + '</span></span>' +
    '</label>';
  }

  // Whether the current Flash transport can start, with the hint shown under the button.
  function flashReadiness() {
    const t = state.flashTransport;
    const ready = state.image.status === 'ready' && Boolean(state.image.data);
    const imageError = state.image.status === 'error';
    if (isBusy()) return { ready: false, hint: 'Operation in progress…' };
    if (state.image.status === 'probing') return { ready: false, hint: 'Inspecting image…' };

    if (t === 'raw') {
      const disk = getSelectedDisk();
      if (imageError && !disk) return { ready: false, hint: 'Choose a readable image and a target disk to continue.' };
      if (imageError) return { ready: false, hint: 'Choose a readable image to continue.' };
      if (!ready && !disk) return { ready: false, hint: 'Choose an image and a target disk to continue.' };
      if (!ready) return { ready: false, hint: 'Choose a source image to continue.' };
      if (!disk) return { ready: false, hint: 'Select a candidate target disk.' };
      return { ready: true, hint: 'Nothing is written until you confirm.' };
    }

    if (t === 'uuu') {
      const st = state.uuu;
      const probe = st.probe;
      if (st.downloading) return { ready: false, hint: 'Downloading uuu.exe…' };
      if (probe.status === 'checking') return { ready: false, hint: 'Checking for the UUU executable…' };
      if (probe.status === 'notfound') return { ready: false, hint: 'uuu.exe was not found. Use Download UUU or select it with Browse…' };
      if (probe.status !== 'ready' || !probe.found) return { ready: false, hint: 'Check the UUU executable to continue.' };
      if (imageError) return { ready: false, hint: 'Choose a readable image to continue.' };
      if (!ready) return { ready: false, hint: 'Choose a source image to continue.' };
      if (!st.bootloaderPath.trim()) return { ready: false, hint: 'Choose the UUU bootloader image.' };
      return { ready: true, hint: 'Bootloader is written first, then the whole image.' };
    }

    if (t === 'fastboot') {
      const st = state.fastboot;
      if (st.listStatus === 'loading' && st.devices.length === 0) return { ready: false, hint: 'Scanning for fastboot devices…' };
      if (!st.selectedId) return { ready: false, hint: st.devices.length > 0 ? 'Select a fastboot device.' : 'Connect a board in fastboot mode and refresh.' };
      if (st.probe.status === 'loading' || st.probe.status === 'idle') return { ready: false, hint: 'Reading device information…' };
      if (st.probe.status === 'error') return { ready: false, hint: 'Retry the device probe to continue.' };
      if (imageError) return { ready: false, hint: 'Choose a readable image to continue.' };
      if (!ready) return { ready: false, hint: 'Choose a source image to continue.' };
      if (!st.partition.trim()) return { ready: false, hint: 'Enter a partition name or click a partition above.' };
      return { ready: true, hint: 'Only the chosen partition is written.' };
    }

    const st = state.sshFlash;
    if (!sshClientReady()) return { ready: false, hint: sshClientHint() };
    const problem = sshConfigProblem(st);
    if (problem) return { ready: false, hint: problem };
    if (st.probe.status === 'testing') return { ready: false, hint: 'Testing SSH connection…' };
    if (st.probe.key !== sshConfigKey(st)) return { ready: false, hint: 'Test the SSH connection to continue.' };
    if (st.probe.status === 'error') return { ready: false, hint: 'Connection test failed. Fix the fields and test again.' };
    if (st.probe.status !== 'ready' || !st.probe.data) return { ready: false, hint: 'Test the SSH connection to continue.' };
    if (!st.probe.data.deviceExists) return { ready: false, hint: 'The device path does not exist on the host.' };
    if (imageError) return { ready: false, hint: 'Choose a readable image to continue.' };
    if (!ready) return { ready: false, hint: 'Choose a source image to continue.' };
    return { ready: true, hint: 'The image is streamed uncompressed over SSH.' };
  }

  function flashActionLabel(t) {
    if (t === 'uuu') return 'Flash with UUU';
    if (t === 'fastboot') return 'Flash partition';
    if (t === 'ssh') return 'Flash over SSH';
    return 'Flash image';
  }

  function renderFlashOptions() {
    const t = state.flashTransport;
    const busy = isBusy();
    const ready = state.image.status === 'ready' && state.image.data;
    const info = ready ? state.image.data : null;

    if (t !== 'raw') {
      const noteText = t === 'uuu'
        ? 'UUU writes the whole image sequentially.'
        : (t === 'fastboot'
          ? 'Fastboot writes the image data to the chosen partition; .bmap sparse skipping is not used.'
          : 'The image is streamed uncompressed over SSH; .bmap sparse skipping is not used.');
      els.flashOptionsBody.innerHTML = '<p class="option-note">' + icon('info', 14) +
        '<span><strong>.bmap files are only used by the Raw disk transport.</strong> ' + esc(noteText) + '</span></p>';
    } else {
      const hasBmap = Boolean(info && info.bmapPath);
      const verifyDisabled = busy || !hasBmap;

      let hint;
      if (!ready) {
        hint = '<p class="option-hint">Choose an image to see whether a .bmap sidecar is available.</p>';
      } else if (!hasBmap) {
        hint = '<p class="option-hint">No .bmap file found next to this image. Checksum verification is unavailable.</p>';
      } else if (!state.verifyChecksums) {
        hint = '<p class="option-hint">Checksum verification is disabled. The image will only be written.</p>';
      } else if (info.bmapChecksumValid === false) {
        hint = '<p class="option-hint is-warn">The .bmap checksum is invalid at load time. Verification will report a mismatch after writing.</p>';
      } else if (info.bmapChecksumValid === true) {
        hint = '<p class="option-hint is-ok">Mapped ranges and checksums will be verified after writing (' + esc(formatBytes(bmapMappedBytes(info))) + ' mapped).</p>';
      } else {
        hint = '<p class="option-hint">Mapped ranges will be verified after writing (' + esc(formatBytes(bmapMappedBytes(info))) + ' mapped).</p>';
      }

      els.flashOptionsBody.innerHTML = checkRowHTML({
        id: 'verifyChecksums',
        option: 'verifyChecksums',
        title: 'Verify .bmap checksums',
        description: 'Validate mapped ranges after the image is written.',
        checked: state.verifyChecksums,
        disabled: verifyDisabled,
      }) + hint;
    }

    const rd = flashReadiness();
    els.flashActionZone.innerHTML =
      '<button type="button" class="btn btn-primary btn-lg btn-block" data-action="open-flash-confirm"' + (rd.ready ? '' : ' disabled') + '>' +
        icon('bolt', 17) + '<span>' + esc(flashActionLabel(t)) + '</span>' +
      '</button>' +
      '<p class="action-hint">' + esc(rd.hint) + '</p>';
  }

  function dumpReadiness() {
    const hasOutput = state.outputPath.trim().length > 0;
    if (isBusy()) return { ready: false, hint: 'Operation in progress…' };

    if (state.dumpTransport === 'ssh') {
      const st = state.sshDump;
      if (!sshClientReady()) return { ready: false, hint: sshClientHint() };
      const problem = sshConfigProblem(st);
      if (problem) return { ready: false, hint: problem };
      if (st.probe.status === 'testing') return { ready: false, hint: 'Testing SSH connection…' };
      if (st.probe.key !== sshConfigKey(st)) return { ready: false, hint: 'Test the SSH connection to continue.' };
      if (st.probe.status === 'error') return { ready: false, hint: 'Connection test failed. Fix the fields and test again.' };
      if (st.probe.status !== 'ready' || !st.probe.data) return { ready: false, hint: 'Test the SSH connection to continue.' };
      if (!st.probe.data.deviceExists) return { ready: false, hint: 'The device path does not exist on the host.' };
      if (!hasOutput) return { ready: false, hint: 'Choose an output file to continue.' };
      return { ready: true, hint: 'The device is only read over SSH.' };
    }

    const disk = getSelectedDisk();
    const inspectPending = Boolean(disk && (
      state.inspect.index !== disk.index ||
      state.inspect.status === 'loading' ||
      state.inspect.status === 'idle'
    ));
    if (!disk && !hasOutput) return { ready: false, hint: 'Select a source disk and choose an output file.' };
    if (!disk) return { ready: false, hint: 'Select a source disk to continue.' };
    if (inspectPending) return { ready: false, hint: 'Reading partition table…' };
    if (!hasOutput) return { ready: false, hint: 'Choose an output file to continue.' };
    return { ready: true, hint: 'The source disk is opened read-only.' };
  }

  function renderDumpOptions() {
    const busy = isBusy();
    const sshMode = state.dumpTransport === 'ssh';
    let trimDisabled;
    let trimHint;
    let trimHintClass = 'option-hint';

    if (sshMode) {
      const st = state.sshDump;
      const p = st.probe;
      const data = sshProbeData('dump');
      const fresh = p.key === sshConfigKey(st);
      const canTrim = sshDumpCanTrim();
      trimDisabled = busy || !canTrim;

      if (p.status === 'testing') {
        trimHint = 'Reading partition table over SSH…';
      } else if (p.status === 'error') {
        trimHint = 'Partition table unavailable. The full device will be read.';
        trimHintClass += ' is-warn';
      } else if (!data || p.status !== 'ready' || !fresh) {
        trimHint = 'Test the SSH connection to read the partition table.';
      } else if (!data.deviceExists || !data.isBlockDevice) {
        trimHint = 'The device path is not a usable block device.';
        trimHintClass += ' is-warn';
      } else if (canTrim) {
        if (isTrimEffective()) {
          const last = lastPartition(data);
          trimHint = 'Image extent: ' + formatBytes(data.trimmedSizeBytes) + ' of ' + formatBytes(data.deviceSizeBytes) + ' (ends after p' + (last ? last.index : '?') + ').';
          trimHintClass += ' is-ok';
        } else {
          trimHint = 'Trim is off. The full device (' + formatBytes(data.deviceSizeBytes) + ') will be read.';
        }
      } else if (data.hasPartitionTable) {
        trimHint = 'Partition table found, but the trimmed size is unavailable. The full device will be read.';
        trimHintClass += ' is-warn';
      } else {
        trimHint = 'No partition table detected. The full device will be read.';
        trimHintClass += ' is-warn';
      }
    } else {
      const disk = getSelectedDisk();
      const canTrim = trimCapability();
      const inspectPending = Boolean(disk && (
        state.inspect.index !== disk.index ||
        state.inspect.status === 'loading' ||
        state.inspect.status === 'idle'
      ));
      trimDisabled = busy || !canTrim;

      if (!disk) {
        trimHint = 'Select a source disk to inspect its partition table.';
      } else if (inspectPending) {
        trimHint = 'Reading partition table…';
      } else if (state.inspect.status === 'error') {
        trimHint = 'Partition table unavailable. The full disk will be read.';
        trimHintClass += ' is-warn';
      } else if (!getInspectedData()) {
        trimHint = 'Reading partition table…';
      } else if (canTrim) {
        const data = getInspectedData();
        if (isTrimEffective()) {
          trimHint = 'Image extent: ' + formatBytes(data.trimmedSizeBytes) + ' of ' + formatBytes(data.fullSizeBytes) + ' (ends after p' + lastPartition(data).index + ').';
          trimHintClass += ' is-ok';
        } else {
          trimHint = 'Trim is off. The full disk (' + formatBytes(data.fullSizeBytes) + ') will be read.';
        }
      } else if (getInspectedData().hasPartitionTable) {
        trimHint = 'Partition table found, but no usable partitions. The full disk will be read.';
        trimHintClass += ' is-warn';
      } else {
        trimHint = 'No partition table detected. The full disk will be read.';
        trimHintClass += ' is-warn';
      }
    }

    const trimChecked = !trimDisabled && state.trimToPartitions;

    els.dumpOptionsBody.innerHTML = checkRowHTML({
      id: 'compressGzip',
      option: 'compressGzip',
      title: 'Compress with gzip (.gz)',
      description: 'Smaller image file, slightly slower to create.',
      checked: state.compressGzip,
      disabled: busy,
    }) + checkRowHTML({
      id: 'trimToPartitions',
      option: 'trimToPartitions',
      title: 'Trim to end of last partition',
      description: 'Stops at the last partition to reproduce a wic-like image.',
      checked: trimChecked,
      disabled: trimDisabled,
    }) + '<p class="' + trimHintClass + '">' + esc(trimHint) + '</p>';

    const rd = dumpReadiness();
    els.dumpActionZone.innerHTML =
      '<button type="button" class="btn btn-primary btn-lg btn-block" data-action="open-dump-confirm"' + (rd.ready ? '' : ' disabled') + '>' +
        icon('drive', 17) + '<span>' + (sshMode ? 'Dump over SSH' : 'Dump disk') + '</span>' +
      '</button>' +
      '<p class="action-hint">' + esc(rd.hint) + '</p>';
  }

  // -------------------------------------------------------------------------
  // Rendering: confirmation modal
  // -------------------------------------------------------------------------

  function summaryRowHTML(label, value, sub, mono) {
    return '<div class="summary-row"><span class="summary-label">' + esc(label) + '</span>' +
      '<span class="summary-value' + (mono ? ' mono' : '') + '">' + esc(value) +
      (sub ? '<span class="sub">' + esc(sub) + '</span>' : '') + '</span></div>';
  }

  function flashConfirmShell(opts) {
    return '<div class="modal-card is-danger" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmDesc" tabindex="-1">' +
      '<div class="modal-accent"></div>' +
      '<div class="modal-body">' +
        '<div class="modal-head">' +
          '<div class="modal-icon">' + icon('warning', 21) + '</div>' +
          '<div><h2 class="modal-title" id="confirmTitle">' + esc(opts.title) + '</h2><p class="modal-desc" id="confirmDesc">' + esc(opts.desc) + '</p></div>' +
        '</div>' +
        '<div class="summary-box">' + opts.rows + '</div>' +
        (opts.extraNotes || '') +
        '<div class="destroy-warning">' + icon('alertCircle', 17) + '<div>' + opts.warningText + '</div></div>' +
        '<label class="confirm-check">' +
          '<input type="checkbox" id="confirmEraseCheckbox" data-confirm-erase>' +
          '<span class="checkbox-ui" aria-hidden="true">' + icon('check', 12) + '</span>' +
          '<span class="confirm-check-text">' + esc(opts.ackText) + '</span>' +
        '</label>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="confirm-cancel" data-autofocus>Cancel</button>' +
        '<button type="button" class="btn btn-danger" id="confirmActionBtn" data-action="confirm-flash" disabled>' + icon(opts.buttonIcon || 'bolt', 15) + '<span>' + esc(opts.buttonLabel) + '</span></button>' +
      '</div>' +
    '</div>';
  }

  function rawFlashConfirmHTML() {
    const disk = getSelectedDisk();
    const info = state.image.status === 'ready' ? state.image.data : null;
    if (!disk || !info) return '';
    const verify = Boolean(info.bmapPath && state.verifyChecksums);
    const serial = String(disk.serial || '').trim();
    const diskSub = physicalDriveLabel(disk) + ' · ' + formatBytes(disk.sizeBytes) + (serial ? ' · SN ' + serial : '');
    const imageSub = formatBytes(info.imageSizeBytes) + ' image' + (info.compressed ? ' · gzip' : ' · raw');
    let rows = summaryRowHTML('Image', imageName(info), imageSub) +
      summaryRowHTML('Target disk', diskTitle(disk), diskSub);
    if (info.bmapPath) {
      let bmapText;
      if (!verify) bmapText = 'Skipped';
      else if (info.bmapChecksumValid === false) bmapText = 'Verify checksums (mismatch at load)';
      else bmapText = 'Verify checksums (' + formatBytes(bmapMappedBytes(info)) + ' mapped)';
      rows += summaryRowHTML('BMAP', bmapText);
    }
    return flashConfirmShell({
      title: 'Confirm flash',
      desc: 'Check the details below. Writing an image replaces the entire contents of the target disk.',
      rows: rows,
      warningText: '<strong>All data on this disk will be permanently erased.</strong> Partitions, files, and bootloaders on ' + esc(physicalDriveLabel(disk)) + ' will be replaced. This cannot be undone.',
      ackText: 'I understand all data on this disk will be erased',
      buttonLabel: 'Flash disk',
    });
  }

  function uuuFlashConfirmHTML() {
    const info = state.image.status === 'ready' ? state.image.data : null;
    const st = state.uuu;
    if (!info || st.probe.status !== 'ready' || !st.probe.found || !st.bootloaderPath.trim()) return '';
    const targetShort = uuuTargetShort(st.target);
    const execPath = st.executablePath.trim() || st.probe.path || 'uuu.exe';
    const imageSub = formatBytes(info.imageSizeBytes) + ' image' + (info.compressed ? ' · gzip' : ' · raw');
    const rows = summaryRowHTML('Image', imageName(info), imageSub) +
      summaryRowHTML('Bootloader', basename(st.bootloaderPath), st.bootloaderPath) +
      summaryRowHTML('Target', uuuTargetName(st.target), 'USB serial download (SDP)') +
      summaryRowHTML('UUU', execPath, st.probe.version ? 'Version ' + st.probe.version : '');
    return flashConfirmShell({
      title: 'Confirm UUU flash',
      desc: 'UUU writes the bootloader and then the whole image to the target over USB serial download.',
      rows: rows,
      warningText: '<strong>All data on the target ' + esc(targetShort) + ' will be permanently erased.</strong> Partitions, files, and bootloaders will be replaced. This cannot be undone.',
      ackText: 'I understand all data on the target will be erased',
      buttonLabel: 'Flash with UUU',
    });
  }

  function fastbootFlashConfirmHTML() {
    const info = state.image.status === 'ready' ? state.image.data : null;
    const st = state.fastboot;
    if (!info || !st.selectedId || st.probe.status !== 'ready' || !st.partition.trim()) return '';
    const dev = st.devices.find(function (d) { return d.id === st.selectedId; }) || null;
    const label = dev ? fastbootDeviceLabel(dev) : 'Fastboot device';
    const vidPid = dev ? fastbootVidPid(dev) : '';
    const serial = dev && dev.serial ? ' · SN ' + dev.serial : '';
    const partition = st.partition.trim();
    const imageSub = formatBytes(info.imageSizeBytes) + ' image' + (info.compressed ? ' · gzip' : ' · raw') + ' · sent uncompressed';
    const rows = summaryRowHTML('Image', imageName(info), imageSub) +
      summaryRowHTML('Device', label, (vidPid + serial) || st.selectedId) +
      summaryRowHTML('Partition', partition, 'Image data only — no .bmap sparse skipping') +
      summaryRowHTML('Reboot', st.rebootAfter ? 'After flashing' : 'Not requested');
    return flashConfirmShell({
      title: 'Confirm fastboot flash',
      desc: 'Fastboot writes the image data directly to one partition on the selected USB device.',
      rows: rows,
      warningText: '<strong>All data in partition ' + esc(partition) + ' on ' + esc(label) + ' will be permanently overwritten.</strong> This cannot be undone.',
      ackText: 'I understand partition ' + partition + ' will be overwritten',
      buttonLabel: 'Flash partition',
    });
  }

  function sshFlashConfirmHTML() {
    const info = state.image.status === 'ready' ? state.image.data : null;
    const st = state.sshFlash;
    const data = sshProbeData('flash');
    if (!info || sshConfigProblem(st) || st.probe.status !== 'ready' || !data || !data.deviceExists) return '';
    const target = hostLabel(st.host, st.username, st.port);
    const devicePath = st.devicePath.trim();
    const imageSub = formatBytes(info.imageSizeBytes) + ' image' + (info.compressed ? ' · gzip' : ' · raw') + ' · streamed uncompressed';
    const rows = summaryRowHTML('Image', imageName(info), imageSub) +
      summaryRowHTML('Target', target, devicePath) +
      summaryRowHTML('Verification', 'Not available', 'Checksums and .bmap are not verified over SSH');
    const extra = !st.password
      ? '<div class="dump-note is-warn">' + icon('warning', 17) + '<div><strong>Empty password.</strong> The SSH connection to ' + esc(target) + ' will be attempted with an empty password, as used by default Yocto images.</div></div>'
      : '';
    return flashConfirmShell({
      title: 'Confirm SSH flash',
      desc: 'The image is streamed uncompressed over SSH and written directly to the block device on the board.',
      rows: rows,
      extraNotes: extra,
      warningText: '<strong>The image is written to ' + esc(devicePath) + ' on ' + esc(target) + '.</strong> All data on that device will be permanently overwritten. This cannot be undone.',
      ackText: 'I understand data on ' + devicePath + ' will be overwritten',
      buttonLabel: 'Flash over SSH',
      buttonIcon: 'terminal',
    });
  }

  function rawDumpConfirmHTML() {
    const disk = getSelectedDisk();
    const output = state.outputPath.trim();
    if (!disk || !output) return '';
    const data = getInspectedData();
    const trim = isTrimEffective();
    const last = lastPartition(data);
    const formatNote = (state.compressGzip ? 'GZIP compressed' : 'Raw image') +
      (trim ? ' · trimmed to p' + (last ? last.index : '?') : ' · full disk');
    const serial = String(disk.serial || '').trim();
    const diskSub = physicalDriveLabel(disk) + ' · ' + formatBytes(disk.sizeBytes) + (serial ? ' · SN ' + serial : '');
    const extentRow = trim && data
      ? summaryRowHTML('Image extent', formatBytes(data.trimmedSizeBytes), 'Stops at the end of partition p' + (last ? last.index : '?'))
      : summaryRowHTML('Image extent', formatBytes(disk.sizeBytes), 'Full disk');

    return '<div class="modal-card is-dump" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmDesc" tabindex="-1">' +
      '<div class="modal-accent"></div>' +
      '<div class="modal-body">' +
        '<div class="modal-head">' +
          '<div class="modal-icon">' + icon('drive', 21) + '</div>' +
          '<div><h2 class="modal-title" id="confirmTitle">Confirm dump</h2><p class="modal-desc" id="confirmDesc">The disk will be read from start to finish and saved as an image file.</p></div>' +
        '</div>' +
        '<div class="summary-box">' +
          summaryRowHTML('Source disk', diskTitle(disk), diskSub) +
          summaryRowHTML('Output file', output, formatNote, true) +
          extentRow +
        '</div>' +
        '<div class="dump-note is-safe">' + icon('shield', 17) + '<div><strong>Read-only operation.</strong> Nothing is written to the source disk.</div></div>' +
        '<div class="dump-note">' + icon('info', 17) + '<div>Windows may briefly lock or dismount volumes on <strong>' + esc(physicalDriveLabel(disk)) + '</strong> while the disk is being read. Close any open files on the disk before continuing.</div></div>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="confirm-cancel" data-autofocus>Cancel</button>' +
        '<button type="button" class="btn btn-primary" data-action="confirm-dump">' + icon('drive', 15) + '<span>Dump disk</span></button>' +
      '</div>' +
    '</div>';
  }

  function sshDumpConfirmHTML() {
    const st = state.sshDump;
    const output = state.outputPath.trim();
    const d = sshProbeData('dump');
    if (!output || sshConfigProblem(st) || st.probe.status !== 'ready' || !d || !d.deviceExists) return '';
    const target = hostLabel(st.host, st.username, st.port);
    const full = d.deviceSizeBytes != null ? formatBytes(d.deviceSizeBytes) : 'Unknown size';
    const trim = isTrimEffective();
    const canTrim = sshDumpCanTrim();
    const last = lastPartition(d);
    const formatNote = (state.compressGzip ? 'GZIP compressed' : 'Raw image') +
      (trim ? ' · trimmed to p' + (last ? last.index : '?') : ' · full device');
    const extentRow = trim
      ? summaryRowHTML('Image extent', formatBytes(d.trimmedSizeBytes), 'Stops at the end of partition p' + (last ? last.index : '?') + ' · full device ' + full)
      : summaryRowHTML('Image extent', full, canTrim ? 'Full device · trim is off' : 'Full device');
    const rows = summaryRowHTML('Source device', target, d.devicePath + (d.kernel ? ' · ' + d.kernel : '')) +
      summaryRowHTML('Output file', output, formatNote, true) +
      extentRow;

    return '<div class="modal-card is-dump" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmDesc" tabindex="-1">' +
      '<div class="modal-accent"></div>' +
      '<div class="modal-body">' +
        '<div class="modal-head">' +
          '<div class="modal-icon">' + icon('terminal', 21) + '</div>' +
          '<div><h2 class="modal-title" id="confirmTitle">Confirm SSH dump</h2><p class="modal-desc" id="confirmDesc">The block device is read over SSH from the start to the chosen extent and saved as an image file.</p></div>' +
        '</div>' +
        '<div class="summary-box">' + rows + '</div>' +
        '<div class="dump-note is-safe">' + icon('shield', 17) + '<div><strong>Read-only operation.</strong> Nothing is written to ' + esc(d.devicePath) + '.</div></div>' +
        '<div class="dump-note">' + icon('info', 17) + '<div>Dump speed depends on the network link to <strong>' + esc(target) + '</strong>. Keep the board powered and connected until the dump finishes.</div></div>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="confirm-cancel" data-autofocus>Cancel</button>' +
        '<button type="button" class="btn btn-primary" data-action="confirm-dump">' + icon('drive', 15) + '<span>Dump over SSH</span></button>' +
      '</div>' +
    '</div>';
  }

  function renderConfirm() {
    const confirm = state.confirm;
    if (!confirm) {
      els.modalRoot.innerHTML = '';
      return;
    }
    let html = '';
    if (confirm.kind === 'flash') {
      const t = state.flashTransport;
      if (t === 'raw') html = rawFlashConfirmHTML();
      else if (t === 'uuu') html = uuuFlashConfirmHTML();
      else if (t === 'fastboot') html = fastbootFlashConfirmHTML();
      else html = sshFlashConfirmHTML();
    } else if (confirm.kind === 'dump') {
      html = state.dumpTransport === 'ssh' ? sshDumpConfirmHTML() : rawDumpConfirmHTML();
    }
    if (!html) {
      state.confirm = null;
      els.modalRoot.innerHTML = '';
      return;
    }
    els.modalRoot.innerHTML = html;
  }

  // -------------------------------------------------------------------------
  // Rendering: operation overlay
  // -------------------------------------------------------------------------

  function progressMetricText(p) {
    if (!(p.total > 0)) return '—';
    return formatBytes(p.done) + ' / ' + formatBytes(p.total);
  }

  function opContextHTML(kind, context) {
    if (!context) return '';
    const t = context.transport || 'raw';

    if (kind === 'flash') {
      if (t === 'uuu') {
        return '<div class="op-context">' +
          icon('usb', 13) +
          '<span class="op-context-item">UUU · ' + esc(uuuTargetShort(context.target)) + '</span>' +
          icon('arrowRight', 13) +
          icon('chip', 13) +
          '<span class="op-context-item mono" title="' + esc(context.bootloaderPath) + '">' + esc(basename(context.bootloaderPath) || 'bootloader') + '</span>' +
          icon('arrowRight', 13) +
          icon('image', 13) +
          '<span class="op-context-item mono" title="' + esc(context.imagePath) + '">' + esc(basename(context.imagePath) || 'image') + '</span>' +
        '</div>';
      }
      if (t === 'fastboot') {
        return '<div class="op-context">' +
          icon('bolt', 13) +
          '<span class="op-context-item" title="' + esc(context.deviceLabel) + '">Fastboot · ' + esc(context.deviceLabel) + '</span>' +
          icon('arrowRight', 13) +
          '<span class="op-context-item">partition <span class="mono">' + esc(context.partition) + '</span></span>' +
        '</div>';
      }
      if (t === 'ssh') {
        return '<div class="op-context">' +
          icon('image', 13) +
          '<span class="op-context-item mono" title="' + esc(context.imagePath) + '">' + esc(basename(context.imagePath) || 'image') + '</span>' +
          icon('arrowRight', 13) +
          icon('terminal', 13) +
          '<span class="op-context-item" title="' + esc(context.devicePath) + '">' +
            esc(hostLabel(context.host, context.username, context.port)) + ' · <span class="mono">' + esc(context.devicePath) + '</span>' +
          '</span>' +
        '</div>';
      }
      return '<div class="op-context">' +
        icon('image', 13) +
        '<span class="op-context-item mono" title="' + esc(context.image.path) + '">' + esc(imageName(context.image)) + '</span>' +
        icon('arrowRight', 13) +
        icon('drive', 13) +
        '<span class="op-context-item" title="' + esc(diskTitle(context.disk)) + '">' + esc(diskTitle(context.disk)) + ' · ' + esc(physicalDriveLabel(context.disk)) + '</span>' +
      '</div>';
    }

    if (t === 'ssh') {
      return '<div class="op-context">' +
        icon('terminal', 13) +
        '<span class="op-context-item" title="' + esc(context.devicePath) + '">' +
          esc(hostLabel(context.host, context.username, context.port)) + ' · <span class="mono">' + esc(context.devicePath) + '</span>' +
        '</span>' +
        icon('arrowRight', 13) +
        icon('image', 13) +
        '<span class="op-context-item mono" title="' + esc(context.request.outputPath) + '">' + esc(basename(context.request.outputPath)) + '</span>' +
      '</div>';
    }

    return '<div class="op-context">' +
      icon('drive', 13) +
      '<span class="op-context-item" title="' + esc(diskTitle(context.disk)) + '">' + esc(diskTitle(context.disk)) + ' · ' + esc(physicalDriveLabel(context.disk)) + '</span>' +
      icon('arrowRight', 13) +
      icon('image', 13) +
      '<span class="op-context-item mono" title="' + esc(context.request.outputPath) + '">' + esc(basename(context.request.outputPath)) + '</span>' +
    '</div>';
  }

  function runningOperationHTML(o) {
    const cancelling = o.status === 'cancelling';
    const p = o.progress || emptyProgress();
    const isFlash = o.kind === 'flash';
    const label = isFlash ? 'Flash image' : 'Dump disk';
    const title = cancelling
      ? (isFlash ? 'Cancelling flash…' : 'Cancelling dump…')
      : (isFlash ? 'Flashing image' : 'Dumping disk');
    const phaseText = cancelling ? 'Cancelling' : phaseLabel(p.phase);
    const doneLabel = isFlash ? 'Written' : 'Processed';
    const cancelButton = cancelling
      ? '<button type="button" class="btn btn-secondary" id="opCancelBtn" data-action="cancel-operation" disabled><span class="op-spinner" aria-hidden="true"></span><span>Cancelling…</span></button>'
      : '<button type="button" class="btn btn-secondary" id="opCancelBtn" data-action="cancel-operation">Cancel</button>';
    const cancelHint = cancelling
      ? 'Waiting for the current block to finish safely. This can take a few seconds.'
      : 'Cancellation is cooperative and may take a few seconds.';

    return '<div class="operation-card tone-busy" role="dialog" aria-modal="true" aria-labelledby="opTitle" aria-describedby="opMessage" tabindex="-1">' +
      '<div class="op-accent"></div>' +
      '<div class="op-head">' +
        '<div class="op-icon">' + icon(isFlash ? 'bolt' : 'drive', 23) + '</div>' +
        '<div class="op-headings"><span class="op-eyebrow">' + esc(label) + '</span><h2 class="op-title" id="opTitle">' + esc(title) + '</h2></div>' +
        '<span class="op-phase" id="opPhase">' + esc(phaseText) + '</span>' +
      '</div>' +
      opContextHTML(o.kind, o.context) +
      '<div class="op-progress">' +
        '<div class="op-percent-row">' +
          '<div class="op-percent"><span id="opPercent">' + p.percent.toFixed(1) + '</span><span class="op-percent-sign">%</span></div>' +
          '<div class="op-speed"><span class="op-speed-label">Speed</span><strong id="opSpeed">' + esc(formatSpeed(p.bytesPerSec)) + '</strong></div>' +
        '</div>' +
        '<div class="progress-track" id="opBar" role="progressbar" aria-label="' + esc(label) + ' progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(p.percent) + '">' +
          '<div class="progress-fill" id="opBarFill" style="width:' + p.percent.toFixed(1) + '%"></div>' +
        '</div>' +
        '<div class="op-metrics">' +
          '<div class="op-metric"><span class="op-metric-label" id="opDoneLabel">' + doneLabel + '</span><strong id="opDone">' + esc(progressMetricText(p)) + '</strong></div>' +
          '<div class="op-metric"><span class="op-metric-label">Elapsed</span><strong id="opElapsed">00:00</strong></div>' +
          '<div class="op-metric"><span class="op-metric-label">Remaining</span><strong id="opEta">—</strong></div>' +
        '</div>' +
        '<p class="op-message" id="opMessage">' + esc(p.message || phaseText) + '</p>' +
        '<p class="sr-only" id="opLive" role="status" aria-live="polite" aria-atomic="true">' + esc(cancelling ? 'Cancellation requested. Waiting for the operation to stop.' : title + ' started.') + '</p>' +
      '</div>' +
      '<div class="op-actions">' +
        cancelButton +
        '<span class="op-cancel-hint">' + esc(cancelHint) + '</span>' +
      '</div>' +
    '</div>';
  }

  function resultItemHTML(label, valueHTML, subText, options) {
    const wide = options && options.wide ? ' is-wide' : '';
    const sub = subText ? '<span class="result-sub">' + esc(subText) + '</span>' : '';
    return '<div class="result-item' + wide + '"><span class="result-label">' + esc(label) + '</span><span class="result-value">' + valueHTML + sub + '</span></div>';
  }

  function stateLabelHTML(text, kind) {
    const iconName = kind === 'ok' ? 'checkCircle' : (kind === 'bad' ? 'xCircle' : 'minus');
    return '<span class="result-state is-' + kind + '">' + icon(iconName, 15) + '<span>' + esc(text) + '</span></span>';
  }

  function doneOperationHTML(o) {
    const res = o.result && typeof o.result === 'object' ? o.result : {};
    const isFlash = o.kind === 'flash';
    const t = (o.context && o.context.transport) || 'raw';
    const image = o.context && o.context.image ? o.context.image : null;
    const request = o.context && o.context.request ? o.context.request : {};
    const isRawFlash = isFlash && t === 'raw';
    const hasBmap = Boolean(isRawFlash && image && image.bmapPath);
    const didVerify = Boolean(isRawFlash && hasBmap && request.verifyChecksums);
    const checksumMismatch = Boolean(didVerify && res.checksumOk === false);
    const warnings = Array.isArray(res.warnings)
      ? res.warnings.filter(function (w) { return typeof w === 'string' && w.trim().length > 0; })
      : [];
    const warnTone = checksumMismatch || warnings.length > 0;
    const tone = warnTone ? 'warn' : 'ok';
    const label = isFlash ? 'Flash image' : 'Dump disk';
    const title = isFlash ? 'Flash complete' : 'Dump complete';
    const phaseText = warnTone ? 'Completed with warnings' : 'Complete';
    const headIcon = warnTone ? 'warning' : 'checkCircle';

    let bannerClass = '';
    let bannerIcon = 'checkCircle';
    let bannerText;
    if (isFlash) {
      if (checksumMismatch) {
        bannerClass = ' is-warn';
        bannerIcon = 'warning';
        bannerText = '<strong>Flash finished, but checksum verification reported a mismatch.</strong> Do not boot this disk. Re-flash the image or check the .bmap file, then try again.';
      } else if (warnings.length > 0) {
        bannerClass = ' is-warn';
        bannerIcon = 'warning';
        bannerText = '<strong>Flash completed with warnings.</strong> Review the details below before using the device.';
      } else if (t === 'uuu') {
        bannerText = '<strong>Flash complete.</strong> UUU wrote the bootloader and the image to the target.';
      } else if (t === 'fastboot') {
        bannerText = '<strong>Flash complete.</strong> The image was sent to partition ' + esc(String(res.partition || (o.context && o.context.partition) || '')) + '.';
      } else if (t === 'ssh') {
        bannerText = '<strong>Flash complete.</strong> The image was streamed to the device over SSH.';
      } else {
        bannerText = '<strong>Flash complete.</strong> The image was written successfully.' + (didVerify ? ' Checksums match.' : '');
      }
    } else if (warnings.length > 0) {
      bannerClass = ' is-warn';
      bannerIcon = 'warning';
      bannerText = '<strong>Dump completed with warnings.</strong> Review the details below before using the image.';
    } else if (t === 'ssh') {
      bannerText = '<strong>Dump complete.</strong> The image file is ready to flash to another device.';
    } else {
      bannerText = '<strong>Dump complete.</strong> The image file is ready to flash to another disk.';
    }

    let items = '';
    if (isFlash) {
      if (isRawFlash) {
        items += resultItemHTML('Bytes written', esc(formatBytes(res.bytesWritten)));
        if (didVerify) {
          items += resultItemHTML(
            'Checksum verification',
            stateLabelHTML(res.checksumOk === false ? 'Mismatch' : 'Passed', res.checksumOk === false ? 'bad' : 'ok'),
            'Ranges verified: ' + formatCount(res.rangesVerified)
          );
          items += resultItemHTML('Data verified', esc(formatBytes(res.bytesVerified)));
        } else if (hasBmap) {
          items += resultItemHTML('Checksum verification', stateLabelHTML('Skipped', 'skip'), 'Verification was turned off');
        }
        items += resultItemHTML('Elapsed time', esc(formatDuration(res.elapsedMs)), '', { wide: Boolean(hasBmap && !didVerify) });
      } else if (t === 'fastboot') {
        const ctx = o.context || {};
        const rebootText = ctx.rebootAfter ? (res.rebooted ? 'Yes' : 'No') : 'Not requested';
        const rebootSub = ctx.rebootAfter
          ? (res.rebooted ? 'Device restarted after flashing' : 'Reboot command did not complete')
          : 'Reboot was not requested';
        items += resultItemHTML('Bytes sent', esc(formatBytes(res.bytesWritten)));
        items += resultItemHTML('Partition', esc(String(res.partition || ctx.partition || '')));
        items += resultItemHTML('Rebooted', esc(rebootText), rebootSub);
        items += resultItemHTML('Elapsed time', esc(formatDuration(res.elapsedMs)));
      } else if (t === 'uuu') {
        const ctx = o.context || {};
        items += resultItemHTML('Target', esc(uuuTargetName(res.target || ctx.target)));
        items += resultItemHTML('Bootloader', esc(String(res.bootloaderName || basename(ctx.bootloaderPath) || 'bootloader')));
        items += resultItemHTML('Image', esc(String(res.imageName || basename(ctx.imagePath) || 'image')));
        items += resultItemHTML('Elapsed time', esc(formatDuration(res.elapsedMs)));
      } else {
        // SSH flash: no checksum or bmap verification rows.
        items += resultItemHTML('Bytes written', esc(formatBytes(res.bytesWritten)));
        items += resultItemHTML('Elapsed time', esc(formatDuration(res.elapsedMs)), '', { wide: true });
      }
    } else {
      items += resultItemHTML('Bytes written', esc(formatBytes(res.bytesWritten)));
      if (request.compressGzip) {
        items += resultItemHTML('Uncompressed size', esc(formatBytes(res.uncompressedBytes)));
      }
      items += resultItemHTML('Elapsed time', esc(formatDuration(res.elapsedMs)), '', { wide: Boolean(request.compressGzip) });
    }

    let warningHTML = '';
    if (warnings.length > 0) {
      warningHTML = '<div class="op-warning">' + icon('warning', 17) +
        '<div class="op-warning-body"><span class="op-warning-title">Warnings</span><ul class="op-warning-list">' +
          warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') +
        '</ul></div>' +
      '</div>';
    }

    let logHTML = '';
    if (isFlash && t === 'uuu') {
      const tail = Array.isArray(res.logTail)
        ? res.logTail.filter(function (line) { return typeof line === 'string'; })
        : [];
      if (tail.length > 0) {
        logHTML = '<details class="uuu-log"><summary>UUU log (tail)</summary><pre>' + esc(tail.join('\n')) + '</pre></details>';
      }
    }

    const againButton = isFlash
      ? '<button type="button" class="btn btn-secondary" data-action="operation-again">Flash another</button>'
      : '';

    return '<div class="operation-card tone-' + tone + '" role="dialog" aria-modal="true" aria-labelledby="opTitle" aria-describedby="opSummary" tabindex="-1">' +
      '<div class="op-accent"></div>' +
      '<div class="op-head">' +
        '<div class="op-icon">' + icon(headIcon, 23) + '</div>' +
        '<div class="op-headings"><span class="op-eyebrow">' + esc(label) + '</span><h2 class="op-title" id="opTitle">' + esc(title) + '</h2></div>' +
        '<span class="op-phase">' + esc(phaseText) + '</span>' +
      '</div>' +
      opContextHTML(o.kind, o.context) +
      '<div class="result-banner' + bannerClass + '" id="opSummary">' + icon(bannerIcon, 17) + '<div>' + bannerText + '</div></div>' +
      '<div class="result-grid">' + items + '</div>' +
      warningHTML +
      logHTML +
      '<div class="op-actions is-end">' + againButton +
        '<button type="button" class="btn btn-primary op-primary" data-action="operation-done" data-autofocus>Done</button>' +
      '</div>' +
    '</div>';
  }

  function errorOperationHTML(o) {
    const cancelled = o.status === 'cancelled';
    const isFlash = o.kind === 'flash';
    const t = (o.context && o.context.transport) || 'raw';
    const tone = cancelled ? 'warn' : 'danger';
    const label = isFlash ? 'Flash image' : 'Dump disk';
    const title = cancelled ? 'Operation cancelled' : (isFlash ? 'Flash failed' : 'Dump failed');
    const phaseText = cancelled ? 'Cancelled' : 'Failed';
    let errorTitle;
    if (cancelled) errorTitle = 'The operation was stopped before it finished.';
    else if (isFlash) {
      if (t === 'uuu') errorTitle = 'UUU could not write the bootloader and image.';
      else if (t === 'fastboot') errorTitle = 'The image could not be sent to the partition.';
      else if (t === 'ssh') errorTitle = 'The image could not be written over SSH.';
      else errorTitle = 'The image could not be written.';
    } else {
      errorTitle = t === 'ssh' ? 'The device could not be read over SSH.' : 'The disk could not be dumped.';
    }
    const message = o.error || 'Unknown error.';
    const dismissAuto = cancelled ? ' data-autofocus' : '';
    const retryAuto = cancelled ? '' : ' data-autofocus';

    return '<div class="operation-card tone-' + tone + '" role="alertdialog" aria-modal="true" aria-labelledby="opTitle" aria-describedby="opErrorText" tabindex="-1">' +
      '<div class="op-accent"></div>' +
      '<div class="op-head">' +
        '<div class="op-icon">' + icon(cancelled ? 'alertCircle' : 'xCircle', 23) + '</div>' +
        '<div class="op-headings"><span class="op-eyebrow">' + esc(label) + '</span><h2 class="op-title" id="opTitle">' + esc(title) + '</h2></div>' +
        '<span class="op-phase">' + phaseText + '</span>' +
      '</div>' +
      opContextHTML(o.kind, o.context) +
      '<div class="op-error-box">' + icon(cancelled ? 'alertCircle' : 'xCircle', 19) +
        '<div class="op-error-body"><span class="op-error-title">' + esc(errorTitle) + '</span><p class="op-error-message" id="opErrorText">' + esc(message) + '</p></div>' +
      '</div>' +
      '<div class="op-actions is-end">' +
        '<button type="button" class="btn btn-secondary" data-action="operation-dismiss"' + dismissAuto + '>Dismiss</button>' +
        '<button type="button" class="btn btn-primary" data-action="operation-retry"' + retryAuto + '>' + icon('refresh', 15) + '<span>' + (cancelled ? 'Start over' : 'Retry') + '</span></button>' +
      '</div>' +
    '</div>';
  }

  function renderOperation() {
    const o = state.operation;
    if (o.status === 'idle') {
      els.operationLayer.innerHTML = '';
      return;
    }
    if (o.status === 'running' || o.status === 'cancelling') {
      els.operationLayer.innerHTML = runningOperationHTML(o);
      updateOperationClock();
      return;
    }
    if (o.status === 'done') {
      els.operationLayer.innerHTML = doneOperationHTML(o);
      return;
    }
    els.operationLayer.innerHTML = errorOperationHTML(o);
  }

  // -------------------------------------------------------------------------
  // Focus helpers and layer management
  // -------------------------------------------------------------------------

  function focusAutofocus(root) {
    if (!root) return;
    let target = root.querySelector('[data-autofocus]:not([disabled])');
    if (!target) target = root.querySelector('[tabindex="-1"]');
    if (target && typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch (_) {
        target.focus();
      }
    }
  }

  function describeFocusTarget(el) {
    if (!el || !(el instanceof Element)) return null;
    if (el.id) return { id: el.id };
    const action = el.getAttribute('data-action');
    if (!action) return null;
    const descriptor = { action: action };
    if (el.dataset.view) descriptor.view = el.dataset.view;
    if (el.dataset.diskIndex != null) descriptor.diskIndex = el.dataset.diskIndex;
    return descriptor;
  }

  function captureFocusOrigin() {
    const active = document.activeElement;
    if (!active || active === document.body) return;
    if (active.closest('#modalRoot, #operationLayer')) return;
    const descriptor = describeFocusTarget(active);
    if (descriptor) lastFocusBeforeLayer = descriptor;
  }

  function findFocusTarget(descriptor) {
    if (!descriptor) return null;
    if (descriptor.id) return document.getElementById(descriptor.id);
    if (!descriptor.action) return null;
    if (descriptor.view) {
      return document.querySelector('button[data-action="' + descriptor.action + '"][data-view="' + descriptor.view + '"]');
    }
    const visibleView = document.getElementById('view-' + state.view);
    if (descriptor.diskIndex != null) {
      const byDisk = visibleView
        ? visibleView.querySelector('button[data-action="' + descriptor.action + '"][data-disk-index="' + descriptor.diskIndex + '"]')
        : null;
      if (byDisk) return byDisk;
    }
    const scoped = visibleView ? visibleView.querySelector('button[data-action="' + descriptor.action + '"]') : null;
    if (scoped) return scoped;
    return document.querySelector('button[data-action="' + descriptor.action + '"]');
  }

  function restoreFocusAfterLayer() {
    const descriptor = lastFocusBeforeLayer;
    lastFocusBeforeLayer = null;
    let target = findFocusTarget(descriptor);
    if (target && target.disabled) target = null;
    if (!target || !target.isConnected) {
      const view = document.getElementById('view-' + state.view);
      const action = state.view === 'flash' ? 'open-flash-confirm' : 'open-dump-confirm';
      const primary = view ? view.querySelector('button[data-action="' + action + '"]') : null;
      target = primary && !primary.disabled ? primary : null;
    }
    if (!target || !target.isConnected || target.disabled) {
      target = state.view === 'flash' ? els.tabFlash : els.tabDump;
    }
    if (target && typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch (_) {
        target.focus();
      }
    }
  }

  function openConfirm(kind) {
    if (isBusy()) return;
    if (kind === 'flash') {
      if (!flashReadiness().ready) return;
    } else if (kind === 'dump') {
      if (!dumpReadiness().ready) return;
    } else {
      return;
    }
    captureFocusOrigin();
    state.confirm = { kind: kind };
    renderConfirm();
    if (!state.confirm) return; // data disappeared between the guard and render
    syncLayers();
    focusAutofocus(els.modalRoot);
  }

  function closeConfirm(options) {
    if (!state.confirm) return;
    state.confirm = null;
    renderConfirm();
    syncLayers();
    if (!options || options.restoreFocus !== false) restoreFocusAfterLayer();
  }

  function getActiveLayer() {
    if (!els.modalRoot.hidden) return els.modalRoot;
    if (!els.operationLayer.hidden) return els.operationLayer;
    return null;
  }

  // -------------------------------------------------------------------------
  // Toasts
  // -------------------------------------------------------------------------

  function renderToasts() {
    els.toastRoot.innerHTML = toasts.map(function (toast) {
      const iconName = toast.type === 'error' ? 'alertCircle' : (toast.type === 'success' ? 'checkCircle' : 'info');
      return '<div class="toast is-' + toast.type + '" data-toast-id="' + toast.id + '">' +
        icon(iconName, 17) +
        '<div class="toast-msg">' + esc(toast.message) + '</div>' +
        '<button type="button" class="toast-close" data-action="dismiss-toast" data-toast-id="' + toast.id + '" aria-label="Dismiss notification" title="Dismiss">' + icon('x', 13) + '</button>' +
      '</div>';
    }).join('');
  }

  function addToast(type, message) {
    const kind = (type === 'error' || type === 'success' || type === 'info') ? type : 'info';
    const text = String(message == null ? '' : message).trim();
    if (!text) return;
    const id = ++toastSeq;
    toasts.push({ id: id, type: kind, message: text });
    renderToasts();
    const timeoutId = window.setTimeout(function () { removeToast(id); }, kind === 'error' ? 9000 : 5500);
    toastTimers.set(id, timeoutId);
  }

  function removeToast(id) {
    const n = Number(id);
    const timer = toastTimers.get(n);
    if (timer) {
      window.clearTimeout(timer);
      toastTimers.delete(n);
    }
    const before = toasts.length;
    toasts = toasts.filter(function (t) { return t.id !== n; });
    if (toasts.length !== before) renderToasts();
  }

  // -------------------------------------------------------------------------
  // Disk loading and inspection
  // -------------------------------------------------------------------------

  function normalizeDisk(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const index = Number(raw.index);
    if (!Number.isFinite(index)) return null;
    return {
      index: index,
      path: String(raw.path || ''),
      model: String(raw.model || ''),
      vendor: String(raw.vendor || ''),
      serial: String(raw.serial || ''),
      busType: String(raw.busType || 'Unknown'),
      sizeBytes: num(raw.sizeBytes),
      sectorSize: num(raw.sectorSize) || 512,
      isCandidate: Boolean(raw.isCandidate),
    };
  }

  function normalizeInspect(raw, disk) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const partitions = Array.isArray(src.partitions)
      ? src.partitions.map(function (p, i) {
          const entry = p && typeof p === 'object' ? p : {};
          return {
            index: entry.index != null ? Number(entry.index) : i + 1,
            startBytes: num(entry.startBytes),
            sizeBytes: num(entry.sizeBytes),
            type: String(entry.type || 'Unknown'),
          };
        }).sort(function (a, b) { return num(a.index) - num(b.index); })
      : [];
    return {
      index: src.index != null ? Number(src.index) : disk.index,
      fullSizeBytes: num(src.fullSizeBytes) || num(disk.sizeBytes),
      trimmedSizeBytes: num(src.trimmedSizeBytes),
      hasPartitionTable: Boolean(src.hasPartitionTable),
      partitions: partitions,
    };
  }

  function normalizeImage(raw, requestedPath) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const path = String(src.path || requestedPath || '');
    return {
      path: path,
      fileName: String(src.fileName || basename(path) || 'image'),
      compressed: Boolean(src.compressed),
      fileSizeBytes: num(src.fileSizeBytes),
      imageSizeBytes: num(src.imageSizeBytes),
      bmapPath: src.bmapPath ? String(src.bmapPath) : null,
      bmapBlockSize: src.bmapBlockSize == null ? null : num(src.bmapBlockSize),
      bmapBlocks: src.bmapBlocks == null ? null : num(src.bmapBlocks),
      bmapMappedBlocks: src.bmapMappedBlocks == null ? null : num(src.bmapMappedBlocks),
      bmapChecksumValid: typeof src.bmapChecksumValid === 'boolean' ? src.bmapChecksumValid : null,
    };
  }

  async function refreshDisks() {
    if (isBusy()) return;
    const token = ++state.disksToken;
    state.disksLoading = true;
    state.diskError = null;
    renderAll();

    try {
      const raw = await api.listDisks();
      if (token !== state.disksToken) return;
      const disks = Array.isArray(raw)
        ? raw.map(normalizeDisk).filter(Boolean)
        : [];
      state.disks = disks;
      state.disksLoading = false;
      state.diskError = null;

      const lostSelection = reconcileSelectionAfterRefresh();
      let closedConfirm = false;
      if (lostSelection && state.confirm) {
        state.confirm = null;
        closedConfirm = true;
      }
      renderAll({ keepOperation: true });
      if (closedConfirm) {
        restoreFocusAfterLayer();
        addToast('info', 'The selected disk is no longer available. The confirmation was closed.');
      } else if (lostSelection && !isBusy() && state.operation.status === 'idle') {
        addToast('info', 'The previously selected disk is no longer available.');
      }
    } catch (err) {
      if (token !== state.disksToken) return;
      state.disksLoading = false;
      state.diskError = errMessage(err) || 'Unknown error while scanning disks.';
      addToast('error', 'Could not list disks: ' + state.diskError);
      renderAll({ keepOperation: true });
    }
  }

  function reconcileSelectionAfterRefresh() {
    const selected = getSelectedDisk();
    if (state.selectedDiskIndex != null && !selected) {
      state.selectedDiskIndex = null;
      state.inspectToken += 1;
      state.inspect = idleInspect();
      syncDefaultOutput();
      return true;
    }
    if (selected) {
      const key = diskSignature(selected);
      if (state.inspect.diskKey !== key || state.inspect.index !== selected.index) {
        inspectSelectedDisk(selected, { force: true });
      }
    }
    return false;
  }

  async function inspectSelectedDisk(disk, options) {
    if (!disk || !disk.isCandidate) return;
    const force = Boolean(options && options.force);
    const key = diskSignature(disk);
    if (!force && state.inspect.diskKey === key && state.inspect.status !== 'error') return;

    const token = ++state.inspectToken;
    state.inspect = { index: disk.index, diskKey: key, status: 'loading', data: null, error: null };
    // keepOperation makes this safe to call from background refresh/inspection while an overlay is open.
    renderAll({ keepOperation: true });

    try {
      const raw = await api.inspectDisk(disk.index);
      if (token !== state.inspectToken) return;
      const current = getSelectedDisk();
      if (!current || current.index !== disk.index || diskSignature(current) !== key) return;
      state.inspect = {
        index: disk.index,
        diskKey: key,
        status: 'ready',
        data: normalizeInspect(raw, disk),
        error: null,
      };
    } catch (err) {
      if (token !== state.inspectToken) return;
      const current = getSelectedDisk();
      if (!current || current.index !== disk.index) return;
      state.inspect = {
        index: disk.index,
        diskKey: key,
        status: 'error',
        data: null,
        error: errMessage(err) || 'Could not inspect the disk.',
      };
      addToast('error', 'Could not inspect ' + physicalDriveLabel(disk) + ': ' + state.inspect.error);
    }
    renderAll({ keepOperation: true });
  }

  function selectDisk(index) {
    if (isBusy()) return;
    const disk = state.disks.find(function (d) { return d.index === index; });
    if (!disk || !disk.isCandidate) return;
    if (state.selectedDiskIndex === index) return;

    state.selectedDiskIndex = index;
    syncDefaultOutput();
    inspectSelectedDisk(disk, { force: true });
  }

  function retryInspect() {
    if (isBusy()) return;
    const disk = getSelectedDisk();
    if (!disk) return;
    state.pendingFocusDiskIndex = disk.index;
    inspectSelectedDisk(disk, { force: true });
  }

  // -------------------------------------------------------------------------
  // Image selection and probing
  // -------------------------------------------------------------------------

  function clearImage() {
    if (isBusy()) return;
    state.imageToken += 1;
    state.image = { status: 'empty', path: null, data: null, error: null };
    renderAll();
  }

  async function probeImage(path) {
    if (isBusy()) return;
    const token = ++state.imageToken;
    state.image = { status: 'probing', path: path, data: null, error: null };
    renderAll();

    try {
      const raw = await api.probeImage(path);
      if (token !== state.imageToken) return;
      state.image = { status: 'ready', path: path, data: normalizeImage(raw, path), error: null };
    } catch (err) {
      if (token !== state.imageToken) return;
      const message = errMessage(err) || 'Could not read the image metadata.';
      state.image = { status: 'error', path: path, data: null, error: message };
      addToast('error', 'Could not inspect image: ' + message);
    }
    renderAll();
  }

  async function chooseImage() {
    if (isBusy() || state.pickingImage) return;
    state.pickingImage = true;
    try {
      const path = await api.pickImageFile();
      if (path) await probeImage(path);
    } catch (err) {
      addToast('error', 'Could not open the image picker: ' + (errMessage(err) || 'unknown error'));
    } finally {
      state.pickingImage = false;
    }
  }

  function handleDrop(event) {
    const zone = event.target instanceof Element ? event.target.closest('[data-dropzone]') : null;
    if (!zone) return;
    event.preventDefault();
    zone.classList.remove('is-dragover');
    if (isBusy()) return;

    const files = event.dataTransfer ? event.dataTransfer.files : null;
    if (!files || files.length === 0) return;
    const file = files[0];
    const path = file && typeof file.path === 'string' && file.path ? file.path : null;
    if (!path) {
      addToast('info', 'Could not read the dropped file path. Use "Choose image" instead.');
      return;
    }
    probeImage(path);
  }

  function handleOutputInput() {
    if (isBusy()) return;
    const value = els.dumpOutputPath.value;
    state.outputPath = value;
    state.outputTouched = value.trim().length > 0;
    renderDumpOutput();
    renderDumpOptions();
  }

  function handleOutputBlur() {
    if (isBusy()) return;
    if (!els.dumpOutputPath.value.trim()) {
      state.outputTouched = false;
      syncDefaultOutput();
      renderAll();
    }
  }

  async function browseOutput() {
    if (isBusy() || state.browsingOutput) return;
    const defaultName = state.outputPath.trim() ? basename(state.outputPath.trim()) : suggestedOutputName();
    state.browsingOutput = true;
    try {
      const picked = await api.pickOutputFile(defaultName || suggestedOutputName());
      if (typeof picked === 'string' && picked) {
        state.outputPath = picked;
        state.outputTouched = true;
        renderAll();
      }
    } catch (err) {
      addToast('error', 'Could not open the save dialog: ' + (errMessage(err) || 'unknown error'));
    } finally {
      state.browsingOutput = false;
      renderDumpOutput();
    }
  }

  // -------------------------------------------------------------------------
  // Transport switching and per-transport actions
  // -------------------------------------------------------------------------

  function setFlashTransport(id) {
    if (isBusy()) return;
    if (id !== 'raw' && id !== 'uuu' && id !== 'fastboot' && id !== 'ssh') return;
    if (state.flashTransport === id) return;
    state.flashTransport = id;
    renderAll();
    focusTransportOption('flash', id);
    if (id === 'uuu' && !state.uuu.autoProbed) {
      state.uuu.autoProbed = true;
      runUuuProbe();
    } else if (id === 'fastboot' && state.fastboot.listStatus === 'idle') {
      loadFastbootDevices();
    }
  }

  function setDumpTransport(id) {
    if (isBusy()) return;
    if (id !== 'raw' && id !== 'ssh') return;
    if (state.dumpTransport === id) return;
    state.dumpTransport = id;
    syncDefaultOutput();
    renderAll();
    focusTransportOption('dump', id);
  }

  // ---- UUU ----

  function syncUuuButtons() {
    const st = state.uuu;
    const busy = isBusy();
    const downloading = st.downloading;
    const checking = st.probe.status === 'checking';
    const input = document.getElementById('uuuExecInput');
    if (input) input.disabled = busy || downloading;
    const browse = document.querySelector('button[data-action="uuu-browse-exec"]');
    if (browse) browse.disabled = busy || downloading;
    const check = document.querySelector('button[data-action="uuu-check-exec"]');
    if (check) {
      check.disabled = busy || downloading || checking;
      check.innerHTML = (checking ? '<span class="spinner spinner-sm" aria-hidden="true"></span>' : icon('refresh', 14)) + '<span>Check</span>';
    }
    const download = document.querySelector('#flashTargetAlt .btn-uuu-download');
    if (download) {
      const visible = uuuDownloadVisible();
      download.hidden = !visible;
      download.disabled = !visible || busy || downloading;
      if (downloading) download.setAttribute('aria-busy', 'true');
      else download.removeAttribute('aria-busy');
      download.innerHTML = uuuDownloadButtonInnerHTML();
    }
  }

  function updateUuuExtras() {
    const el = document.getElementById('uuuExtras');
    if (el) el.innerHTML = uuuProbeStripHTML();
    syncUuuButtons();
  }

  async function runUuuProbe() {
    if (isBusy()) return;
    const st = state.uuu;
    if (st.probe.status === 'checking' || st.downloading) return;
    const execPath = st.executablePath.trim();
    const forPath = execPath || null;
    if (st.probe.status === 'ready' && st.probe.found && st.probe.forPath === forPath) return;
    const token = ++st.probeToken;
    st.downloadError = null;
    st.probe = { status: 'checking', found: false, path: null, version: null, message: '', error: null, forPath: forPath };
    updateUuuExtras();
    renderDerived();

    try {
      const raw = await api.probeUuu(forPath);
      if (token !== st.probeToken) return;
      const src = raw && typeof raw === 'object' ? raw : {};
      const found = Boolean(src.found);
      st.probe = {
        status: found ? 'ready' : 'notfound',
        found: found,
        path: src.path ? String(src.path) : null,
        version: src.version ? String(src.version) : null,
        message: String(src.message || (found ? '' : UUU_NOT_FOUND_MESSAGE)),
        error: null,
        forPath: forPath,
      };
      if (found && src.path) rememberUuuPath(src.path);
      if (!found) addToast('info', 'UUU executable not found. Use Download UUU to fetch it.');
    } catch (err) {
      if (token !== st.probeToken) return;
      st.probe = {
        status: 'error',
        found: false,
        path: null,
        version: null,
        message: '',
        error: errMessage(err) || 'Could not check the UUU executable.',
        forPath: forPath,
      };
      addToast('error', 'Could not check the UUU executable: ' + st.probe.error);
    }
    if (state.flashTransport === 'uuu') {
      updateUuuExtras();
      renderDerived();
      revealElement(document.getElementById('uuuExtras'));
    }
  }

  async function downloadUuu() {
    if (isBusy()) return;
    const st = state.uuu;
    if (st.downloading) return;
    st.downloading = true;
    st.downloadError = null;
    updateUuuExtras();
    renderDerived();

    try {
      const raw = await api.downloadUuu();
      const src = raw && typeof raw === 'object' ? raw : {};
      const found = Boolean(src.found);
      st.downloading = false;
      st.probeToken += 1;
      const nextPath = found && src.path ? String(src.path) : null;
      st.probe = {
        status: found ? 'ready' : 'notfound',
        found: found,
        path: nextPath,
        version: src.version ? String(src.version) : null,
        message: String(src.message || (found ? 'UUU is ready.' : UUU_NOT_FOUND_MESSAGE)),
        error: null,
        forPath: nextPath ? nextPath.trim() : (st.executablePath.trim() || null),
      };
      if (found && nextPath) {
        st.executablePath = nextPath;
        const input = document.getElementById('uuuExecInput');
        if (input) input.value = nextPath;
        rememberUuuPath(nextPath);
        addToast('success', 'UUU downloaded and ready.');
      } else {
        addToast('info', st.probe.message);
      }
    } catch (err) {
      st.downloading = false;
      st.downloadError = errMessage(err) || 'Could not download uuu.exe.';
      addToast('error', 'Could not download uuu.exe: ' + st.downloadError);
    }
    updateUuuExtras();
    renderDerived();
    if (state.flashTransport === 'uuu') revealElement(document.getElementById('uuuExtras'));
  }

  function handleUuuExecInput(target) {
    if (isBusy()) return;
    const st = state.uuu;
    st.executablePath = target.value;
    st.downloadError = null;
    const key = target.value.trim() || null;
    if (st.probe.forPath !== key) {
      st.probeToken += 1;
      st.probe = { status: 'idle', found: false, path: null, version: null, message: '', error: null, forPath: key };
    }
    updateUuuExtras();
    renderDerived();
  }

  async function chooseUuuExecutable() {
    if (isBusy() || state.uuu.pickingExec || state.uuu.downloading) return;
    state.uuu.pickingExec = true;
    try {
      const picked = await api.pickExecutableFile();
      if (typeof picked === 'string' && picked) {
        state.uuu.executablePath = picked;
        state.uuu.downloadError = null;
        state.uuu.probeToken += 1;
        state.uuu.probe = { status: 'idle', found: false, path: null, version: null, message: '', error: null, forPath: picked.trim() || null };
        renderFlashTarget();
        if (state.flashTransport === 'uuu') renderDerived();
        runUuuProbe();
      }
    } catch (err) {
      addToast('error', 'Could not open the executable picker: ' + (errMessage(err) || 'unknown error'));
    } finally {
      state.uuu.pickingExec = false;
    }
  }

  async function chooseBootloader() {
    if (isBusy() || state.uuu.pickingBootloader) return;
    state.uuu.pickingBootloader = true;
    try {
      const picked = await api.pickBootloaderFile();
      if (typeof picked === 'string' && picked) {
        state.uuu.bootloaderPath = picked;
        renderFlashTarget();
        if (state.flashTransport === 'uuu') {
          renderDerived();
          revealElement(document.querySelector('#flashTargetAlt .file-pick'));
        }
        refocusSelector('button[data-action="uuu-choose-bootloader"]');
      }
    } catch (err) {
      addToast('error', 'Could not open the bootloader picker: ' + (errMessage(err) || 'unknown error'));
    } finally {
      state.uuu.pickingBootloader = false;
    }
  }

  function setUuuTarget(value) {
    if (isBusy()) return;
    const next = value === 'sd' ? 'sd' : 'emmc';
    if (state.uuu.target === next) return;
    state.uuu.target = next;
    renderFlashTarget();
    if (state.flashTransport === 'uuu') renderDerived();
    refocusSelector('button[data-action="uuu-set-target"][data-uuu-target="' + next + '"]');
  }

  // ---- Fastboot ----

  function normalizeFastbootDevice(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const vendorId = Number(raw.vendorId);
    const productId = Number(raw.productId);
    const serial = String(raw.serial || '');
    const id = String(raw.id || '').trim() || ('usb:' + hex4(Number.isFinite(vendorId) ? vendorId : 0) + ':' + hex4(Number.isFinite(productId) ? productId : 0) + ':' + serial);
    return {
      id: id,
      vendorId: Number.isFinite(vendorId) ? vendorId : 0,
      productId: Number.isFinite(productId) ? productId : 0,
      product: String(raw.product || ''),
      serial: serial,
    };
  }

  function normalizeFastbootProbe(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const partitions = Array.isArray(src.partitions)
      ? src.partitions.map(function (p) {
          const entry = p && typeof p === 'object' ? p : {};
          return {
            name: entry.name == null ? '' : String(entry.name),
            sizeBytes: entry.sizeBytes == null ? null : num(entry.sizeBytes),
            type: String(entry.type || ''),
          };
        }).filter(function (p) { return p.name.length > 0; })
      : [];
    return {
      product: String(src.product || ''),
      serial: String(src.serial || ''),
      bootloaderVersion: String(src.bootloaderVersion || ''),
      protocolVersion: String(src.protocolVersion || ''),
      partitions: partitions,
    };
  }

  function updateFastbootExtras() {
    const el = document.getElementById('fastbootExtras');
    if (el) el.innerHTML = fastbootExtrasHTML();
  }

  async function loadFastbootDevices() {
    if (isBusy()) return;
    const st = state.fastboot;
    const token = ++st.listToken;
    st.listStatus = 'loading';
    st.listError = null;
    if (state.flashTransport === 'fastboot') {
      renderFlashTarget();
      renderDerived();
    }

    try {
      const raw = await api.listFastbootDevices();
      if (token !== st.listToken) return;
      const list = Array.isArray(raw) ? raw.map(normalizeFastbootDevice).filter(Boolean) : [];
      st.devices = list;
      st.listStatus = 'ready';
      st.listError = null;
      if (st.selectedId && !list.some(function (d) { return d.id === st.selectedId; })) {
        st.selectedId = null;
        st.probeToken += 1;
        st.probe = { status: 'idle', deviceId: null, data: null, error: null };
      }
    } catch (err) {
      if (token !== st.listToken) return;
      st.listStatus = 'error';
      st.listError = errMessage(err) || 'Unknown error while listing fastboot devices.';
      addToast('error', 'Could not list fastboot devices: ' + st.listError);
    }
    if (state.flashTransport === 'fastboot') {
      renderFlashTarget();
      renderDerived();
      if (st.selectedId && (st.probe.status !== 'ready' || st.probe.deviceId !== st.selectedId)) {
        probeFastbootDevice();
      }
    }
  }

  async function probeFastbootDevice() {
    if (isBusy()) return;
    const st = state.fastboot;
    const id = st.selectedId;
    if (!id) return;
    const token = ++st.probeToken;
    st.probe = { status: 'loading', deviceId: id, data: null, error: null };
    if (state.flashTransport === 'fastboot') {
      updateFastbootExtras();
      renderDerived();
    }

    try {
      const raw = await api.probeFastbootDevice(id);
      if (token !== st.probeToken || st.selectedId !== id) return;
      st.probe = { status: 'ready', deviceId: id, data: normalizeFastbootProbe(raw), error: null };
    } catch (err) {
      if (token !== st.probeToken || st.selectedId !== id) return;
      st.probe = { status: 'error', deviceId: id, data: null, error: errMessage(err) || 'Could not read the fastboot device.' };
    }
    if (state.flashTransport === 'fastboot') {
      updateFastbootExtras();
      renderDerived();
      revealElement(document.getElementById('fastbootExtras'));
    }
  }

  function updateFastbootZadigUI() {
    const status = document.getElementById('fastbootZadigStatus');
    if (status) status.innerHTML = fastbootZadigStatusHTML();
    const btn = document.querySelector('button[data-action="fastboot-zadig"]');
    if (btn) {
      const pending = fastbootZadigPending();
      btn.disabled = isBusy() || pending;
      if (pending) btn.setAttribute('aria-busy', 'true');
      else btn.removeAttribute('aria-busy');
      btn.innerHTML = fastbootZadigButtonInnerHTML();
    }
    renderDerived();
    if (state.flashTransport !== 'fastboot') return;
    revealElement(status);
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const retry = status ? status.querySelector('button[data-action="fastboot-zadig"]:not([disabled])') : null;
    if (retry) {
      try { retry.focus({ preventScroll: true }); } catch (_) { retry.focus(); }
    } else {
      refocusSelector('button[data-action="fastboot-zadig"]');
    }
  }

  async function downloadZadig() {
    if (isBusy()) return;
    const st = state.fastboot;
    if (st.zadig.status === 'downloading') return;
    const token = ++st.zadigToken;
    st.zadig = { status: 'downloading', path: st.zadig.path, launched: false, message: '', error: null };
    updateFastbootZadigUI();

    try {
      const raw = await api.downloadZadig();
      if (token !== st.zadigToken) return;
      const src = raw && typeof raw === 'object' ? raw : {};
      const launched = Boolean(src.launched);
      st.zadig = {
        status: 'done',
        path: src.path ? String(src.path) : null,
        launched: launched,
        message: String(src.message || ZADIG_FALLBACK_MESSAGE),
        error: null,
      };
      addToast('success', launched ? 'Zadig was downloaded and opened.' : 'Zadig was downloaded.');
    } catch (err) {
      if (token !== st.zadigToken) return;
      st.zadig = {
        status: 'error',
        path: st.zadig.path,
        launched: false,
        message: '',
        error: errMessage(err) || 'Could not download Zadig.',
      };
      addToast('error', 'Could not download Zadig: ' + st.zadig.error);
    }
    updateFastbootZadigUI();
  }

  function selectFastbootDevice(id) {
    if (isBusy()) return;
    const st = state.fastboot;
    const value = String(id || '');
    if (!value) return;
    if (st.selectedId === value && st.probe.status !== 'error' && st.probe.status !== 'idle') return;
    st.selectedId = value;
    renderFlashTarget();
    if (state.flashTransport === 'fastboot') renderDerived();
    refocusSelector('button[data-action="fastboot-select-device"][data-device-id="' + cssEscape(value) + '"]');
    probeFastbootDevice();
  }

  function pickFastbootPartition(name) {
    if (isBusy()) return;
    const value = String(name == null ? '' : name);
    state.fastboot.partition = value;
    const input = document.getElementById('fastbootPartitionInput');
    if (input) input.value = value;
    const root = document.getElementById('fastbootExtras');
    if (root) {
      Array.prototype.forEach.call(root.querySelectorAll('button[data-partition-name]'), function (chip) {
        chip.classList.toggle('is-picked', chip.getAttribute('data-partition-name') === value.trim());
      });
    }
    renderFlashOptions();
    renderStatus();
  }

  // ---- SSH (flash + dump) ----

  function normalizeSshClientInfo(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const found = Boolean(src.found);
    return {
      found: found,
      path: src.path ? String(src.path) : null,
      version: src.version ? String(src.version) : null,
      message: String(src.message || (found ? 'Windows OpenSSH Client is available.' : SSH_CLIENT_NOT_FOUND_FALLBACK)),
    };
  }

  function applySshClientInfo(raw) {
    const sc = state.sshClient;
    const info = normalizeSshClientInfo(raw);
    sc.info = info;
    sc.error = null;
    sc.errorKind = null;
    sc.status = info.found ? 'ready' : 'missing';
  }

  function syncSshTestButton(scope, btn) {
    if (!btn) return;
    const st = sshScopeState(scope);
    const testing = st.probe.status === 'testing';
    btn.disabled = isBusy() || testing || !sshClientReady();
    if (testing) btn.setAttribute('aria-busy', 'true');
    else btn.removeAttribute('aria-busy');
    btn.innerHTML = (testing ? '<span class="spinner spinner-sm" aria-hidden="true"></span>' : icon('network', 15)) +
      '<span>' + (testing ? 'Testing…' : 'Test connection') + '</span>';
  }

  function updateSshClientUI() {
    const active = document.activeElement;
    let activeScope = null;
    ['flash', 'dump'].forEach(function (scope) {
      const slot = document.getElementById(sshClientSlotId(scope));
      if (slot && active && slot.contains(active)) activeScope = scope;
    });

    const html = sshClientStripHTML();
    const noteText = sshTestNoteText();
    ['flash', 'dump'].forEach(function (scope) {
      const slot = document.getElementById(sshClientSlotId(scope));
      if (slot) slot.innerHTML = html;
      const note = document.getElementById(sshTestNoteId(scope));
      if (note) note.textContent = noteText;
      const btn = document.querySelector('button[data-action="ssh-test"][data-ssh-scope="' + scope + '"]');
      syncSshTestButton(scope, btn);
    });
    renderDerived();

    if (!activeScope) return;
    const slot = document.getElementById(sshClientSlotId(activeScope));
    const stripBtn = slot ? slot.querySelector('button:not([disabled])') : null;
    const testBtn = document.querySelector('button[data-action="ssh-test"][data-ssh-scope="' + activeScope + '"]');
    const target = stripBtn || (testBtn && !testBtn.disabled ? testBtn : null);
    if (target) {
      try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
    }
  }

  async function checkSshClient() {
    const sc = state.sshClient;
    if (sc.pending) return;
    const token = ++sc.token;
    sc.pending = true;
    sc.status = 'checking';
    sc.error = null;
    sc.errorKind = null;
    updateSshClientUI();

    try {
      const raw = await api.checkSshClient();
      if (token !== sc.token) return;
      applySshClientInfo(raw);
    } catch (err) {
      if (token !== sc.token) return;
      sc.status = 'error';
      sc.errorKind = 'check';
      sc.error = errMessage(err) || 'Could not check for the OpenSSH Client.';
      addToast('error', 'Could not check for the OpenSSH Client: ' + sc.error);
    }
    if (token === sc.token) {
      sc.pending = false;
      updateSshClientUI();
    }
  }

  async function installSshClient() {
    const sc = state.sshClient;
    if (sc.pending || isBusy()) return;
    const token = ++sc.token;
    sc.pending = true;
    sc.status = 'installing';
    sc.error = null;
    sc.errorKind = null;
    updateSshClientUI();

    try {
      const raw = await api.installSshClient();
      if (token !== sc.token) return;
      applySshClientInfo(raw);
    } catch (err) {
      if (token !== sc.token) return;
      sc.status = 'error';
      sc.errorKind = 'install';
      sc.error = errMessage(err) || 'Could not install the OpenSSH Client.';
      addToast('error', 'Could not install the OpenSSH Client: ' + sc.error);
    }
    if (token === sc.token) {
      sc.pending = false;
      if (sc.status === 'ready') addToast('success', 'OpenSSH Client installed and ready.');
      else if (sc.status === 'missing') addToast('info', (sc.info && sc.info.message) || SSH_CLIENT_NOT_FOUND_FALLBACK);
      updateSshClientUI();
    }
  }

  function updateSshExtras(scope) {
    const el = document.getElementById(sshExtrasId(scope));
    if (el) el.innerHTML = sshExtrasHTML(scope);
    const btn = document.querySelector('button[data-action="ssh-test"][data-ssh-scope="' + scope + '"]');
    syncSshTestButton(scope, btn);
  }

  function handleSshFieldInput(target) {
    if (isBusy()) return;
    const scope = target.dataset.sshScope;
    const field = target.dataset.sshField;
    if ((scope !== 'flash' && scope !== 'dump') || !field) return;
    const st = sshScopeState(scope);
    if (!Object.prototype.hasOwnProperty.call(st, field) || field === 'probe' || field === 'showPassword') return;
    st[field] = target.value;
    const key = sshConfigKey(st);
    if (st.probe.key !== key) {
      st.probeToken += 1;
      st.probe = { status: 'idle', key: null, data: null, error: null };
    }
    if (scope === 'dump') syncDefaultOutput();
    updateSshExtras(scope);
    renderDerived();
  }

  function normalizeSshProbe(raw, cfg) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const partitions = Array.isArray(src.partitions)
      ? src.partitions.map(function (p, i) {
          const entry = p && typeof p === 'object' ? p : {};
          return {
            index: entry.index != null ? Number(entry.index) : i + 1,
            startBytes: num(entry.startBytes),
            sizeBytes: num(entry.sizeBytes),
            type: String(entry.type || 'Unknown'),
          };
        }).sort(function (a, b) { return num(a.index) - num(b.index); })
      : [];
    return {
      host: String(src.host || cfg.host),
      devicePath: String(src.devicePath || cfg.devicePath),
      deviceExists: Boolean(src.deviceExists),
      isBlockDevice: Boolean(src.isBlockDevice),
      deviceSizeBytes: src.deviceSizeBytes == null ? null : num(src.deviceSizeBytes),
      trimmedSizeBytes: src.trimmedSizeBytes == null ? null : num(src.trimmedSizeBytes),
      hasPartitionTable: Boolean(src.hasPartitionTable),
      partitions: partitions,
      kernel: String(src.kernel || ''),
      warnings: Array.isArray(src.warnings) ? src.warnings.filter(function (w) { return typeof w === 'string' && w.trim().length > 0; }) : [],
    };
  }

  async function sshTest(scope) {
    if (isBusy()) return;
    if (!sshClientReady()) return;
    const st = sshScopeState(scope);
    if (st.probe.status === 'testing') return;
    const key = sshConfigKey(st);
    const problem = sshConfigProblem(st);
    if (problem) {
      st.probeToken += 1;
      st.probe = { status: 'error', key: key, data: null, error: problem };
      updateSshExtras(scope);
      renderDerived();
      return;
    }
    const cfg = sshRequestConfig(st);
    const token = ++st.probeToken;
    st.probe = { status: 'testing', key: key, data: null, error: null };
    updateSshExtras(scope);
    renderDerived();

    try {
      const raw = await api.sshProbe({
        host: cfg.host,
        port: cfg.port,
        username: cfg.username,
        password: cfg.password,
        devicePath: cfg.devicePath,
      });
      if (token !== st.probeToken || sshConfigKey(st) !== key) return;
      st.probe = { status: 'ready', key: key, data: normalizeSshProbe(raw, cfg), error: null };
    } catch (err) {
      if (token !== st.probeToken || sshConfigKey(st) !== key) return;
      st.probe = { status: 'error', key: key, data: null, error: errMessage(err) || 'Could not connect over SSH.' };
    }
    updateSshExtras(scope);
    renderDerived();
    revealElement(document.getElementById(sshExtrasId(scope)));
  }

  function togglePassword(actionEl) {
    if (isBusy()) return;
    const scope = actionEl.dataset.sshScope;
    if (scope !== 'flash' && scope !== 'dump') return;
    const st = sshScopeState(scope);
    st.showPassword = !st.showPassword;
    const input = document.getElementById(sshPasswordId(scope));
    if (input) input.type = st.showPassword ? 'text' : 'password';
    const label = st.showPassword ? 'Hide password' : 'Show password';
    actionEl.innerHTML = icon(st.showPassword ? 'eyeOff' : 'eye', 16);
    actionEl.setAttribute('aria-label', label);
    actionEl.setAttribute('aria-pressed', st.showPassword ? 'true' : 'false');
    actionEl.title = label;
  }

  // -------------------------------------------------------------------------
  // Operation lifecycle
  // -------------------------------------------------------------------------

  function clearOperationTimer() {
    if (state.operation && state.operation.timer) {
      window.clearInterval(state.operation.timer);
      state.operation.timer = null;
    }
  }

  function startOperationTimer(id) {
    clearOperationTimer();
    const timer = window.setInterval(function () {
      const o = state.operation;
      if (o.id !== id) return;
      if (o.status !== 'running' && o.status !== 'cancelling') return;
      updateOperationClock();
    }, 500);
    state.operation.timer = timer;
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function updateOperationClock() {
    const o = state.operation;
    if (o.status !== 'running' && o.status !== 'cancelling') return;
    const elapsed = Math.max(0, Date.now() - o.startedAt);
    setText('opElapsed', formatDuration(elapsed));

    const p = o.progress;
    let eta = '—';
    const effectiveSpeed = p.bytesPerSec > 0 ? p.bytesPerSec : (elapsed > 0 ? p.done / (elapsed / 1000) : 0);
    if (p.total > p.done && effectiveSpeed > 0) {
      eta = '~' + formatDuration(((p.total - p.done) / effectiveSpeed) * 1000);
    }
    setText('opEta', eta);
  }

  function updateOperationProgressUI(announce) {
    const o = state.operation;
    const p = o.progress;
    if (!document.getElementById('opBarFill')) return;

    setText('opPercent', p.percent.toFixed(1));
    const fill = document.getElementById('opBarFill');
    if (fill) fill.style.width = p.percent.toFixed(1) + '%';
    const bar = document.getElementById('opBar');
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(p.percent)));

    setText('opPhase', phaseLabel(p.phase));
    setText('opDone', progressMetricText(p));
    setText('opSpeed', formatSpeed(p.bytesPerSec));
    setText('opMessage', p.message || phaseLabel(p.phase));
    updateOperationClock();

    if (announce) {
      const live = document.getElementById('opLive');
      if (live) {
        const action = o.kind === 'flash' ? 'Flash image' : 'Dump disk';
        live.textContent = action + ': ' + Math.round(p.percent) + ' percent, ' + phaseLabel(p.phase) + '.';
      }
    }
  }

  function handleProgress(payload) {
    const o = state.operation;
    if (!o || (o.status !== 'running' && o.status !== 'cancelling')) return;
    if (!payload || typeof payload !== 'object') return;
    if (payload.operation && o.kind && payload.operation !== o.kind) return;

    const prev = o.progress;
    const total = Math.max(0, num(payload.total));
    let done = Math.max(0, num(payload.done));
    if (total > 0) done = Math.min(done, total);

    let percent = Number(payload.percent);
    if (!Number.isFinite(percent)) percent = total > 0 ? (done / total) * 100 : 0;
    percent = clamp(percent, 0, 100);
    if (percent >= 100) {
      percent = 100;
      if (total > 0) done = total;
    }

    const phase = payload.phase ? String(payload.phase) : prev.phase;
    const rawMessage = typeof payload.message === 'string' ? payload.message.trim() : '';
    const prevBucket = Math.floor(prev.percent / 10);
    const bucket = Math.floor(percent / 10);
    const announce = bucket !== prevBucket || phase !== prev.phase || percent === 100;

    o.progress = {
      done: done,
      total: total,
      percent: percent,
      phase: phase,
      message: rawMessage || phaseLabel(phase),
      bytesPerSec: Math.max(0, num(payload.bytesPerSec)),
    };

    if (o.status === 'running' || o.status === 'cancelling') updateOperationProgressUI(announce);
  }

  // desc: { kind: 'flash'|'dump', transport, context, secret?, invoke: () => Promise<result> }
  // `invoke` closes over the backend request (which may carry an SSH password);
  // `context` only holds display data and never includes the password.
  function beginOperation(desc) {
    if (isBusy()) return Promise.resolve();
    const id = ++operationSeq;
    state.operation = {
      id: id,
      status: 'running',
      kind: desc.kind,
      transport: desc.transport || 'raw',
      context: desc.context || null,
      secret: desc.secret || '',
      progress: { done: 0, total: 0, percent: 0, phase: 'preparing', message: 'Preparing…', bytesPerSec: 0 },
      result: null,
      error: null,
      errorIsCancel: false,
      cancelRequested: false,
      startedAt: Date.now(),
      timer: null,
    };
    renderAll();
    focusAutofocus(els.operationLayer);
    startOperationTimer(id);

    // Wrap the call in a resolved promise so even a synchronous bridge error settles the operation.
    return Promise.resolve().then(function () {
      return desc.invoke();
    }).then(function (result) {
      if (state.operation.id !== id) return;
      completeOperation(id, result);
    }).catch(function (err) {
      if (state.operation.id !== id) return;
      failOperation(id, err);
    });
  }

  function completeOperation(id, result) {
    if (state.operation.id !== id) return;
    clearOperationTimer();
    const o = state.operation;
    const res = result && typeof result === 'object' ? result : {};
    let finalTotal = o.progress.total;
    if (!finalTotal) {
      finalTotal = o.kind === 'flash' ? num(res.bytesWritten) : num(res.uncompressedBytes);
    }
    const finalDone = finalTotal > 0 ? finalTotal : o.progress.done;
    state.operation = Object.assign({}, o, {
      status: 'done',
      result: res,
      progress: Object.assign({}, o.progress, {
        done: finalDone,
        total: finalTotal || o.progress.total,
        percent: 100,
        phase: 'finishing',
        message: 'Complete',
      }),
      timer: null,
    });
    renderAll();
    focusAutofocus(els.operationLayer);
  }

  function failOperation(id, err) {
    if (state.operation.id !== id) return;
    clearOperationTimer();
    const o = state.operation;
    let message = errMessage(err) || (o.kind === 'flash' ? 'The flash operation failed.' : 'The dump operation failed.');
    // Never surface the SSH password, even if a backend error echoes the request.
    if (o.secret) message = message.split(o.secret).join('••••••');
    const cancelled = Boolean(o.cancelRequested) || /cancel/i.test(message);
    state.operation = Object.assign({}, o, {
      status: cancelled ? 'cancelled' : 'error',
      error: message,
      errorIsCancel: cancelled,
      timer: null,
    });
    renderAll();
    focusAutofocus(els.operationLayer);
  }

  async function requestCancel() {
    const o = state.operation;
    if (o.status !== 'running') return;
    const id = o.id;
    o.cancelRequested = true;
    o.status = 'cancelling';
    renderOperation();
    syncLayers();
    focusAutofocus(els.operationLayer);

    try {
      await api.cancelOperation();
    } catch (err) {
      const current = state.operation;
      if (current.id !== id) return;
      if (current.status === 'cancelling') {
        // The backend refused the request; the operation is still running, so let the user try again.
        current.status = 'running';
        current.cancelRequested = false;
        renderOperation();
        updateOperationProgressUI(false);
        const cancelButton = document.getElementById('opCancelBtn');
        if (cancelButton && !cancelButton.disabled) {
          try { cancelButton.focus({ preventScroll: true }); } catch (_) { cancelButton.focus(); }
        }
        addToast('error', 'Could not request cancellation: ' + (errMessage(err) || 'unknown error'));
      }
    }
  }

  function dismissOperation(options) {
    if (isBusy()) return;
    const o = state.operation;
    if (o.status === 'idle') return;
    clearOperationTimer();
    state.operation = idleOperation();
    renderAll();
    if (!options || options.restoreFocus !== false) restoreFocusAfterLayer();
  }

  async function flashAnother() {
    if (isBusy()) return;
    dismissOperation({ restoreFocus: false });
    lastFocusBeforeLayer = null;
    clearImage();
    await chooseImage();
  }

  function retryFromError() {
    if (isBusy()) return;
    const kind = state.operation.kind;
    dismissOperation({ restoreFocus: false });

    const ready = kind === 'flash' ? flashReadiness().ready : dumpReadiness().ready;
    if (ready) {
      openConfirm(kind);
      return;
    }
    restoreFocusAfterLayer();
    addToast('error', kind === 'flash'
      ? 'The image or target is no longer ready. Check the fields and try again.'
      : 'The source device or output file is no longer available. Check the fields and try again.');
  }

  function handleConfirmFlash() {
    if (isBusy()) return;
    const confirm = state.confirm;
    if (!confirm || confirm.kind !== 'flash') return;
    const checkbox = document.getElementById('confirmEraseCheckbox');
    if (!checkbox || !checkbox.checked) return;

    const t = state.flashTransport;
    const info = state.image.status === 'ready' ? state.image.data : null;
    if (!info) {
      closeConfirm();
      addToast('error', 'The image is no longer available. Choose it again.');
      return;
    }

    if (t === 'raw') {
      const disk = getSelectedDisk();
      if (!disk) {
        closeConfirm();
        addToast('error', 'The image or target disk is no longer available.');
        return;
      }
      const request = {
        diskIndex: Number(disk.index),
        imagePath: info.path,
        bmapPath: info.bmapPath || null,
        verifyChecksums: Boolean(info.bmapPath) && Boolean(state.verifyChecksums),
      };
      closeConfirm({ restoreFocus: false });
      beginOperation({
        kind: 'flash',
        transport: 'raw',
        context: { transport: 'raw', disk: disk, image: info, request: request },
        invoke: function () { return api.startFlash(request); },
      });
      return;
    }

    if (t === 'uuu') {
      const st = state.uuu;
      if (st.probe.status !== 'ready' || !st.probe.found || !st.bootloaderPath.trim()) {
        closeConfirm();
        addToast('error', 'The UUU executable or bootloader is no longer available. Check them again.');
        return;
      }
      const request = {
        executablePath: st.executablePath.trim() || null,
        target: st.target === 'sd' ? 'sd' : 'emmc',
        bootloaderPath: st.bootloaderPath,
        imagePath: info.path,
      };
      const context = {
        transport: 'uuu',
        target: request.target,
        bootloaderPath: request.bootloaderPath,
        imagePath: request.imagePath,
      };
      closeConfirm({ restoreFocus: false });
      beginOperation({
        kind: 'flash',
        transport: 'uuu',
        context: context,
        invoke: function () { return api.startUuu(request); },
      });
      return;
    }

    if (t === 'fastboot') {
      const st = state.fastboot;
      const partition = st.partition.trim();
      const dev = st.devices.find(function (d) { return d.id === st.selectedId; }) || null;
      if (!dev || !partition || st.probe.status !== 'ready') {
        closeConfirm();
        addToast('error', 'The fastboot device or partition is no longer available. Select the device again.');
        return;
      }
      const request = {
        deviceId: dev.id,
        partition: partition,
        imagePath: info.path,
        rebootAfter: Boolean(st.rebootAfter),
      };
      const context = {
        transport: 'fastboot',
        deviceLabel: fastbootDeviceLabel(dev),
        deviceId: dev.id,
        partition: partition,
        rebootAfter: request.rebootAfter,
        imagePath: info.path,
      };
      closeConfirm({ restoreFocus: false });
      beginOperation({
        kind: 'flash',
        transport: 'fastboot',
        context: context,
        invoke: function () { return api.startFastbootFlash(request); },
      });
      return;
    }

    // SSH flash
    const st = state.sshFlash;
    const data = sshProbeData('flash');
    if (sshConfigProblem(st) || st.probe.status !== 'ready' || !data || !data.deviceExists) {
      closeConfirm();
      addToast('error', 'The SSH connection is no longer ready. Test the connection again.');
      return;
    }
    const cfg = sshRequestConfig(st);
    const request = {
      host: cfg.host,
      port: cfg.port,
      username: cfg.username,
      password: cfg.password,
      devicePath: cfg.devicePath,
      imagePath: info.path,
    };
    const context = {
      transport: 'ssh',
      host: cfg.host,
      port: cfg.port,
      username: cfg.username,
      devicePath: cfg.devicePath,
      imagePath: info.path,
    };
    closeConfirm({ restoreFocus: false });
    beginOperation({
      kind: 'flash',
      transport: 'ssh',
      context: context,
      secret: cfg.password,
      invoke: function () { return api.startSshFlash(request); },
    });
  }

  function handleConfirmDump() {
    if (isBusy()) return;
    const confirm = state.confirm;
    if (!confirm || confirm.kind !== 'dump') return;
    const output = state.outputPath.trim();
    if (!output) {
      closeConfirm();
      addToast('error', 'Choose an output file first.');
      return;
    }

    if (state.dumpTransport === 'ssh') {
      const st = state.sshDump;
      const data = sshProbeData('dump');
      if (sshConfigProblem(st) || st.probe.status !== 'ready' || !data || !data.deviceExists) {
        closeConfirm();
        addToast('error', 'The SSH connection is no longer ready. Test the connection again.');
        return;
      }
      const cfg = sshRequestConfig(st);
      const trim = isTrimEffective();
      const request = {
        host: cfg.host,
        port: cfg.port,
        username: cfg.username,
        password: cfg.password,
        devicePath: cfg.devicePath,
        outputPath: output,
        compressGzip: Boolean(state.compressGzip),
        trimToPartitions: trim,
      };
      const context = {
        transport: 'ssh',
        host: cfg.host,
        port: cfg.port,
        username: cfg.username,
        devicePath: cfg.devicePath,
        request: { outputPath: output, compressGzip: request.compressGzip, trimToPartitions: trim },
      };
      closeConfirm({ restoreFocus: false });
      beginOperation({
        kind: 'dump',
        transport: 'ssh',
        context: context,
        secret: cfg.password,
        invoke: function () { return api.startSshDump(request); },
      });
      return;
    }

    const disk = getSelectedDisk();
    if (!disk) {
      closeConfirm();
      addToast('error', 'The source disk or output file is no longer available.');
      return;
    }
    const request = {
      diskIndex: Number(disk.index),
      outputPath: output,
      compressGzip: Boolean(state.compressGzip),
      trimToPartitions: isTrimEffective(),
    };
    closeConfirm({ restoreFocus: false });
    beginOperation({
      kind: 'dump',
      transport: 'raw',
      context: { transport: 'raw', disk: disk, request: request },
      invoke: function () { return api.startDump(request); },
    });
  }

  // -------------------------------------------------------------------------
  // View switching
  // -------------------------------------------------------------------------

  function setView(view) {
    if (isBusy()) return;
    if (view !== 'flash' && view !== 'dump') return;
    if (state.view === view) return;
    state.view = view;
    renderAll();
  }

  function moveDiskSelection(key) {
    if (isBusy()) return;
    const candidates = orderedDisks().filter(function (d) { return d.isCandidate; });
    if (candidates.length === 0) return;

    let pos = candidates.findIndex(function (d) { return d.index === state.selectedDiskIndex; });
    const active = document.activeElement;
    const row = active && active.closest ? active.closest('button[data-disk-index]') : null;
    if (pos < 0 && row) {
      const focused = Number(row.dataset.diskIndex);
      pos = candidates.findIndex(function (d) { return d.index === focused; });
    }

    let nextPos;
    if (key === 'Home') nextPos = 0;
    else if (key === 'End') nextPos = candidates.length - 1;
    else if (key === 'ArrowUp' || key === 'ArrowLeft') nextPos = pos < 0 ? candidates.length - 1 : Math.max(0, pos - 1);
    else nextPos = pos < 0 ? 0 : Math.min(candidates.length - 1, pos + 1);

    const next = candidates[nextPos];
    const activeList = state.view === 'flash' ? els.flashDiskList : els.dumpDiskList;

    if (next.index === state.selectedDiskIndex) {
      const existing = activeList.querySelector('button[data-disk-index="' + Number(next.index) + '"]');
      if (existing && !existing.disabled) {
        try { existing.focus({ preventScroll: false }); } catch (_) { existing.focus(); }
      }
      return;
    }

    state.pendingFocusDiskIndex = next.index;
    selectDisk(next.index);
  }

  // -------------------------------------------------------------------------
  // Event wiring
  // -------------------------------------------------------------------------

  function handleDocumentClick(event) {
    if (!(event.target instanceof Element)) return;

    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) {
      if (event.target === els.modalRoot) closeConfirm();
      return;
    }
    if (actionEl.disabled) return;
    if (actionEl.getAttribute('aria-disabled') === 'true') return;

    const action = actionEl.dataset.action;

    switch (action) {
      case 'set-view':
        setView(actionEl.dataset.view);
        break;

      case 'set-transport': {
        const view = actionEl.dataset.view;
        const id = actionEl.dataset.transport;
        if (view === 'flash') setFlashTransport(id);
        else if (view === 'dump') setDumpTransport(id);
        break;
      }

      case 'uuu-browse-exec':
        chooseUuuExecutable();
        break;

      case 'uuu-check-exec':
        runUuuProbe();
        break;

      case 'uuu-download':
        downloadUuu();
        break;

      case 'uuu-set-target':
        setUuuTarget(actionEl.dataset.uuuTarget);
        break;

      case 'uuu-choose-bootloader':
        chooseBootloader();
        break;

      case 'uuu-clear-bootloader':
        if (!isBusy()) {
          state.uuu.bootloaderPath = '';
          renderFlashTarget();
          if (state.flashTransport === 'uuu') renderDerived();
          refocusSelector('button[data-action="uuu-choose-bootloader"]');
        }
        break;

      case 'fastboot-refresh':
        loadFastbootDevices();
        break;

      case 'fastboot-zadig':
        downloadZadig();
        break;

      case 'fastboot-select-device':
        selectFastbootDevice(actionEl.dataset.deviceId);
        break;

      case 'fastboot-retry-probe':
        probeFastbootDevice();
        break;

      case 'fastboot-partition':
        pickFastbootPartition(actionEl.dataset.partitionName);
        break;

      case 'ssh-test':
        sshTest(actionEl.dataset.sshScope);
        break;

      case 'ssh-client-install':
        installSshClient();
        break;

      case 'ssh-client-check':
        checkSshClient();
        break;

      case 'toggle-password':
        togglePassword(actionEl);
        break;

      case 'refresh-disks':
        refreshDisks();
        break;

      case 'choose-image':
        chooseImage();
        break;

      case 'clear-image':
        clearImage();
        break;

      case 'select-disk': {
        const index = Number(actionEl.dataset.diskIndex);
        if (!Number.isFinite(index) || index === state.selectedDiskIndex) break;
        state.pendingFocusDiskIndex = index;
        selectDisk(index);
        break;
      }

      case 'retry-inspect':
        retryInspect();
        break;

      case 'open-flash-confirm':
        openConfirm('flash');
        break;

      case 'open-dump-confirm':
        openConfirm('dump');
        break;

      case 'browse-output':
        browseOutput();
        break;

      case 'confirm-cancel':
        closeConfirm();
        break;

      case 'confirm-flash':
        handleConfirmFlash();
        break;

      case 'confirm-dump':
        handleConfirmDump();
        break;

      case 'cancel-operation':
        requestCancel();
        break;

      case 'operation-done':
      case 'operation-dismiss':
        dismissOperation();
        break;

      case 'operation-again':
        flashAnother();
        break;

      case 'operation-retry':
        retryFromError();
        break;

      case 'dismiss-toast':
        removeToast(actionEl.dataset.toastId);
        break;

      default:
        break;
    }
  }

  function handleDocumentChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    if (target.id === 'confirmEraseCheckbox') {
      const button = document.getElementById('confirmActionBtn');
      if (button) button.disabled = !target.checked;
      return;
    }

    const option = target.dataset.option;
    if (!option || isBusy()) return;

    if (option === 'rebootAfter') {
      state.fastboot.rebootAfter = target.checked;
      return;
    }

    if (option === 'verifyChecksums') {
      state.verifyChecksums = target.checked;
      renderAll();
      refocusOption('verifyChecksums');
    } else if (option === 'compressGzip') {
      state.compressGzip = target.checked;
      syncDefaultOutput();
      renderAll();
      refocusOption('compressGzip');
    } else if (option === 'trimToPartitions') {
      state.trimToPartitions = target.checked;
      renderAll();
      refocusOption('trimToPartitions');
    }
  }

  function refocusOption(id) {
    const el = document.getElementById(id);
    if (!el || el.disabled) return;
    try {
      el.focus({ preventScroll: true });
    } catch (_) {
      el.focus();
    }
  }

  function handleDocumentInput(event) {
    const target = event.target;
    if (target === els.dumpOutputPath) {
      handleOutputInput();
      return;
    }
    if (!(target instanceof HTMLInputElement)) return;

    if (target.dataset.sshField) {
      handleSshFieldInput(target);
      return;
    }
    if (target.dataset.uuuField === 'executablePath') {
      handleUuuExecInput(target);
      return;
    }
    if (target.dataset.fbField === 'partition') {
      if (isBusy()) return;
      state.fastboot.partition = target.value;
      const root = document.getElementById('fastbootExtras');
      if (root) {
        const value = target.value.trim();
        Array.prototype.forEach.call(root.querySelectorAll('button[data-partition-name]'), function (chip) {
          chip.classList.toggle('is-picked', chip.getAttribute('data-partition-name') === value);
        });
      }
      renderFlashOptions();
      renderStatus();
    }
  }

  function handleDocumentFocusOut(event) {
    if (event.target === els.dumpOutputPath) handleOutputBlur();
  }

  function handleDocumentKeyDown(event) {
    const layer = getActiveLayer();

    if (layer) {
      if (event.key === 'Escape') {
        if (layer === els.modalRoot) {
          event.preventDefault();
          closeConfirm();
        } else if (layer === els.operationLayer && canDismissOperation()) {
          event.preventDefault();
          dismissOperation();
        }
        return;
      }
      if (event.key === 'Tab') {
        trapTab(event, layer);
        return;
      }
      return;
    }

    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // Arrow keys inside the connection transport radio group.
    const transportBtn = target.closest('.transport-option');
    if (transportBtn && !transportBtn.disabled && (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      const group = transportBtn.closest('.transport-options');
      if (group) {
        const enabled = Array.prototype.slice.call(group.querySelectorAll('.transport-option:not([disabled])'));
        const current = enabled.indexOf(transportBtn);
        if (current >= 0 && enabled.length > 0) {
          event.preventDefault();
          const dir = (event.key === 'ArrowLeft' || event.key === 'ArrowUp') ? -1 : 1;
          const nextBtn = enabled[(current + dir + enabled.length) % enabled.length];
          if (transportBtn.dataset.view === 'flash') setFlashTransport(nextBtn.dataset.transport);
          else setDumpTransport(nextBtn.dataset.transport);
        }
      }
      return;
    }

    // Enter in an SSH field runs Test connection.
    const sshField = target.closest('[data-ssh-field]');
    if (sshField && event.key === 'Enter') {
      event.preventDefault();
      sshTest(sshField.dataset.sshScope);
      return;
    }

    // Arrow keys inside the UUU target segmented control.
    const segBtn = target.closest('.segmented-option');
    if (segBtn && !segBtn.disabled && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      setUuuTarget(state.uuu.target === 'emmc' ? 'sd' : 'emmc');
      return;
    }

    // Arrow-key navigation between mode tabs.
    const tab = target.closest('.mode-tab');
    if (tab && !tab.disabled && (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      const order = ['flash', 'dump'];
      const current = order.indexOf(state.view);
      let next;
      if (event.key === 'Home') next = order[0];
      else if (event.key === 'End') next = order[order.length - 1];
      else if (event.key === 'ArrowLeft') next = order[(current - 1 + order.length) % order.length];
      else next = order[(current + 1) % order.length];
      setView(next);
      const nextTab = next === 'flash' ? els.tabFlash : els.tabDump;
      if (nextTab && !nextTab.disabled) {
        try { nextTab.focus({ preventScroll: true }); } catch (_) { nextTab.focus(); }
      }
      return;
    }

    // Arrow-key navigation inside the disk radio group.
    const list = target.closest('.disk-list');
    if (list && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End')) {
      const clickableRow = target.closest('button[data-disk-index]');
      if (clickableRow || target === list) {
        event.preventDefault();
        moveDiskSelection(event.key);
      }
      return;
    }

    // Keyboard activation for the drop zone itself is not needed (the button handles it),
    // but Enter/Space on a focused "Choose image" button triggers a normal click.
  }

  function trapTab(event, layer) {
    const selector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
    const focusables = Array.prototype.slice.call(layer.querySelectorAll(selector)).filter(function (el) {
      if (el.hasAttribute('disabled')) return false;
      if (el.getAttribute('aria-hidden') === 'true') return false;
      return el.offsetParent !== null || el === document.activeElement;
    });

    if (focusables.length === 0) {
      event.preventDefault();
      focusAutofocus(layer);
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (!layer.contains(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleDocumentDragOver(event) {
    const zone = event.target instanceof Element ? event.target.closest('[data-dropzone]') : null;
    const hasFiles = event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types || [], 'Files') !== -1;
    if (!hasFiles) return;
    event.preventDefault();
    if (zone && !isBusy()) {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      zone.classList.add('is-dragover');
    }
  }

  function handleDocumentDragLeave(event) {
    const zone = event.target instanceof Element ? event.target.closest('[data-dropzone]') : null;
    if (!zone) return;
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !zone.contains(next)) zone.classList.remove('is-dragover');
  }

  function handleDocumentDrop(event) {
    const zone = event.target instanceof Element ? event.target.closest('[data-dropzone]') : null;
    if (!zone) {
      const hasFiles = event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types || [], 'Files') !== -1;
      if (hasFiles) event.preventDefault();
      return;
    }
    handleDrop(event);
  }

  function attachListeners() {
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('change', handleDocumentChange);
    document.addEventListener('input', handleDocumentInput);
    document.addEventListener('focusout', handleDocumentFocusOut);
    document.addEventListener('keydown', handleDocumentKeyDown);
    document.addEventListener('dragover', handleDocumentDragOver);
    document.addEventListener('dragleave', handleDocumentDragLeave);
    document.addEventListener('drop', handleDocumentDrop);
    window.addEventListener('beforeunload', function () {
      toastTimers.forEach(function (timer) { window.clearTimeout(timer); });
    });
  }

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------

  function init() {
    els.previewBanner.hidden = !state.preview;
    syncDefaultOutput();
    renderAll();
    attachListeners();

    Promise.resolve(api.listenProgress(handleProgress)).catch(function (err) {
      addToast('error', 'Live progress updates are unavailable: ' + (errMessage(err) || 'unknown error'));
    });

    refreshDisks();
    checkSshClient();
  }

  init();
})();
