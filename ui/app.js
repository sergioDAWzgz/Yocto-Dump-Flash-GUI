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

    const listeners = new Set();
    let mockCancel = null;
    let pickImageCalls = 0;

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

    function runMock(kind, request) {
      return new Promise(function (resolve, reject) {
        const disk = findDisk(request.diskIndex);
        const layout = layoutFor(request.diskIndex);
        const image = kind === 'flash' ? (findImage(request.imagePath) || synthesizeImage(request.imagePath)) : null;
        const canTrim = Boolean(
          layout.hasPartitionTable &&
          Array.isArray(layout.partitions) &&
          layout.partitions.length > 0 &&
          layout.trimmedSizeBytes > 0
        );
        const total = kind === 'flash'
          ? Math.max(1, num(image.imageSizeBytes))
          : Math.max(1, request.trimToPartitions && canTrim ? layout.trimmedSizeBytes : layout.fullSizeBytes);

        const startedAt = Date.now();
        const perfStart = (window.performance && typeof window.performance.now === 'function') ? window.performance.now() : Date.now();
        const durationMs = 5600;
        let done = 0;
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

        function emit(phase, message, overrideDone) {
          const elapsedSec = now() / 1000;
          const value = overrideDone != null ? overrideDone : done;
          const bps = elapsedSec > 0.05 ? value / elapsedSec : 0;
          emitMock({
            operation: kind,
            done: Math.round(value),
            total: Math.round(total),
            percent: clamp((value / total) * 100, 0, 100),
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
          const elapsedMs = Date.now() - startedAt;
          if (kind === 'flash') {
            const hasBmap = Boolean(request.bmapPath);
            const verify = hasBmap && Boolean(request.verifyChecksums);
            const mappedBytes = image.bmapMappedBlocks && image.bmapBlockSize
              ? num(image.bmapMappedBlocks) * num(image.bmapBlockSize)
              : 0;
            const blocks = num(image.bmapMappedBlocks);
            resolve({
              bytesWritten: total,
              bytesVerified: verify ? mappedBytes : 0,
              rangesVerified: verify ? Math.ceil(blocks / 16) : 0,
              checksumOk: verify ? image.bmapChecksumValid !== false : true,
              elapsedMs: elapsedMs,
              warnings: [],
            });
          } else {
            const written = request.compressGzip ? Math.round(total * 0.37) : total;
            resolve({
              bytesWritten: written,
              uncompressedBytes: total,
              elapsedMs: elapsedMs,
              warnings: [],
            });
          }
        }

        emit('preparing', kind === 'flash' ? 'Preparing image and target disk…' : 'Reading partition layout…', 0);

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
          done = total * t;

          if (kind === 'flash') {
            const verify = Boolean(request.bmapPath && request.verifyChecksums);
            if (t < 0.88) emit('writing', 'Writing image data to PhysicalDrive' + disk.index + '…');
            else if (verify && t < 0.96) emit('verifying', 'Verifying mapped ranges and checksums…');
            else emit('finishing', 'Finalizing flash…');
          } else {
            if (t < 0.86) emit('reading', 'Reading PhysicalDrive' + disk.index + '…');
            else if (t < 0.96 && request.compressGzip) emit('compressing', 'Compressing image with gzip…');
            else emit('finishing', request.compressGzip ? 'Finalizing compressed image…' : 'Finalizing image file…');
          }

          if (t >= 1) {
            window.clearInterval(intervalId);
            intervalId = null;
            done = total;
            emit('finishing', kind === 'flash' ? 'Finalizing flash…' : 'Finalizing image…', total);
            finishingTimer = window.setTimeout(finish, 280);
          }
        }, 140);
      });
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
      startFlash: function (request) {
        return runMock('flash', request);
      },
      startDump: function (request) {
        return runMock('dump', request);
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
    flashSourceBody: document.getElementById('flashSourceBody'),
    flashDiskList: document.getElementById('flashDiskList'),
    flashDiskCount: document.getElementById('flashDiskCount'),
    flashDiskDetail: document.getElementById('flashDiskDetail'),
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
      context: null,
      progress: emptyProgress(),
      result: null,
      error: null,
      errorIsCancel: false,
      cancelRequested: false,
      startedAt: 0,
      timer: null,
    };
  }

  const state = {
    view: 'flash',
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

  function trimCapability() {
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
    const disk = getSelectedDisk();
    const base = disk ? 'disk-' + disk.index + '-dump' : 'disk-dump';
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
      if (disk) text = diskTitle(disk) + ' selected';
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

  function renderAll(options) {
    const keepOperation = Boolean(options && options.keepOperation);
    renderHeader();
    renderFlashSource();
    renderDumpOutput();
    renderDiskLists();
    renderFlashOptions();
    renderDumpOptions();
    if (!state.confirm) renderConfirm();
    if (!(keepOperation && state.operation.status !== 'idle')) renderOperation();
    renderStatus();
    syncLayers();
  }

  // -------------------------------------------------------------------------
  // Rendering: flash source (image drop zone + metadata)
  // -------------------------------------------------------------------------

  function bmapStripHTML(info, status) {
    if (status === 'probing') {
      return '<div class="bmap-strip"><span class="skeleton skeleton-dot"></span><div class="bmap-text"><span class="skeleton skeleton-line"></span></div></div>';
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

    let hint;
    if (!state.outputPath.trim()) {
      hint = 'Enter a file name, or choose a folder with <strong>Browse…</strong>.';
    } else if (state.outputTouched) {
      hint = 'Custom output path. The file name and extension are kept exactly as entered.';
    } else {
      hint = 'Default name follows the selected disk and compression setting. Use <strong>Browse…</strong> to choose a folder, or type a path.';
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
  // Rendering: options and action zones
  // -------------------------------------------------------------------------

  function checkRowHTML(options) {
    return '<label class="check-row' + (options.disabled ? ' is-disabled' : '') + '">' +
      '<input type="checkbox" id="' + esc(options.id) + '" data-option="' + esc(options.option) + '"' + (options.checked ? ' checked' : '') + (options.disabled ? ' disabled' : '') + '>' +
      '<span class="checkbox-ui" aria-hidden="true">' + icon('check', 12) + '</span>' +
      '<span class="check-text"><span class="check-title">' + esc(options.title) + '</span><span class="check-desc">' + esc(options.description) + '</span></span>' +
    '</label>';
  }

  function renderFlashOptions() {
    const busy = isBusy();
    const ready = state.image.status === 'ready' && state.image.data;
    const info = ready ? state.image.data : null;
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

    const disk = getSelectedDisk();
    const canFlash = Boolean(ready && disk && !busy);
    let actionHint;
    if (busy) actionHint = 'Operation in progress…';
    else if (state.image.status === 'probing') actionHint = 'Inspecting image…';
    else if (state.image.status === 'error' && !disk) actionHint = 'Choose a readable image and a target disk to continue.';
    else if (state.image.status === 'error') actionHint = 'Choose a readable image to continue.';
    else if (!ready && !disk) actionHint = 'Choose an image and a target disk to continue.';
    else if (!ready) actionHint = 'Choose a source image to continue.';
    else if (!disk) actionHint = 'Select a candidate target disk.';
    else actionHint = 'Nothing is written until you confirm.';

    els.flashActionZone.innerHTML =
      '<button type="button" class="btn btn-primary btn-lg btn-block" data-action="open-flash-confirm"' + (canFlash ? '' : ' disabled') + '>' +
        icon('bolt', 17) + '<span>Flash image</span>' +
      '</button>' +
      '<p class="action-hint">' + esc(actionHint) + '</p>';
  }

  function renderDumpOptions() {
    const busy = isBusy();
    const disk = getSelectedDisk();
    const canTrim = trimCapability();
    const inspectPending = Boolean(disk && (
      state.inspect.index !== disk.index ||
      state.inspect.status === 'loading' ||
      state.inspect.status === 'idle'
    ));
    const trimDisabled = busy || !canTrim;
    const trimChecked = !trimDisabled && state.trimToPartitions;

    let trimHintClass = 'option-hint';
    let trimHint;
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

    const hasOutput = state.outputPath.trim().length > 0;
    const canDump = Boolean(disk && hasOutput && !inspectPending && !busy);
    let actionHint;
    if (busy) actionHint = 'Operation in progress…';
    else if (!disk && !hasOutput) actionHint = 'Select a source disk and choose an output file.';
    else if (!disk) actionHint = 'Select a source disk to continue.';
    else if (inspectPending) actionHint = 'Reading partition table…';
    else if (!hasOutput) actionHint = 'Choose an output file to continue.';
    else actionHint = 'The source disk is opened read-only.';

    els.dumpActionZone.innerHTML =
      '<button type="button" class="btn btn-primary btn-lg btn-block" data-action="open-dump-confirm"' + (canDump ? '' : ' disabled') + '>' +
        icon('drive', 17) + '<span>Dump disk</span>' +
      '</button>' +
      '<p class="action-hint">' + esc(actionHint) + '</p>';
  }

  // -------------------------------------------------------------------------
  // Rendering: confirmation modal
  // -------------------------------------------------------------------------

  function renderConfirm() {
    const confirm = state.confirm;
    if (!confirm) {
      els.modalRoot.innerHTML = '';
      return;
    }

    const disk = getSelectedDisk();
    if (!disk) {
      state.confirm = null;
      els.modalRoot.innerHTML = '';
      return;
    }

    if (confirm.kind === 'flash') {
      const info = state.image.status === 'ready' ? state.image.data : null;
      if (!info) {
        state.confirm = null;
        els.modalRoot.innerHTML = '';
        return;
      }
      const verify = Boolean(info.bmapPath && state.verifyChecksums);
      const serial = String(disk.serial || '').trim();
      const diskSub = physicalDriveLabel(disk) + ' · ' + formatBytes(disk.sizeBytes) + (serial ? ' · SN ' + serial : '');
      const imageSub = formatBytes(info.imageSizeBytes) + ' image' + (info.compressed ? ' · gzip' : ' · raw');
      let bmapRow = '';
      if (info.bmapPath) {
        let bmapText;
        if (!verify) bmapText = 'Skipped';
        else if (info.bmapChecksumValid === false) bmapText = 'Verify checksums (mismatch at load)';
        else bmapText = 'Verify checksums (' + formatBytes(bmapMappedBytes(info)) + ' mapped)';
        bmapRow = '<div class="summary-row"><span class="summary-label">BMAP</span><span class="summary-value">' + esc(bmapText) + '</span></div>';
      }

      els.modalRoot.innerHTML =
        '<div class="modal-card is-danger" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmDesc" tabindex="-1">' +
          '<div class="modal-accent"></div>' +
          '<div class="modal-body">' +
            '<div class="modal-head">' +
              '<div class="modal-icon">' + icon('warning', 21) + '</div>' +
              '<div><h2 class="modal-title" id="confirmTitle">Confirm flash</h2><p class="modal-desc" id="confirmDesc">Check the details below. Writing an image replaces the entire contents of the target disk.</p></div>' +
            '</div>' +
            '<div class="summary-box">' +
              '<div class="summary-row"><span class="summary-label">Image</span><span class="summary-value">' + esc(imageName(info)) + '<span class="sub">' + esc(imageSub) + '</span></span></div>' +
              '<div class="summary-row"><span class="summary-label">Target disk</span><span class="summary-value">' + esc(diskTitle(disk)) + '<span class="sub">' + esc(diskSub) + '</span></span></div>' +
              bmapRow +
            '</div>' +
            '<div class="destroy-warning">' + icon('alertCircle', 17) +
              '<div><strong>All data on this disk will be permanently erased.</strong> Partitions, files, and bootloaders on ' + esc(physicalDriveLabel(disk)) + ' will be replaced. This cannot be undone.</div>' +
            '</div>' +
            '<label class="confirm-check">' +
              '<input type="checkbox" id="confirmEraseCheckbox" data-confirm-erase>' +
              '<span class="checkbox-ui" aria-hidden="true">' + icon('check', 12) + '</span>' +
              '<span class="confirm-check-text">I understand all data on this disk will be erased</span>' +
            '</label>' +
          '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-secondary" data-action="confirm-cancel" data-autofocus>Cancel</button>' +
            '<button type="button" class="btn btn-danger" id="confirmActionBtn" data-action="confirm-flash" disabled>' + icon('bolt', 15) + '<span>Flash disk</span></button>' +
          '</div>' +
        '</div>';
      return;
    }

    const output = state.outputPath.trim();
    if (!output) {
      state.confirm = null;
      els.modalRoot.innerHTML = '';
      return;
    }
    const data = getInspectedData();
    const trim = isTrimEffective();
    const last = lastPartition(data);
    const formatNote = (state.compressGzip ? 'GZIP compressed' : 'Raw image') +
      (trim ? ' · trimmed to p' + (last ? last.index : '?') : ' · full disk');
    const serial = String(disk.serial || '').trim();
    const diskSub = physicalDriveLabel(disk) + ' · ' + formatBytes(disk.sizeBytes) + (serial ? ' · SN ' + serial : '');
    const extentRow = trim && data
      ? '<div class="summary-row"><span class="summary-label">Image extent</span><span class="summary-value">' + esc(formatBytes(data.trimmedSizeBytes)) + '<span class="sub">Stops at the end of partition p' + esc(last ? last.index : '?') + '</span></span></div>'
      : '<div class="summary-row"><span class="summary-label">Image extent</span><span class="summary-value">' + esc(formatBytes(disk.sizeBytes)) + '<span class="sub">Full disk</span></span></div>';

    els.modalRoot.innerHTML =
      '<div class="modal-card is-dump" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmDesc" tabindex="-1">' +
        '<div class="modal-accent"></div>' +
        '<div class="modal-body">' +
          '<div class="modal-head">' +
            '<div class="modal-icon">' + icon('drive', 21) + '</div>' +
            '<div><h2 class="modal-title" id="confirmTitle">Confirm dump</h2><p class="modal-desc" id="confirmDesc">The disk will be read from start to finish and saved as an image file.</p></div>' +
          '</div>' +
          '<div class="summary-box">' +
            '<div class="summary-row"><span class="summary-label">Source disk</span><span class="summary-value">' + esc(diskTitle(disk)) + '<span class="sub">' + esc(diskSub) + '</span></span></div>' +
            '<div class="summary-row"><span class="summary-label">Output file</span><span class="summary-value mono">' + esc(output) + '<span class="sub">' + esc(formatNote) + '</span></span></div>' +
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

  // -------------------------------------------------------------------------
  // Rendering: operation overlay
  // -------------------------------------------------------------------------

  function opContextHTML(kind, context) {
    if (!context) return '';
    if (kind === 'flash') {
      return '<div class="op-context">' +
        icon('image', 13) +
        '<span class="op-context-item mono" title="' + esc(context.image.path) + '">' + esc(imageName(context.image)) + '</span>' +
        icon('arrowRight', 13) +
        icon('drive', 13) +
        '<span class="op-context-item" title="' + esc(diskTitle(context.disk)) + '">' + esc(diskTitle(context.disk)) + ' · ' + esc(physicalDriveLabel(context.disk)) + '</span>' +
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
          '<div class="op-metric"><span class="op-metric-label" id="opDoneLabel">' + doneLabel + '</span><strong id="opDone">' + esc(formatBytes(p.done)) + ' / ' + esc(formatBytes(p.total)) + '</strong></div>' +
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
    const image = o.context && o.context.image ? o.context.image : null;
    const request = o.context && o.context.request ? o.context.request : {};
    const hasBmap = Boolean(isFlash && image && image.bmapPath);
    const didVerify = Boolean(isFlash && hasBmap && request.verifyChecksums);
    const checksumMismatch = Boolean(isFlash && didVerify && res.checksumOk === false);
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
        bannerText = '<strong>Flash completed with warnings.</strong> Review the details below before using the disk.';
      } else {
        bannerText = '<strong>Flash complete.</strong> The image was written successfully.' + (didVerify ? ' Checksums match.' : '');
      }
    } else if (warnings.length > 0) {
      bannerClass = ' is-warn';
      bannerIcon = 'warning';
      bannerText = '<strong>Dump completed with warnings.</strong> Review the details below before using the image.';
    } else {
      bannerText = '<strong>Dump complete.</strong> The image file is ready to flash to another disk.';
    }

    let items = '';
    if (isFlash) {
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
      '<div class="op-actions is-end">' + againButton +
        '<button type="button" class="btn btn-primary op-primary" data-action="operation-done" data-autofocus>Done</button>' +
      '</div>' +
    '</div>';
  }

  function errorOperationHTML(o) {
    const cancelled = o.status === 'cancelled';
    const isFlash = o.kind === 'flash';
    const tone = cancelled ? 'warn' : 'danger';
    const label = isFlash ? 'Flash image' : 'Dump disk';
    const title = cancelled ? 'Operation cancelled' : (isFlash ? 'Flash failed' : 'Dump failed');
    const phaseText = cancelled ? 'Cancelled' : 'Failed';
    const errorTitle = cancelled
      ? 'The operation was stopped before it finished.'
      : (isFlash ? 'The image could not be written.' : 'The disk could not be dumped.');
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
      if (state.image.status !== 'ready' || !state.image.data || !getSelectedDisk()) return;
    } else if (kind === 'dump') {
      if (!getSelectedDisk() || !state.outputPath.trim()) return;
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
    setText('opDone', formatBytes(p.done) + ' / ' + formatBytes(p.total));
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

  function beginOperation(kind, request, context) {
    if (isBusy()) return Promise.resolve();
    const id = ++operationSeq;
    state.operation = {
      id: id,
      status: 'running',
      kind: kind,
      context: context,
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
      return kind === 'flash' ? api.startFlash(request) : api.startDump(request);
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
    const message = errMessage(err) || (o.kind === 'flash' ? 'The flash operation failed.' : 'The dump operation failed.');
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

    if (kind === 'flash') {
      if (state.image.status === 'ready' && state.image.data && getSelectedDisk()) {
        openConfirm('flash');
      } else {
        restoreFocusAfterLayer();
        addToast('error', 'The image or target disk is no longer available. Choose them again.');
      }
      return;
    }

    if (getSelectedDisk() && state.outputPath.trim()) {
      openConfirm('dump');
    } else {
      restoreFocusAfterLayer();
      addToast('error', 'The source disk or output file is no longer available. Choose them again.');
    }
  }

  function handleConfirmFlash() {
    if (isBusy()) return;
    const confirm = state.confirm;
    if (!confirm || confirm.kind !== 'flash') return;
    const checkbox = document.getElementById('confirmEraseCheckbox');
    if (!checkbox || !checkbox.checked) return;

    const disk = getSelectedDisk();
    const info = state.image.status === 'ready' ? state.image.data : null;
    if (!disk || !info) {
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
    beginOperation('flash', request, { disk: disk, image: info, request: request });
  }

  function handleConfirmDump() {
    if (isBusy()) return;
    const confirm = state.confirm;
    if (!confirm || confirm.kind !== 'dump') return;

    const disk = getSelectedDisk();
    const output = state.outputPath.trim();
    if (!disk || !output) {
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
    beginOperation('dump', request, { disk: disk, request: request });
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
    if (event.target === els.dumpOutputPath) handleOutputInput();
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
  }

  init();
})();
