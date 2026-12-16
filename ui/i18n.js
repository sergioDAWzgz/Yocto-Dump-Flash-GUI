/* ==========================================================================
   Yocto Dump & Flash — offline localization
   English is the source language and the fallback. Spanish (`es`) is the
   only additional catalog. Language is auto-detected from the OS locale
   (Tauri command `get_system_locale`) or the browser language, and can be
   forced from the URL with `?lang=es` / `?lang=en` for previews and tests.

   English source strings are the keys. `I18n.t(key, params)` looks the key
   up in the active catalog and interpolates `{name}` placeholders. Missing
   keys fall back to the English key itself.
   ========================================================================== */

(function () {
  'use strict';

  // -------------------------------------------------------------------------
  // Spanish catalog (neutral/professional Spanish). Technical and product
  // terms (Yocto Dump & Flash, Raw disk, UUU, Fastboot, SSH, WinUSB, Zadig,
  // .bmap, .wic, eMMC, microSD, ...) stay as-is.
  // -------------------------------------------------------------------------

  var ES = {
    // ---- Shell / static HTML ----
    'Raw disk image utility for Yocto boards': 'Utilidad de imágenes de disco para placas Yocto',
    'Raw disk image utility for Yocto boards: flash .wic and .img images, or dump a physical disk to a flashable image.':
      'Utilidad de imágenes de disco para placas Yocto: graba imágenes .wic y .img o vuelca un disco físico en una imagen lista para grabar.',
    '<strong>Preview mode</strong> — the desktop runtime was not detected. Sample devices are shown and operations are simulated.':
      '<strong>Modo de vista previa</strong>: no se detectó el entorno de escritorio. Se muestran dispositivos de ejemplo y las operaciones se simulan.',
    'Workspace mode': 'Modo de trabajo',
    'Flash image': 'Grabar imagen',
    'Dump disk': 'Volcar disco',
    'Rescan physical disks': 'Volver a buscar discos físicos',
    'Refresh disks': 'Actualizar discos',
    'Connection': 'Conexión',
    'Source image': 'Imagen de origen',
    'Choose the Yocto image you want to write to the disk.': 'Elige la imagen de Yocto que quieres escribir en el disco.',
    'Accepted formats': 'Formatos admitidos',
    'Target disk': 'Disco de destino',
    'Only removable and external disks are selectable.': 'Solo se pueden seleccionar discos extraíbles y externos.',
    'Flash options and actions': 'Opciones y acciones de grabación',
    'Options': 'Opciones',
    '<strong>Safe targets only.</strong> System and fixed disks are locked out. Only USB, SD, and MMC devices can be selected.':
      '<strong>Solo destinos seguros.</strong> Los discos del sistema y fijos están bloqueados. Solo se pueden seleccionar dispositivos USB, SD y MMC.',
    'Output image': 'Imagen de salida',
    'Name the image file that will be created from the disk.': 'Asigna un nombre al archivo de imagen que se creará a partir del disco.',
    'Output formats': 'Formatos de salida',
    'Output file': 'Archivo de salida',
    'Output file path': 'Ruta del archivo de salida',
    'Choose an output file…': 'Elige un archivo de salida…',
    'Browse…': 'Examinar…',
    'Source disk': 'Disco de origen',
    'The disk is opened read-only. Nothing is written to it.': 'El disco se abre en modo de solo lectura. No se escribe nada en él.',
    'Dump options and actions': 'Opciones y acciones de volcado',
    '<strong>Read-only.</strong> Windows may briefly lock or dismount volumes on the selected disk while it is being read.':
      '<strong>Solo lectura.</strong> Windows puede bloquear o desmontar brevemente los volúmenes del disco seleccionado mientras se lee.',
    'Ready': 'Listo',

    // ---- Transports ----
    'UMS / SD card reader': 'Lector UMS / tarjeta SD',
    'NXP serial download': 'Descarga serie de NXP',
    'USB fastboot': 'Fastboot por USB',
    'Booted Linux board': 'Placa Linux iniciada',
    '{name} is available for flashing only. Use Raw disk or SSH to dump a device.':
      '{name} solo está disponible para grabar. Usa Raw disk o SSH para volcar un dispositivo.',
    'flash only': 'solo grabación',

    // ---- Status bar ----
    'Cancelling operation…': 'Cancelando operación…',
    'Flashing image…': 'Grabando imagen…',
    'Dumping disk…': 'Volcando disco…',
    'Flash complete': 'Grabación completada',
    'Dump complete': 'Volcado completado',
    'Flash failed': 'Error al grabar',
    'Dump failed': 'Error al volcar',
    'Operation cancelled': 'Operación cancelada',
    'Scanning disks…': 'Buscando discos…',
    'Disk scan failed': 'Error al buscar discos',
    '{name} selected': '{name} seleccionado',
    'SSH dump selected': 'Volcado por SSH seleccionado',
    'Ready — select a disk': 'Listo: selecciona un disco',

    // ---- .bmap strip ----
    'No .bmap for {transport}': 'No hay .bmap para {transport}',
    '.bmap is only used by the Raw disk transport': '.bmap solo se usa con el transporte Raw disk',
    'No .bmap sidecar': 'Sin .bmap adicional',
    'Checksum verification unavailable': 'Verificación de sumas no disponible',
    'Mapped {size}': 'Asignados {size}',
    '{count} blocks': '{count} bloques',
    'BMAP · checksum OK': 'BMAP · suma correcta',
    'Mapped ranges will be verified': 'Se verificarán los rangos asignados',
    'BMAP · checksum mismatch': 'BMAP · la suma no coincide',
    '{detail} · verification will fail': '{detail} · la verificación fallará',
    'The .bmap checksum is invalid': 'La suma del archivo .bmap no es válida',
    'BMAP present': 'BMAP presente',
    'Checksum not validated at load time': 'Suma no validada al cargar',

    // ---- Image metadata / drop zone ----
    'Format': 'Formato',
    'Image size': 'Tamaño de imagen',
    'File size': 'Tamaño de archivo',
    'Drop an image here or click to choose a file': 'Arrastra una imagen aquí o haz clic para elegir un archivo',
    'Drop image here': 'Arrastra la imagen aquí',
    'or pick a file from disk': 'o elige un archivo del disco',
    'Choose image': 'Elegir imagen',
    'Inspecting image…': 'Analizando imagen…',
    'Choose another image': 'Elegir otra imagen',
    'Could not read this image': 'No se pudo leer esta imagen',
    'Clear image': 'Quitar imagen',
    'Drop another image here or click to replace': 'Arrastra otra imagen aquí o haz clic para reemplazarla',
    'Replace': 'Reemplazar',
    'Clear selected image': 'Quitar imagen seleccionada',
    'Image inspection failed': 'Error al analizar la imagen',

    // ---- Dump output ----
    'SSH device path': 'la ruta del dispositivo SSH',
    'selected disk': 'el disco seleccionado',
    'Enter a file name, or choose a folder with <strong>Browse…</strong>.':
      'Escribe un nombre de archivo o elige una carpeta con <strong>Examinar…</strong>.',
    'Custom output path. The file name and extension are kept exactly as entered.':
      'Ruta de salida personalizada. El nombre y la extensión se conservan tal como se escribieron.',
    'Default name follows the {source} and compression setting. Use <strong>Browse…</strong> to choose a folder, or type a path.':
      'El nombre predeterminado se basa en {source} y en el ajuste de compresión. Usa <strong>Examinar…</strong> para elegir una carpeta o escribe una ruta.',

    // ---- Disk list / details ----
    'Unknown': 'Desconocido',
    'Unknown disk': 'Disco desconocido',
    'Disk {index}': 'Disco {index}',
    'Select {title}': 'Seleccionar {title}',
    'System and fixed disks cannot be selected': 'Los discos del sistema y fijos no se pueden seleccionar',
    'System / fixed disk': 'Disco del sistema / fijo',
    'Serial: {serial}': 'N.º de serie: {serial}',
    'SN {serial}': 'S/N {serial}',
    'Could not list disks': 'No se pudieron listar los discos',
    'The disk scan failed.': 'Error al buscar discos.',
    'Try again': 'Reintentar',
    'No disks detected': 'No se detectaron discos',
    'Connect a board in <strong>U-Boot UMS mode</strong> or insert a microSD card, then refresh. Administrator rights are required to enumerate physical disks.':
      'Conecta una placa en <strong>modo U-Boot UMS</strong> o inserta una tarjeta microSD y actualiza. Se requieren permisos de administrador para enumerar los discos físicos.',
    'No removable disks detected. Only system and fixed disks are present; connect a USB, SD, or MMC device and refresh.':
      'No se detectaron discos extraíbles. Solo hay discos del sistema y fijos; conecta un dispositivo USB, SD o MMC y actualiza.',
    'Refresh failed: {error} Showing the last known disk list.':
      'Error al actualizar: {error} Se muestra la última lista de discos conocida.',
    'Scanning…': 'Buscando…',
    'Unavailable': 'No disponible',
    '0 found': '0 encontrados',
    '{count} selectable': '{count} seleccionables',
    '{label} · starts at {offset}': '{label} · empieza en {offset}',
    'No removable disks are available. Connect a device and refresh to inspect its partition layout.':
      'No hay discos extraíbles disponibles. Conecta un dispositivo y actualiza para inspeccionar su tabla de particiones.',
    'Select a candidate disk to inspect its partition layout.':
      'Selecciona un disco candidato para inspeccionar su tabla de particiones.',
    'Reading partition table from {drive}…': 'Leyendo la tabla de particiones de {drive}…',
    'Could not inspect this disk: {error}': 'No se pudo inspeccionar este disco: {error}',
    'unknown error': 'error desconocido',
    'Retry': 'Reintentar',
    'No partition information is available for this disk.': 'No hay información de particiones disponible para este disco.',
    'Full disk <strong>{full}</strong> · Trimmed <strong>{trimmed}</strong>':
      'Disco completo <strong>{full}</strong> · Recortado <strong>{trimmed}</strong>',
    'Full disk <strong>{full}</strong>': 'Disco completo <strong>{full}</strong>',
    'Full disk <strong>{full}</strong> · {sector} B sectors': 'Disco completo <strong>{full}</strong> · {sector} B por sector',
    'Partition layout': 'Tabla de particiones',
    '<strong>Dump stops at {size}</strong>, the end of partition p{index}. This reproduces a wic-like image.':
      '<strong>El volcado termina en {size}</strong>, al final de la partición p{index}. Así se genera una imagen tipo wic.',
    '<strong>Trim is off.</strong> The full disk ({full}) will be read instead of stopping at {trimmed}.':
      '<strong>El recorte está desactivado.</strong> Se leerá el disco completo ({full}) en lugar de detenerse en {trimmed}.',
    '<strong>Trimmed size unavailable.</strong> Trim is disabled and the full disk ({full}) will be read.':
      '<strong>Tamaño recortado no disponible.</strong> El recorte está desactivado y se leerá el disco completo ({full}).',
    '<strong>No partitions found.</strong> Trim is unavailable; the full disk ({full}) will be read.':
      '<strong>No se encontraron particiones.</strong> El recorte no está disponible; se leerá el disco completo ({full}).',
    '<strong>No partition table detected.</strong> Trim is unavailable — the full disk ({full}) will be read.':
      '<strong>No se detectó tabla de particiones.</strong> El recorte no está disponible; se leerá el disco completo ({full}).',
    '<strong>No partition table detected.</strong> The image will be written as-is; make sure this is the intended target.':
      '<strong>No se detectó tabla de particiones.</strong> La imagen se escribirá tal cual; asegúrate de que este es el destino correcto.',
    '<strong>No partitions found.</strong> The disk has a partition table but no readable partitions.':
      '<strong>No se encontraron particiones.</strong> El disco tiene tabla de particiones pero ninguna partición legible.',

    // ---- Target titles ----
    'UUU target': 'Destino UUU',
    'Write over USB serial download with NXP mfgtools uuu.': 'Escribe por descarga serie USB con uuu de NXP mfgtools.',
    'Fastboot target': 'Destino Fastboot',
    'Write the image to one partition of a USB fastboot device.': 'Escribe la imagen en una partición de un dispositivo fastboot USB.',
    '{count} found': '{count} encontrados',
    'SSH target': 'Destino SSH',
    'Flash a block device on a booted Linux board over SSH.': 'Graba un dispositivo de bloques en una placa Linux iniciada mediante SSH.',
    'SSH source': 'Origen SSH',
    'Read a block device from a booted Linux board. Nothing is written to it.': 'Lee un dispositivo de bloques de una placa Linux iniciada. No se escribe nada en él.',

    // ---- UUU ----
    'UUU download failed': 'Error al descargar UUU',
    'Checking for uuu.exe…': 'Buscando uuu.exe…',
    'uuu.exe found': 'uuu.exe encontrado',
    'UUU check failed': 'Error al comprobar UUU',
    'Could not check the executable.': 'No se pudo comprobar el ejecutable.',
    'UUU executable not found': 'Ejecutable UUU no encontrado',
    'Click <strong>Check</strong> to verify this executable.': 'Haz clic en <strong>Comprobar</strong> para verificar este ejecutable.',
    'Not checked yet. Click <strong>Check</strong> to look for uuu.exe.': 'Aún no comprobado. Haz clic en <strong>Comprobar</strong> para buscar uuu.exe.',
    'Downloading uuu.exe…': 'Descargando uuu.exe…',
    'Download UUU': 'Descargar UUU',
    'UUU executable': 'Ejecutable UUU',
    'Auto-detect uuu.exe (leave empty)': 'Detectar uuu.exe automáticamente (déjalo vacío)',
    'Check': 'Comprobar',
    'UUU is bundled with the app and detected automatically — leave this empty to use it. You can also select your own <span class="mono">uuu.exe</span>; if it is missing, download it again.':
      'UUU viene incluido con la aplicación y se detecta automáticamente: deja este campo vacío para usarlo. También puedes seleccionar tu propio <span class="mono">uuu.exe</span>; si falta, descárgalo de nuevo.',
    'Target': 'Destino',
    'Bootloader image': 'Imagen de bootloader',
    'No bootloader selected': 'Ningún bootloader seleccionado',
    'flash.bin / imx-boot from your Yocto deploy directory': 'flash.bin / imx-boot del directorio deploy de Yocto',
    'Clear bootloader image': 'Quitar imagen de bootloader',
    'Clear bootloader': 'Quitar bootloader',
    'Choose bootloader…': 'Elegir bootloader…',
    'Bootloader image required by UUU for serial download (flash.bin / imx-boot from your Yocto deploy dir).':
      'UUU necesita una imagen de bootloader para la descarga serie (flash.bin / imx-boot del directorio deploy de Yocto).',
    'UUU writes bootloader then the whole image (.wic, .wic.gz, .bz2, .zst) over USB serial download. Paths containing spaces are rejected by uuu; keep them space-free.':
      'UUU escribe primero el bootloader y después toda la imagen (.wic, .wic.gz, .bz2, .zst) mediante descarga serie USB. uuu rechaza las rutas con espacios; evita los espacios.',
    'uuu.exe was not found. Use Download UUU to fetch it again, or select your own copy with Browse…':
      'No se encontró uuu.exe. Usa Descargar UUU para obtenerlo de nuevo o selecciona tu propia copia con Examinar…',
    'UUU executable not found. Use Download UUU to fetch it.': 'No se encontró el ejecutable UUU. Usa Descargar UUU para obtenerlo.',
    'Could not check the UUU executable.': 'No se pudo comprobar el ejecutable UUU.',
    'Could not check the UUU executable: {error}': 'No se pudo comprobar el ejecutable UUU: {error}',
    'UUU downloaded and ready.': 'UUU descargado y listo.',
    'Could not download uuu.exe.': 'No se pudo descargar uuu.exe.',
    'Could not download uuu.exe: {error}': 'No se pudo descargar uuu.exe: {error}',
    'Could not open the executable picker: {error}': 'No se pudo abrir el selector de ejecutables: {error}',
    'Could not open the bootloader picker: {error}': 'No se pudo abrir el selector de bootloader: {error}',

    // ---- Fastboot ----
    'Fastboot device': 'Dispositivo fastboot',
    'Could not list fastboot devices': 'No se pudieron listar los dispositivos fastboot',
    'Unknown error.': 'Error desconocido.',
    'No fastboot device found': 'No se encontró ningún dispositivo fastboot',
    'In U-Boot run <span class="mono">fastboot usb 0</span>, connect USB OTG, and install a WinUSB driver for the fastboot interface if Windows shows it without a driver (e.g. Zadig).':
      'En U-Boot ejecuta <span class="mono">fastboot usb 0</span>, conecta USB OTG e instala un controlador WinUSB para la interfaz fastboot si Windows la muestra sin controlador (p. ej., Zadig).',
    'Refresh': 'Actualizar',
    'Refresh failed: {error} Showing the last known device list.':
      'Error al actualizar: {error} Se muestra la última lista de dispositivos conocida.',
    'Select a device to read its bootloader version and partitions.':
      'Selecciona un dispositivo para leer la versión de su bootloader y sus particiones.',
    'Devices appear here once a board is in fastboot mode.': 'Los dispositivos aparecen aquí cuando una placa está en modo fastboot.',
    'Reading {name}…': 'Leyendo {name}…',
    'Could not read this fastboot device': 'No se pudo leer este dispositivo fastboot',
    'Protocol {version}': 'Protocolo {version}',
    'Bootloader {version}': 'Bootloader {version}',
    'Product {product}': 'Producto {product}',
    'Fastboot device ready': 'Dispositivo fastboot listo',
    'Device information read.': 'Información del dispositivo leída.',
    '<strong>No partitions reported.</strong> Enter the partition name manually.':
      '<strong>No se informaron particiones.</strong> Escribe el nombre de la partición manualmente.',
    'Partitions · click to use': 'Particiones · haz clic para usar',
    'partition': 'partición',
    'Downloading Zadig…': 'Descargando Zadig…',
    'Download & open Zadig': 'Descargar y abrir Zadig',
    'zadig-2.9.exe is saved to the app data folder and opened automatically.':
      'zadig-2.9.exe se guarda en la carpeta de datos de la aplicación y se abre automáticamente.',
    'Zadig opened': 'Zadig abierto',
    'Zadig downloaded': 'Zadig descargado',
    'Zadig was downloaded and opened. Select the fastboot device (check its VID:PID above), choose the WinUSB driver, click Install Driver, close Zadig, then press Refresh.':
      'Zadig se descargó y se abrió. Selecciona el dispositivo fastboot (comprueba su VID:PID arriba), elige el controlador WinUSB, haz clic en Install Driver, cierra Zadig y pulsa Actualizar.',
    'Zadig was downloaded and opened. Select the fastboot device, install the WinUSB driver, then press Refresh.':
      'Zadig se descargó y se abrió. Selecciona el dispositivo fastboot, instala el controlador WinUSB y pulsa Actualizar.',
    'Zadig was downloaded and opened. Select the fastboot device (check its VID:PID), choose the WinUSB driver, click Install Driver, close Zadig, then press Refresh here.':
      'Zadig se descargó y se abrió. Selecciona el dispositivo fastboot (comprueba su VID:PID), elige el controlador WinUSB, haz clic en Install Driver, cierra Zadig y vuelve a pulsar Actualizar aquí.',
    'Could not open Zadig': 'No se pudo abrir Zadig',
    'The download failed.': 'La descarga falló.',
    'WinUSB driver': 'Controlador WinUSB',
    'Windows needs a WinUSB driver for the fastboot interface.': 'Windows necesita un controlador WinUSB para la interfaz fastboot.',
    'Fastboot devices': 'Dispositivos fastboot',
    'Partition': 'Partición',
    'GPT partition name, MBR name (e.g. mmcsd...), or U-Boot partition syntax like 0.1; gpt/mbr write the partition table.':
      'Nombre de partición GPT, nombre MBR (p. ej., mmcsd...) o sintaxis de partición de U-Boot como 0.1; gpt/mbr escriben la tabla de particiones.',
    'Reboot device after flashing': 'Reiniciar el dispositivo después de grabar',
    'Runs the fastboot reboot command once the partition is written.': 'Ejecuta el comando fastboot reboot cuando la partición se ha escrito.',
    'Zadig was downloaded and opened.': 'Zadig se descargó y se abrió.',
    'Zadig was downloaded.': 'Zadig se descargó.',
    'Could not download Zadig.': 'No se pudo descargar Zadig.',
    'Could not download Zadig: {error}': 'No se pudo descargar Zadig: {error}',
    'Unknown error while listing fastboot devices.': 'Error desconocido al listar los dispositivos fastboot.',
    'Could not list fastboot devices: {error}': 'No se pudieron listar los dispositivos fastboot: {error}',
    'Could not read the fastboot device.': 'No se pudo leer el dispositivo fastboot.',

    // ---- SSH ----
    'Checking for the Windows OpenSSH Client…': 'Buscando el cliente OpenSSH de Windows…',
    'OpenSSH Client ready': 'Cliente OpenSSH listo',
    'Installing OpenSSH Client… (this can take a minute)': 'Instalando el cliente OpenSSH… (puede tardar un minuto)',
    'Windows is adding the OpenSSH Client optional feature. Keep the app open until it finishes.':
      'Windows está agregando la característica opcional Cliente OpenSSH. Mantén la aplicación abierta hasta que termine.',
    'OpenSSH Client installation failed': 'Error al instalar el cliente OpenSSH',
    'Could not check for the OpenSSH Client': 'No se pudo comprobar el cliente OpenSSH',
    'OpenSSH Client not found': 'Cliente OpenSSH no encontrado',
    'ssh.exe was not found on this PC. Install the Windows OpenSSH Client to test, flash, or dump over SSH.':
      'No se encontró ssh.exe en este equipo. Instala el cliente OpenSSH de Windows para probar, grabar o volcar por SSH.',
    'Install OpenSSH Client': 'Instalar cliente OpenSSH',
    'Testing SSH connection…': 'Probando la conexión SSH…',
    'Connecting to {target}': 'Conectando con {target}',
    'Connection test failed': 'La prueba de conexión falló',
    'Could not connect over SSH.': 'No se pudo conectar por SSH.',
    'size unknown': 'tamaño desconocido',
    'Block device {device} · {size}': 'Dispositivo de bloques {device} · {size}',
    'Trimmed {size}': 'Recortado {size}',
    'Connected to {target}': 'Conectado a {target}',
    'Partitions': 'Particiones',
    '<strong>No partitions found.</strong> Trim is unavailable; the full device will be read.':
      '<strong>No se encontraron particiones.</strong> El recorte no está disponible; se leerá el dispositivo completo.',
    '<strong>No partitions found.</strong> Trim is unavailable; the full device will be written.':
      '<strong>No se encontraron particiones.</strong> El recorte no está disponible; se escribirá el dispositivo completo.',
    '<strong>No partition table detected.</strong> Trim is unavailable; the full device will be read.':
      '<strong>No se detectó tabla de particiones.</strong> El recorte no está disponible; se leerá el dispositivo completo.',
    '<strong>No partition table detected.</strong> The whole device will be written.':
      '<strong>No se detectó tabla de particiones.</strong> Se escribirá el dispositivo completo.',
    '{path} does not exist on {target}.': '{path} no existe en {target}.',
    '{path} is not a block device.': '{path} no es un dispositivo de bloques.',
    'Connected, but the device path is not usable': 'Conectado, pero la ruta del dispositivo no es utilizable',
    'Connection not tested. Click <strong>Test connection</strong> to verify the host, credentials, and device path.':
      'Conexión no probada. Haz clic en <strong>Probar conexión</strong> para verificar el host, las credenciales y la ruta del dispositivo.',
    'Hide password': 'Ocultar contraseña',
    'Show password': 'Mostrar contraseña',
    'Host': 'Host',
    'host': 'host',
    'Port': 'Puerto',
    '192.168.1.50 or board.local': '192.168.1.50 o board.local',
    'Username': 'Usuario',
    'Password': 'Contraseña',
    'empty password for default image': 'contraseña vacía para la imagen predeterminada',
    'Device path': 'Ruta del dispositivo',
    'mmcblk2 = eMMC, mmcblk1 = microSD on eDM-SBC-iMX8Mm.': 'mmcblk2 = eMMC, mmcblk1 = microSD en eDM-SBC-iMX8Mm.',
    'Testing…': 'Probando…',
    'Test connection': 'Probar conexión',
    'Press Enter in any field to test. Any change requires a new test.':
      'Pulsa Intro en cualquier campo para probar. Cualquier cambio requiere una nueva prueba.',
    'The OpenSSH Client is required to test and use this connection.': 'Se necesita el cliente OpenSSH para probar y usar esta conexión.',
    'Install the OpenSSH Client to continue.': 'Instala el cliente OpenSSH para continuar.',
    'Installing the OpenSSH Client…': 'Instalando el cliente OpenSSH…',
    'The OpenSSH Client is unavailable. Retry the check in the SSH panel.': 'El cliente OpenSSH no está disponible. Vuelve a comprobarlo en el panel SSH.',
    'Enter the host name or IP address.': 'Escribe el nombre de host o la dirección IP.',
    'Enter a port between 1 and 65535.': 'Escribe un puerto entre 1 y 65535.',
    'Enter a username.': 'Escribe un nombre de usuario.',
    'Enter the device path (for example /dev/mmcblk2).': 'Escribe la ruta del dispositivo (por ejemplo, /dev/mmcblk2).',
    'Could not check for the OpenSSH Client.': 'No se pudo comprobar el cliente OpenSSH.',
    'Could not check for the OpenSSH Client: {error}': 'No se pudo comprobar el cliente OpenSSH: {error}',
    'Could not install the OpenSSH Client.': 'No se pudo instalar el cliente OpenSSH.',
    'Could not install the OpenSSH Client: {error}': 'No se pudo instalar el cliente OpenSSH: {error}',
    'OpenSSH Client installed and ready.': 'Cliente OpenSSH instalado y listo.',

    // ---- Readiness hints ----
    'Operation in progress…': 'Operación en curso…',
    'Choose a readable image and a target disk to continue.': 'Elige una imagen legible y un disco de destino para continuar.',
    'Choose a readable image to continue.': 'Elige una imagen legible para continuar.',
    'Choose an image and a target disk to continue.': 'Elige una imagen y un disco de destino para continuar.',
    'Choose a source image to continue.': 'Elige una imagen de origen para continuar.',
    'Select a candidate target disk.': 'Selecciona un disco de destino candidato.',
    'Nothing is written until you confirm.': 'No se escribe nada hasta que confirmes.',
    'Checking for the UUU executable…': 'Buscando el ejecutable UUU…',
    'uuu.exe was not found. Use Download UUU or select it with Browse…': 'No se encontró uuu.exe. Usa Descargar UUU o selecciónalo con Examinar…',
    'Check the UUU executable to continue.': 'Comprueba el ejecutable UUU para continuar.',
    'Choose the UUU bootloader image.': 'Elige la imagen de bootloader de UUU.',
    'Bootloader is written first, then the whole image.': 'Primero se escribe el bootloader y después toda la imagen.',
    'Scanning for fastboot devices…': 'Buscando dispositivos fastboot…',
    'Select a fastboot device.': 'Selecciona un dispositivo fastboot.',
    'Connect a board in fastboot mode and refresh.': 'Conecta una placa en modo fastboot y actualiza.',
    'Reading device information…': 'Leyendo la información del dispositivo…',
    'Retry the device probe to continue.': 'Reintenta la detección del dispositivo para continuar.',
    'Enter a partition name or click a partition above.': 'Escribe un nombre de partición o haz clic en una partición de arriba.',
    'Only the chosen partition is written.': 'Solo se escribe la partición elegida.',
    'Test the SSH connection to continue.': 'Prueba la conexión SSH para continuar.',
    'Connection test failed. Fix the fields and test again.': 'La prueba de conexión falló. Corrige los campos y vuelve a probar.',
    'The device path does not exist on the host.': 'La ruta del dispositivo no existe en el host.',
    'The image is streamed uncompressed over SSH.': 'La imagen se transmite sin comprimir por SSH.',
    'Choose an output file to continue.': 'Elige un archivo de salida para continuar.',
    'The device is only read over SSH.': 'El dispositivo solo se lee por SSH.',
    'Select a source disk and choose an output file.': 'Selecciona un disco de origen y elige un archivo de salida.',
    'Select a source disk to continue.': 'Selecciona un disco de origen para continuar.',
    'Reading partition table…': 'Leyendo la tabla de particiones…',
    'The source disk is opened read-only.': 'El disco de origen se abre en modo de solo lectura.',

    // ---- Flash actions and options ----
    'Flash with UUU': 'Grabar con UUU',
    'Flash partition': 'Grabar partición',
    'Flash over SSH': 'Grabar por SSH',
    'UUU writes the whole image sequentially.': 'UUU escribe toda la imagen de forma secuencial.',
    'Fastboot writes the image data to the chosen partition; .bmap sparse skipping is not used.':
      'Fastboot escribe los datos de la imagen en la partición elegida; no se usa el salto de bloques dispersos de .bmap.',
    'The image is streamed uncompressed over SSH; .bmap sparse skipping is not used.':
      'La imagen se transmite sin comprimir por SSH; no se usa el salto de bloques dispersos de .bmap.',
    '<strong>.bmap files are only used by the Raw disk transport.</strong> {note}':
      '<strong>Los archivos .bmap solo se usan con el transporte Raw disk.</strong> {note}',
    'Choose an image to see whether a .bmap sidecar is available.': 'Elige una imagen para ver si hay un archivo .bmap disponible.',
    'No .bmap file found next to this image. Checksum verification is unavailable.':
      'No se encontró ningún archivo .bmap junto a esta imagen. La verificación de sumas no está disponible.',
    'Checksum verification is disabled. The image will only be written.': 'La verificación de sumas está desactivada. La imagen solo se escribirá.',
    'The .bmap checksum is invalid at load time. Verification will report a mismatch after writing.':
      'La suma del archivo .bmap no es válida al cargar. La verificación informará de una discrepancia después de escribir.',
    'Mapped ranges and checksums will be verified after writing ({size} mapped).':
      'Los rangos asignados y las sumas se verificarán después de escribir ({size} asignados).',
    'Mapped ranges will be verified after writing ({size} mapped).':
      'Los rangos asignados se verificarán después de escribir ({size} asignados).',
    'Verify .bmap checksums': 'Verificar sumas .bmap',
    'Validate mapped ranges after the image is written.': 'Valida los rangos asignados después de escribir la imagen.',

    // ---- Dump options ----
    'Reading partition table over SSH…': 'Leyendo la tabla de particiones por SSH…',
    'Partition table unavailable. The full device will be read.': 'Tabla de particiones no disponible. Se leerá el dispositivo completo.',
    'Test the SSH connection to read the partition table.': 'Prueba la conexión SSH para leer la tabla de particiones.',
    'The device path is not a usable block device.': 'La ruta del dispositivo no es un dispositivo de bloques utilizable.',
    'Image extent: {size} of {total} (ends after p{index}).': 'Extensión de la imagen: {size} de {total} (termina después de p{index}).',
    'Trim is off. The full device ({size}) will be read.': 'El recorte está desactivado. Se leerá el dispositivo completo ({size}).',
    'Partition table found, but the trimmed size is unavailable. The full device will be read.':
      'Se encontró tabla de particiones, pero el tamaño recortado no está disponible. Se leerá el dispositivo completo.',
    'No partition table detected. The full device will be read.': 'No se detectó tabla de particiones. Se leerá el dispositivo completo.',
    'Select a source disk to inspect its partition table.': 'Selecciona un disco de origen para inspeccionar su tabla de particiones.',
    'Partition table unavailable. The full disk will be read.': 'Tabla de particiones no disponible. Se leerá el disco completo.',
    'Trim is off. The full disk ({size}) will be read.': 'El recorte está desactivado. Se leerá el disco completo ({size}).',
    'Partition table found, but no usable partitions. The full disk will be read.':
      'Se encontró tabla de particiones, pero no hay particiones utilizables. Se leerá el disco completo.',
    'No partition table detected. The full disk will be read.': 'No se detectó tabla de particiones. Se leerá el disco completo.',
    'Compress with gzip (.gz)': 'Comprimir con gzip (.gz)',
    'Smaller image file, slightly slower to create.': 'Archivo de imagen más pequeño, algo más lento de crear.',
    'Trim to end of last partition': 'Recortar al final de la última partición',
    'Stops at the last partition to reproduce a wic-like image.': 'Se detiene en la última partición para generar una imagen tipo wic.',
    'Dump over SSH': 'Volcar por SSH',

    // ---- Confirmation modals ----
    'Cancel': 'Cancelar',
    'Confirm flash': 'Confirmar grabación',
    'Check the details below. Writing an image replaces the entire contents of the target disk.':
      'Revisa los detalles. Escribir una imagen reemplaza todo el contenido del disco de destino.',
    'Image': 'Imagen',
    'Skipped': 'Omitido',
    'Verify checksums (mismatch at load)': 'Verificar sumas (no coincide al cargar)',
    'Verify checksums ({size} mapped)': 'Verificar sumas ({size} asignados)',
    '<strong>All data on this disk will be permanently erased.</strong> Partitions, files, and bootloaders on {drive} will be replaced. This cannot be undone.':
      '<strong>Todos los datos de este disco se borrarán de forma permanente.</strong> Las particiones, archivos y bootloaders de {drive} se reemplazarán. Esta acción no se puede deshacer.',
    'I understand all data on this disk will be erased': 'Entiendo que todos los datos de este disco se borrarán',
    'Flash disk': 'Grabar disco',
    'Confirm UUU flash': 'Confirmar grabación con UUU',
    'UUU writes the bootloader and then the whole image to the target over USB serial download.':
      'UUU escribe el bootloader y después toda la imagen en el destino mediante descarga serie USB.',
    'Bootloader': 'Bootloader',
    'USB serial download (SDP)': 'Descarga serie USB (SDP)',
    'Version {version}': 'Versión {version}',
    '<strong>All data on the target {target} will be permanently erased.</strong> Partitions, files, and bootloaders will be replaced. This cannot be undone.':
      '<strong>Todos los datos del destino {target} se borrarán de forma permanente.</strong> Las particiones, archivos y bootloaders se reemplazarán. Esta acción no se puede deshacer.',
    'I understand all data on the target will be erased': 'Entiendo que todos los datos del destino se borrarán',
    'Confirm fastboot flash': 'Confirmar grabación con Fastboot',
    'Fastboot writes the image data directly to one partition on the selected USB device.':
      'Fastboot escribe los datos de la imagen directamente en una partición del dispositivo USB seleccionado.',
    'Device': 'Dispositivo',
    'Image data only — no .bmap sparse skipping': 'Solo datos de imagen; sin salto de bloques dispersos de .bmap',
    'Reboot': 'Reinicio',
    'After flashing': 'Después de grabar',
    'Not requested': 'No solicitado',
    '<strong>All data in partition {partition} on {label} will be permanently overwritten.</strong> This cannot be undone.':
      '<strong>Todos los datos de la partición {partition} en {label} se sobrescribirán de forma permanente.</strong> Esta acción no se puede deshacer.',
    'I understand partition {partition} will be overwritten': 'Entiendo que la partición {partition} se sobrescribirá',
    'Confirm SSH flash': 'Confirmar grabación por SSH',
    'The image is streamed uncompressed over SSH and written directly to the block device on the board.':
      'La imagen se transmite sin comprimir por SSH y se escribe directamente en el dispositivo de bloques de la placa.',
    'Verification': 'Verificación',
    'Not available': 'No disponible',
    'Checksums and .bmap are not verified over SSH': 'Las sumas y .bmap no se verifican por SSH',
    '<strong>Empty password.</strong> The SSH connection to {target} will be attempted with an empty password, as used by default Yocto images.':
      '<strong>Contraseña vacía.</strong> Se intentará la conexión SSH a {target} con contraseña vacía, como usan las imágenes Yocto predeterminadas.',
    '<strong>The image is written to {path} on {target}.</strong> All data on that device will be permanently overwritten. This cannot be undone.':
      '<strong>La imagen se escribirá en {path} en {target}.</strong> Todos los datos de ese dispositivo se sobrescribirán de forma permanente. Esta acción no se puede deshacer.',
    'I understand data on {path} will be overwritten': 'Entiendo que los datos de {path} se sobrescribirán',
    '{size} image · gzip': 'imagen de {size} · gzip',
    '{size} image · raw': 'imagen de {size} · raw',
    'sent uncompressed': 'enviada sin comprimir',
    'streamed uncompressed': 'transmitida sin comprimir',
    'Confirm dump': 'Confirmar volcado',
    'The disk will be read from start to finish and saved as an image file.':
      'El disco se leerá de principio a fin y se guardará como archivo de imagen.',
    'GZIP compressed': 'Comprimida con GZIP',
    'Raw image': 'Imagen sin comprimir',
    ' · trimmed to p{index}': ' · recortada hasta p{index}',
    ' · full disk': ' · disco completo',
    ' · full device': ' · dispositivo completo',
    'Image extent': 'Extensión de la imagen',
    'Stops at the end of partition p{index}': 'Termina al final de la partición p{index}',
    'Full disk': 'Disco completo',
    '<strong>Read-only operation.</strong> Nothing is written to the source disk.':
      '<strong>Operación de solo lectura.</strong> No se escribe nada en el disco de origen.',
    'Windows may briefly lock or dismount volumes on <strong>{drive}</strong> while the disk is being read. Close any open files on the disk before continuing.':
      'Windows puede bloquear o desmontar brevemente los volúmenes de <strong>{drive}</strong> mientras se lee el disco. Cierra los archivos abiertos en el disco antes de continuar.',
    'Unknown size': 'Tamaño desconocido',
    'Stops at the end of partition p{index} · full device {size}':
      'Termina al final de la partición p{index} · dispositivo completo {size}',
    'Full device · trim is off': 'Dispositivo completo · recorte desactivado',
    'Full device': 'Dispositivo completo',
    'Source device': 'Dispositivo de origen',
    'Confirm SSH dump': 'Confirmar volcado por SSH',
    'The block device is read over SSH from the start to the chosen extent and saved as an image file.':
      'El dispositivo de bloques se lee por SSH desde el inicio hasta la extensión elegida y se guarda como archivo de imagen.',
    '<strong>Read-only operation.</strong> Nothing is written to {path}.':
      '<strong>Operación de solo lectura.</strong> No se escribe nada en {path}.',
    'Dump speed depends on the network link to <strong>{target}</strong>. Keep the board powered and connected until the dump finishes.':
      'La velocidad del volcado depende del enlace de red con <strong>{target}</strong>. Mantén la placa encendida y conectada hasta que termine el volcado.',

    // ---- Operation overlay ----
    'Preparing…': 'Preparando…',
    'Preparing': 'Preparando',
    'Writing': 'Escribiendo',
    'Reading': 'Leyendo',
    'Verifying': 'Verificando',
    'Compressing': 'Comprimiendo',
    'Finishing': 'Finalizando',
    'Working': 'Trabajando',
    'Cancelling': 'Cancelando',
    'Cancelling flash…': 'Cancelando grabación…',
    'Cancelling dump…': 'Cancelando volcado…',
    'Flashing image': 'Grabando imagen',
    'Dumping disk': 'Volcando disco',
    'Written': 'Escrito',
    'Processed': 'Procesado',
    'Cancelling…': 'Cancelando…',
    'Waiting for the current block to finish safely. This can take a few seconds.':
      'Esperando a que el bloque actual termine de forma segura. Puede tardar unos segundos.',
    'Cancellation is cooperative and may take a few seconds.': 'La cancelación es cooperativa y puede tardar unos segundos.',
    'Speed': 'Velocidad',
    '{label} progress': 'Progreso de {label}',
    'Elapsed': 'Transcurrido',
    'Remaining': 'Restante',
    'Cancellation requested. Waiting for the operation to stop.': 'Cancelación solicitada. Esperando a que se detenga la operación.',
    'Flash image started.': 'Grabación de imagen iniciada.',
    'Dump disk started.': 'Volcado de disco iniciado.',
    'partition <span class="mono">{partition}</span>': 'partición <span class="mono">{partition}</span>',
    'bootloader': 'bootloader',
    'image': 'imagen',
    'Complete': 'Completado',

    // ---- Completion summary ----
    'Completed with warnings': 'Completado con advertencias',
    '<strong>Flash finished, but checksum verification reported a mismatch.</strong> Do not boot this disk. Re-flash the image or check the .bmap file, then try again.':
      '<strong>La grabación terminó, pero la verificación de sumas informó de una discrepancia.</strong> No inicies este disco. Vuelve a grabar la imagen o revisa el archivo .bmap e inténtalo de nuevo.',
    '<strong>Flash completed with warnings.</strong> Review the details below before using the device.':
      '<strong>Grabación completada con advertencias.</strong> Revisa los detalles de abajo antes de usar el dispositivo.',
    '<strong>Flash complete.</strong> UUU wrote the bootloader and the image to the target.':
      '<strong>Grabación completada.</strong> UUU escribió el bootloader y la imagen en el destino.',
    '<strong>Flash complete.</strong> The image was sent to partition {partition}.':
      '<strong>Grabación completada.</strong> La imagen se envió a la partición {partition}.',
    '<strong>Flash complete.</strong> The image was streamed to the device over SSH.':
      '<strong>Grabación completada.</strong> La imagen se transmitió al dispositivo por SSH.',
    '<strong>Flash complete.</strong> The image was written successfully. Checksums match.':
      '<strong>Grabación completada.</strong> La imagen se escribió correctamente. Las sumas coinciden.',
    '<strong>Flash complete.</strong> The image was written successfully.':
      '<strong>Grabación completada.</strong> La imagen se escribió correctamente.',
    '<strong>Dump completed with warnings.</strong> Review the details below before using the image.':
      '<strong>Volcado completado con advertencias.</strong> Revisa los detalles de abajo antes de usar la imagen.',
    '<strong>Dump complete.</strong> The image file is ready to flash to another device.':
      '<strong>Volcado completado.</strong> El archivo de imagen está listo para grabar en otro dispositivo.',
    '<strong>Dump complete.</strong> The image file is ready to flash to another disk.':
      '<strong>Volcado completado.</strong> El archivo de imagen está listo para grabar en otro disco.',
    'Bytes written': 'Bytes escritos',
    'Checksum verification': 'Verificación de sumas',
    'Mismatch': 'No coincide',
    'Passed': 'Correcta',
    'Ranges verified: {count}': 'Rangos verificados: {count}',
    'Data verified': 'Datos verificados',
    'Verification was turned off': 'La verificación estaba desactivada',
    'Elapsed time': 'Tiempo transcurrido',
    'Bytes sent': 'Bytes enviados',
    'Rebooted': 'Reiniciado',
    'Yes': 'Sí',
    'No': 'No',
    'Device restarted after flashing': 'El dispositivo se reinició después de grabar',
    'Reboot command did not complete': 'El comando de reinicio no se completó',
    'Reboot was not requested': 'No se solicitó reinicio',
    'Uncompressed size': 'Tamaño sin comprimir',
    'Warnings': 'Advertencias',
    'UUU log (tail)': 'Registro de UUU (cola)',
    'Flash another': 'Grabar otra',
    'Done': 'Listo',

    // ---- Error / cancelled state ----
    'Cancelled': 'Cancelada',
    'Failed': 'Error',
    'The operation was stopped before it finished.': 'La operación se detuvo antes de terminar.',
    'UUU could not write the bootloader and image.': 'UUU no pudo escribir el bootloader ni la imagen.',
    'The image could not be sent to the partition.': 'No se pudo enviar la imagen a la partición.',
    'The image could not be written over SSH.': 'No se pudo escribir la imagen por SSH.',
    'The image could not be written.': 'No se pudo escribir la imagen.',
    'The device could not be read over SSH.': 'No se pudo leer el dispositivo por SSH.',
    'The disk could not be dumped.': 'No se pudo volcar el disco.',
    'Operation cancelled by user.': 'Operación cancelada por el usuario.',
    'Dismiss': 'Cerrar',
    'Start over': 'Empezar de nuevo',
    'The flash operation failed.': 'La operación de grabación falló.',
    'The dump operation failed.': 'La operación de volcado falló.',
    'Could not request cancellation: {error}': 'No se pudo solicitar la cancelación: {error}',
    '{action}: {percent} percent, {phase}.': '{action}: {percent} por ciento, {phase}.',

    // ---- Toasts / misc ----
    'Dismiss notification': 'Cerrar notificación',
    'The selected disk is no longer available. The confirmation was closed.':
      'El disco seleccionado ya no está disponible. Se cerró la confirmación.',
    'The previously selected disk is no longer available.': 'El disco seleccionado anteriormente ya no está disponible.',
    'Unknown error while scanning disks.': 'Error desconocido al buscar discos.',
    'Could not list disks: {error}': 'No se pudieron listar los discos: {error}',
    'Could not inspect the disk.': 'No se pudo inspeccionar el disco.',
    'Could not inspect {drive}: {error}': 'No se pudo inspeccionar {drive}: {error}',
    'Could not read the image metadata.': 'No se pudieron leer los metadatos de la imagen.',
    'Could not inspect image: {error}': 'No se pudo analizar la imagen: {error}',
    'Could not open the image picker: {error}': 'No se pudo abrir el selector de imágenes: {error}',
    'Could not read the dropped file path. Use "Choose image" instead.':
      'No se pudo leer la ruta del archivo soltado. Usa «Elegir imagen» en su lugar.',
    'Could not open the save dialog: {error}': 'No se pudo abrir el cuadro de diálogo para guardar: {error}',
    'The image or target is no longer ready. Check the fields and try again.':
      'La imagen o el destino ya no están listos. Revisa los campos e inténtalo de nuevo.',
    'The source device or output file is no longer available. Check the fields and try again.':
      'El dispositivo de origen o el archivo de salida ya no están disponibles. Revisa los campos e inténtalo de nuevo.',
    'The image is no longer available. Choose it again.': 'La imagen ya no está disponible. Elígela de nuevo.',
    'The image or target disk is no longer available.': 'La imagen o el disco de destino ya no están disponibles.',
    'The UUU executable or bootloader is no longer available. Check them again.':
      'El ejecutable UUU o el bootloader ya no están disponibles. Compruébalos de nuevo.',
    'The fastboot device or partition is no longer available. Select the device again.':
      'El dispositivo fastboot o la partición ya no están disponibles. Selecciona el dispositivo de nuevo.',
    'The SSH connection is no longer ready. Test the connection again.': 'La conexión SSH ya no está lista. Prueba la conexión de nuevo.',
    'Choose an output file first.': 'Elige primero un archivo de salida.',
    'The source disk or output file is no longer available.': 'El disco de origen o el archivo de salida ya no están disponibles.',
    'Live progress updates are unavailable: {error}': 'Las actualizaciones de progreso en vivo no están disponibles: {error}',

    // ---- Auto-updater ----
    'Check for updates': 'Buscar actualizaciones',
    'New version available: v{version}': 'Nueva versión disponible: v{version}',
    'Update now': 'Actualizar ahora',
    'Open the update prompt': 'Abrir el aviso de actualización',
    'Could not check for updates: {error}': 'No se pudieron buscar actualizaciones: {error}',
    "You're up to date (v{version}).": 'La aplicación está actualizada (v{version}).',
    'Update available': 'Actualización disponible',
    'A new version of Yocto Dump & Flash is ready to install.': 'Hay una nueva versión de Yocto Dump & Flash lista para instalar.',
    'Version': 'Versión',
    'Current': 'Actual',
    'Latest': 'Más reciente',
    'Published {date}': 'Publicado el {date}',
    'Release notes': 'Notas de la versión',
    'No release notes were provided.': 'No se proporcionaron notas de la versión.',
    'Installer': 'Instalador',
    'Size': 'Tamaño',
    'Later': 'Más tarde',
    'Download & install': 'Descargar e instalar',
    'Installing update': 'Instalando actualización',
    'Downloading and verifying the update. Keep the app open.': 'Descargando y verificando la actualización. Mantén la aplicación abierta.',
    'Downloading': 'Descargando',
    'Launching': 'Iniciando',
    'Update progress': 'Progreso de la actualización',
    'The app will close and restart automatically.': 'La aplicación se cerrará y reiniciará automáticamente.',
    'Installing update…': 'Instalando actualización…',
    'Update is installing': 'La actualización se está instalando',
    'Update v{version} is installing. The app will close and restart automatically.': 'La actualización v{version} se está instalando. La aplicación se cerrará y reiniciará automáticamente.',
    'Close': 'Cerrar',
    'Installer not started': 'El instalador no se inició',
    'The update was downloaded, but the installer could not be started automatically.': 'La actualización se descargó, pero el instalador no se pudo iniciar automáticamente.',
    'The installer could not be started.': 'No se pudo iniciar el instalador.',
    'Installer path': 'Ruta del instalador',
    'Could not install the update': 'No se pudo instalar la actualización',
    'The download or verification did not finish. You can retry the installation.': 'La descarga o la verificación no terminó. Puedes reintentar la instalación.',
    'Update failed': 'Error en la actualización',
    'The update could not be installed.': 'No se pudo instalar la actualización.',
    'Preparing update…': 'Preparando la actualización…',
    'Downloading installer…': 'Descargando el instalador…',
    'Verifying checksum…': 'Verificando la suma de comprobación…',
    'Launching installer…': 'Iniciando el instalador…',
    'Installer launched. The app will close and restart automatically.': 'Instalador iniciado. La aplicación se cerrará y reiniciará automáticamente.',

    // ---- SSH network scan ----
    'Scan network': 'Escanear red',
    'Scanning network…': 'Escaneando la red…',
    'Scanning local network for SSH hosts (port 22)…': 'Buscando hosts SSH (puerto 22) en la red local…',
    'MAC prefix filter': 'Filtro de prefijo MAC',
    'Only show matching MAC prefix': 'Mostrar solo los que coinciden con el prefijo MAC',
    'Board manufacturer MAC prefix (Data Modul AG = 70:F1:76). Comma-separated prefixes allowed; matches from the start of the MAC.': 'Prefijo MAC del fabricante de la placa (Data Modul AG = 70:F1:76). Se permiten varios prefijos separados por comas; la coincidencia se busca desde el inicio de la MAC.',
    'Scanned {subnets} · {scannedHosts} hosts · {sshHostsCount} SSH host(s) found.': 'Escaneado {subnets} · {scannedHosts} hosts · {sshHostsCount} host(s) SSH encontrado(s).',
    'Scanned subnets: {subnets}': 'Subredes escaneadas: {subnets}',
    'Warning': 'Advertencia',
    'MAC unavailable': 'MAC no disponible',
    'Matches MAC filter': 'Coincide con el filtro MAC',
    'Not matched': 'Sin coincidencia',
    'Selected': 'Seleccionado',
    'Use': 'Usar',
    'Host set to {ip}. Run Test connection when ready.': 'Host establecido en {ip}. Ejecuta «Probar conexión» cuando quieras.',
    '{count} other SSH device(s) hidden by the MAC filter.': '{count} dispositivo(s) SSH más ocultos por el filtro MAC.',
    'Show all': 'Mostrar todos',
    'No devices with SSH port 22 were reachable on the local network.': 'No se encontraron dispositivos con el puerto SSH 22 accesibles en la red local.',
    'No SSH hosts match the MAC prefix filter ({filteredCount} other SSH device(s) hidden).': 'Ningún host SSH coincide con el filtro de prefijo MAC ({filteredCount} dispositivo(s) SSH más ocultos).',
    'Enter at least one hex MAC prefix.': 'Escribe al menos un prefijo MAC hexadecimal.',
    'Network scan failed': 'Error al escanear la red',
    'Network scan failed: {error}': 'Error al escanear la red: {error}',
    'SSH devices found': 'Dispositivos SSH encontrados',
    '{ms} ms': '{ms} ms'
  };

  var CATALOGS = { es: ES };

  // -------------------------------------------------------------------------
  // Backend progress messages. The Rust backend sends English `message`
  // strings on the progress channel; these templates translate the known
  // ones to Spanish. Anything that does not match is shown as returned.
  // -------------------------------------------------------------------------

  var ES_PROGRESS_PATTERNS = [
    // ops.rs / ssh.rs (shared stream helpers)
    [/^Preparing mapped block transfer$/, 'Preparando la transferencia de bloques asignados'],
    [/^Writing mapped data: blocks (.+)-(.+)$/, 'Escribiendo datos asignados: bloques $1-$2'],
    [/^Verified range blocks (.+)-(.+)$/, 'Rango verificado: bloques $1-$2'],
    [/^Flushing data to disk$/, 'Volcando los datos al disco'],
    [/^Preparing raw image transfer$/, 'Preparando la transferencia de la imagen'],
    [/^Writing image data$/, 'Escribiendo los datos de la imagen'],
    [/^Preparing disk dump$/, 'Preparando el volcado del disco'],
    [/^Reading disk and compressing image$/, 'Leyendo el disco y comprimiendo la imagen'],
    [/^Reading disk and writing image$/, 'Leyendo el disco y escribiendo la imagen'],
    [/^Flushing output file to disk$/, 'Volcando el archivo de salida al disco'],
    [/^Flash complete$/, ES['Flash complete']],
    [/^Dump complete$/, ES['Dump complete']],
    [/^Operation cancelled by user$/, ES['Operation cancelled by user.']],
    // uuu.rs
    [/^Starting UUU \((.+)\) for (eMMC|microSD)$/, 'Iniciando UUU ($1) para $2'],
    [/^Running UUU$/, 'Ejecutando UUU'],
    [/^Waiting for the i\.MX USB device\.\.\.$/, 'Esperando al dispositivo USB de i.MX...'],
    [/^UUU finished$/, 'UUU terminado'],
    // fastboot.rs
    [/^Opening fastboot device for partition '(.+)'$/, "Abriendo el dispositivo fastboot para la partición '$1'"],
    [/^Downloading image to RAM \((\d+) of (\d+) bytes\)$/, 'Descargando la imagen a la RAM ($1 de $2 bytes)'],
    [/^Downloading image to RAM \((.+)\)$/, 'Descargando la imagen a la RAM ($1)'],
    [/^Device is writing partition '(.+)' \.\.\.$/, "El dispositivo está escribiendo la partición '$1'..."],
    [/^Fastboot flash complete$/, 'Grabación con Fastboot completada'],
    // update.rs
    [/^Checking the latest release$/, 'Comprobando la última versión'],
    [/^Fetching checksum for (.+)$/, 'Obteniendo la suma de comprobación de $1'],
    [/^Downloading update v(.+)$/, 'Descargando la actualización v$1'],
    [/^Checksum verified; preparing the installer$/, 'Suma verificada; preparando el instalador'],
    [/^Launching the update installer$/, 'Iniciando el instalador de la actualización'],
    [/^Installer launched\. The app will restart automatically$/, 'Instalador iniciado. La aplicación se reiniciará automáticamente'],
    // preview simulation messages
    [/^Preparing image and target disk…$/, 'Preparando la imagen y el disco de destino…'],
    [/^Finalizing flash…$/, 'Finalizando la grabación…'],
    [/^Writing image data to (.+)…$/, 'Escribiendo los datos de la imagen en $1…'],
    [/^Verifying mapped ranges and checksums…$/, 'Verificando rangos asignados y sumas…'],
    [/^Reading partition layout…$/, 'Leyendo la tabla de particiones…'],
    [/^Reading partition layout from (.+)…$/, 'Leyendo la tabla de particiones de $1…'],
    [/^Finalizing compressed image…$/, 'Finalizando la imagen comprimida…'],
    [/^Finalizing image file…$/, 'Finalizando el archivo de imagen…'],
    [/^Compressing image with gzip…$/, 'Comprimiendo la imagen con gzip…'],
    [/^Starting uuu serial download…$/, 'Iniciando la descarga serie de uuu…'],
    [/^Done\.$/, 'Hecho.'],
    [/^Loading bootloader (.+)…$/, 'Cargando el bootloader $1…'],
    [/^Sending (.+) over USB…$/, 'Enviando $1 por USB…'],
    [/^Sending (.+) to partition (.+)…$/, 'Enviando $1 a la partición $2…'],
    [/^Writing (.+) to (.+)…$/, 'Escribiendo $1 en $2…'],
    [/^Waiting for uuu to finish…$/, 'Esperando a que uuu termine…'],
    [/^Preparing fastboot session…$/, 'Preparando la sesión de fastboot…'],
    [/^Rebooting device…$/, 'Reiniciando el dispositivo…'],
    [/^Finalizing partition write…$/, 'Finalizando la escritura de la partición…'],
    [/^Opening SSH session to (.+)…$/, 'Abriendo la sesión SSH con $1…'],
    [/^Closing SSH session…$/, 'Cerrando la sesión SSH…'],
    [/^Streaming image to (.+) on (.+)…$/, 'Transmitiendo la imagen a $1 en $2…'],
    [/^Reading (.+) from (.+)…$/, 'Leyendo $1 desde $2…'],
    [/^Reading (.+)…$/, 'Leyendo $1…'],
    [/^Preparing…$/, 'Preparando…'],
    [/^Finalizing…$/, 'Finalizando…']
  ];

  // -------------------------------------------------------------------------
  // State and core helpers
  // -------------------------------------------------------------------------

  var lang = 'en';

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function normalizeLocale(name) {
    var primary = String(name == null ? '' : name).trim().replace(/_/g, '-').split('-')[0].toLowerCase();
    return primary === 'es' ? 'es' : 'en';
  }

  function interpolate(template, params) {
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, function (match, name) {
      return has(params, name) ? String(params[name]) : match;
    });
  }

  function t(key, params) {
    var text = String(key == null ? '' : key);
    var catalog = CATALOGS[lang];
    if (catalog && has(catalog, text)) text = catalog[text];
    return interpolate(text, params);
  }

  function hasKey(key) {
    return has(ES, String(key == null ? '' : key));
  }

  function progressMessage(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text || lang === 'en') return text;
    for (var i = 0; i < ES_PROGRESS_PATTERNS.length; i += 1) {
      var pattern = ES_PROGRESS_PATTERNS[i];
      if (pattern[0].test(text)) return text.replace(pattern[0], pattern[1]);
    }
    return text;
  }

  function setDocumentLanguage() {
    if (document.documentElement) {
      document.documentElement.lang = lang;
      document.documentElement.classList.remove('i18n-loading');
    }
  }

  // Translate static markup: data-i18n / data-i18n-html plus the
  // placeholder / title / aria-label / content attributes.
  function apply(root) {
    var scope = root || document;
    if (!scope || typeof scope.querySelectorAll !== 'function') return;

    Array.prototype.forEach.call(scope.querySelectorAll('[data-i18n]'), function (el) {
      var key = el.getAttribute('data-i18n') || el.textContent.trim();
      el.textContent = t(key);
    });
    Array.prototype.forEach.call(scope.querySelectorAll('[data-i18n-html]'), function (el) {
      var key = el.getAttribute('data-i18n-html');
      if (key) el.innerHTML = t(key);
    });
    Array.prototype.forEach.call(scope.querySelectorAll('[data-i18n-placeholder]'), function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    Array.prototype.forEach.call(scope.querySelectorAll('[data-i18n-title]'), function (el) {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    Array.prototype.forEach.call(scope.querySelectorAll('[data-i18n-aria-label]'), function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
    });
    Array.prototype.forEach.call(scope.querySelectorAll('[data-i18n-content]'), function (el) {
      el.setAttribute('content', t(el.getAttribute('data-i18n-content')));
    });
    Array.prototype.forEach.call(scope.querySelectorAll('title[data-i18n]'), function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
  }

  // -------------------------------------------------------------------------
  // Language selection
  //   1. URL query ?lang=xx (or xx-YY) overrides.
  //   2. Tauri runtime: get_system_locale (fallback navigator.language).
  //   3. Browser preview: navigator.language.
  // -------------------------------------------------------------------------

  function queryLanguage() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var value = params.get('lang');
      if (value && String(value).trim()) return normalizeLocale(value);
    } catch (_) {
      // Ignore malformed query strings.
    }
    return null;
  }

  function browserLanguage() {
    try {
      return normalizeLocale((window.navigator && window.navigator.language) || 'en');
    } catch (_) {
      return 'en';
    }
  }

  function resolveLanguage() {
    var forced = queryLanguage();
    if (forced) return Promise.resolve(forced);

    var runtime = window.__TAURI__;
    if (runtime && runtime.core && typeof runtime.core.invoke === 'function') {
      try {
        return Promise.resolve(runtime.core.invoke('get_system_locale')).then(function (value) {
          var name = typeof value === 'string' ? value.trim() : '';
          return name ? normalizeLocale(name) : browserLanguage();
        }).catch(function () {
          return browserLanguage();
        });
      } catch (_) {
        return Promise.resolve(browserLanguage());
      }
    }
    return Promise.resolve(browserLanguage());
  }

  function finish(resolved) {
    lang = normalizeLocale(resolved);
    apply(document);
    setDocumentLanguage();
    return lang;
  }

  var ready;

  // In browser preview (and with ?lang=...) the language is known
  // synchronously, so the static markup is translated immediately.
  var forced = queryLanguage();
  var hasRuntime = Boolean(window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function');
  if (forced) {
    finish(forced);
    ready = Promise.resolve(lang);
  } else if (!hasRuntime) {
    finish(browserLanguage());
    ready = Promise.resolve(lang);
  } else {
    ready = resolveLanguage().then(finish, function () { return finish(browserLanguage()); });
  }

  window.I18n = {
    get lang() { return lang; },
    ready: ready,
    t: t,
    has: hasKey,
    apply: apply,
    progressMessage: progressMessage,
    normalize: normalizeLocale
  };
})();
