import { PrinterProfile, PrintSettings } from '../types/slicer';

export interface CTBSlicedLayer {
  zHeightMm: number;
  exposureTimeSec: number;
  lightOffTimeSec: number;
  rleData: Uint8Array;
  litPixels: number;
}

export interface CTBExportInput {
  plateName: string;
  printer: PrinterProfile;
  settings: PrintSettings;
  layers: CTBSlicedLayer[];
  totalVolumeMl: number;
  estimatedTimeSec: number;
  estimatedCost: number;
  previewLargeRgba?: { width: number; height: number; data: Uint8Array };
  previewSmallRgba?: { width: number; height: number; data: Uint8Array };
}

/**
 * Encodes a grayscale/binary layer mask (0..255 per pixel) into CTB 7-bit RLE format.
 * Compatible with Creality LD-002H, ChiTuBox v2/v3, and UVtools.
 */
export function encodeCtbRle7(mask: Uint8Array): { rle: Uint8Array; litPixels: number } {
  const len = mask.length;
  // Pre-allocated growable typed buffer (avoids millions of boxed JS numbers & GC spikes)
  let cap = Math.max(4096, Math.min(len, 65536));
  let buf = new Uint8Array(cap);
  let pos = 0;

  const ensureCap = (need: number) => {
    if (pos + need <= cap) return;
    while (pos + need > cap) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(buf.subarray(0, pos));
    buf = next;
  };

  let litPixels = 0;
  let i = 0;
  while (i < len) {
    // Map 0..255 -> 7-bit 0..127
    const g = mask[i] >> 1;
    let run = 1;
    while (i + run < len && (mask[i + run] >> 1) === g && run < 0x0fffffff) {
      run++;
    }
    if (g > 0) litPixels += run;

    ensureCap(6);
    if (run === 1) {
      buf[pos++] = g & 0x7f;
    } else {
      buf[pos++] = (g & 0x7f) | 0x80;
      if (run <= 0x7f) {
        buf[pos++] = run;
      } else if (run <= 0x3fff) {
        buf[pos++] = ((run >> 8) & 0x3f) | 0x80;
        buf[pos++] = run & 0xff;
      } else if (run <= 0x1fffff) {
        buf[pos++] = ((run >> 16) & 0x1f) | 0xc0;
        buf[pos++] = (run >> 8) & 0xff;
        buf[pos++] = run & 0xff;
      } else {
        buf[pos++] = ((run >> 24) & 0x0f) | 0xe0;
        buf[pos++] = (run >> 16) & 0xff;
        buf[pos++] = (run >> 8) & 0xff;
        buf[pos++] = run & 0xff;
      }
    }
    i += run;
  }

  return { rle: buf.slice(0, pos), litPixels };
}

/**
 * Encodes an RGBA image into CTB RGB15 RLE thumbnail format for the printer touchscreen.
 * Matches UVtools `EncodeChituImageRGB15Rle` / ChiTuBox firmware decoder bit-for-bit.
 */
function encodePreviewRgb565Rle(
  width: number,
  height: number,
  rgba?: Uint8Array
): Uint8Array {
  const pixelCount = width * height;
  const out = new Uint8Array(pixelCount * 4 + 16);
  let pos = 0;

  const toRgb15 = (idx: number): number => {
    if (!rgba) return 0x18c5; // dark slate fallback (bit 5 cleared)
    const r = rgba[idx * 4] >> 3;
    const g = rgba[idx * 4 + 1] >> 2;
    const b = rgba[idx * 4 + 2] >> 3;
    // Clear bit 5 (0x0020) which CTB uses as the RLE repeat marker
    return ((r << 11) | (g << 5) | b) & ~0x0020;
  };

  let i = 0;
  while (i < pixelCount) {
    const color = toRgb15(i);
    let run = 1;
    while (i + run < pixelCount && run < 0x0fff && toRgb15(i + run) === color) {
      run++;
    }
    if (run === 1) {
      out[pos++] = color & 0xff;
      out[pos++] = (color >> 8) & 0xff;
    } else if (run === 2) {
      out[pos++] = color & 0xff;
      out[pos++] = (color >> 8) & 0xff;
      out[pos++] = color & 0xff;
      out[pos++] = (color >> 8) & 0xff;
    } else {
      const flagged = color | 0x0020;
      const countWord = (run - 1) | 0x3000;
      out[pos++] = flagged & 0xff;
      out[pos++] = (flagged >> 8) & 0xff;
      out[pos++] = countWord & 0xff;
      out[pos++] = (countWord >> 8) & 0xff;
    }
    i += run;
  }

  return out.slice(0, pos);
}

/**
 * ChiTuBox / UVtools bit-exact CTB layer RLE XOR keystream cipher.
 * Uses Math.imul for exact 32-bit unsigned wrapping arithmetic (matching C# unchecked uint).
 */
export function cryptCtbLayerBuffer(seed: number, layerIndex: number, data: Uint8Array): void {
  if (seed === 0) return;
  const uSeed = seed >>> 0;
  const uLayer = layerIndex >>> 0;
  const init = (Math.imul(uSeed, 0x2d83cdac) + 0xd8a83423) >>> 0;
  let key = Math.imul((Math.imul(uLayer, 0x1e1530cd) + 0xec3d47cd) >>> 0, init) >>> 0;

  let i = 0;
  const len = data.length;
  for (; i + 4 <= len; i += 4) {
    data[i] ^= key & 0xff;
    data[i + 1] ^= (key >>> 8) & 0xff;
    data[i + 2] ^= (key >>> 16) & 0xff;
    data[i + 3] ^= (key >>> 24) & 0xff;
    key = (key + init) >>> 0;
  }

  for (let shift = 0; i < len; i++, shift += 8) {
    data[i] ^= (key >>> shift) & 0xff;
  }
}

/**
 * Returns true if the printer's physical Chitu LCD expects portrait (min×max, e.g. 1620×2560)
 * in the CTB header while ResinFlow displays the build plate in landscape (max×min).
 * Handles legacy `.resinflow` project files where `ctbPortraitLcd` wasn't saved yet.
 */
export function shouldSwapCtbPortraitLcd(printer: PrinterProfile): boolean {
  if (typeof printer.ctbPortraitLcd === 'boolean') return printer.ctbPortraitLcd;
  const idOrName = `${printer.id} ${printer.name}`.toLowerCase();
  return (
    idOrName.includes('ld-002h') ||
    idOrName.includes('ld002h') ||
    idOrName.includes('ld-002r') ||
    idOrName.includes('mars 2')
  );
}

/**
 * Builds a complete spec-compliant binary `.ctb` (v3, Magic 0x12FD0086) ArrayBuffer
 * matching UVtools `ChituboxFile.cs` & Creality LD-002H / ChiTuBox firmware requirements:
 * - 112-byte Header (with Header.AntiAliasLevel = 1 and non-zero EncryptionKey)
 * - PreviewLarge (400×300) + PreviewSmall (200×125) RGB15 RLE thumbnails
 * - 60-byte PrintParameters
 * - 76-byte SlicerInfo + ASCII MachineName
 * - LayerDefs table (36 bytes/layer, TableSize = 84)
 * - Per-layer 84-byte LayerDefEx + XOR-encrypted RLE7 layer data
 */
export function buildCTBFileBuffer(input: CTBExportInput): ArrayBuffer {
  const { printer, settings, layers } = input;
  const layerCount = layers.length;
  const totalHeightMm = layerCount * settings.layerHeightMm;

  // Match physical LCD orientation (e.g. Creality LD-002H expects 1620x2560, 82.62x130.56 mm)
  const isPortraitLcd = shouldSwapCtbPortraitLcd(printer);
  const ctbResX = isPortraitLcd ? Math.min(printer.resX, printer.resY) : printer.resX;
  const ctbResY = isPortraitLcd ? Math.max(printer.resX, printer.resY) : printer.resY;
  const ctbBedX = isPortraitLcd ? Math.min(printer.widthMm, printer.depthMm) : printer.widthMm;
  const ctbBedY = isPortraitLcd ? Math.max(printer.widthMm, printer.depthMm) : printer.depthMm;

  const HEADER_SIZE = 112;       // 0x00..0x6F (29 fields, includes SlicerSize at 0x6C)
  const PREVIEW_HEADER_SIZE = 32;
  const PRINT_PARAMS_SIZE = 60;
  const SLICER_INFO_SIZE = 76;   // Fixed SlicerInfo fields before MachineName string
  const LAYER_DEF_SIZE = 36;
  const LAYER_DEF_EX_SIZE = 84;  // 36-byte LayerDef copy + 48-byte extended per-layer params

  const largeW = input.previewLargeRgba?.width ?? 400;
  const largeH = input.previewLargeRgba?.height ?? 300;
  const smallW = input.previewSmallRgba?.width ?? 200;
  const smallH = input.previewSmallRgba?.height ?? 125;

  const largeData = encodePreviewRgb565Rle(largeW, largeH, input.previewLargeRgba?.data);
  const smallData = encodePreviewRgb565Rle(smallW, smallH, input.previewSmallRgba?.data);

  // ASCII MachineName (not null-terminated in CTB v3, per UVtools ChituboxFile.cs)
  const machineNameStr = (printer.name || 'Creality LD-002H').replace(/[^\x20-\x7e]/g, '');
  const machineNameBytes = new Uint8Array(machineNameStr.length);
  for (let i = 0; i < machineNameStr.length; i++) {
    machineNameBytes[i] = machineNameStr.charCodeAt(i) & 0x7f;
  }

  // Deterministic non-zero 32-bit encryption key (required by Chitu CTB v3 firmware)
  const encryptionKey = (((Math.floor(Date.now() / 1000) ^ 0x5a3c9e17) >>> 0) | 0x01000101) >>> 0;

  // Official UVtools / ChiTuBox section order:
  // Header -> PreviewLarge -> PreviewSmall -> PrintParameters -> SlicerInfo + MachineName -> LayerDefs -> [LayerDefEx + EncryptedRLE]...
  const previewLargeHeaderOffset = HEADER_SIZE;
  const previewLargeDataOffset = previewLargeHeaderOffset + PREVIEW_HEADER_SIZE;
  const previewSmallHeaderOffset = previewLargeDataOffset + largeData.byteLength;
  const previewSmallDataOffset = previewSmallHeaderOffset + PREVIEW_HEADER_SIZE;
  const printParamsOffset = previewSmallDataOffset + smallData.byteLength;
  const slicerInfoOffset = printParamsOffset + PRINT_PARAMS_SIZE;
  const machineNameOffset = slicerInfoOffset + SLICER_INFO_SIZE;
  const layerDefsOffset = machineNameOffset + machineNameBytes.byteLength;
  const layerDataStartOffset = layerDefsOffset + layerCount * LAYER_DEF_SIZE;

  let totalLayerBlocksBytes = 0;
  for (const l of layers) {
    totalLayerBlocksBytes += LAYER_DEF_EX_SIZE + l.rleData.byteLength;
  }

  const totalSize = layerDataStartOffset + totalLayerBlocksBytes;
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // 1. Main CTB Header (112 bytes, little-endian)
  view.setUint32(0x00, 0x12fd0086, true); // CTB Magic
  view.setUint32(0x04, 3, true);          // Version 3 (native Creality LD-002H & ChiTuBox)
  view.setFloat32(0x08, ctbBedX, true);
  view.setFloat32(0x0c, ctbBedY, true);
  view.setFloat32(0x10, printer.heightMm, true);
  view.setUint32(0x14, 0, true);
  view.setUint32(0x18, 0, true);
  view.setFloat32(0x1c, totalHeightMm, true);
  view.setFloat32(0x20, settings.layerHeightMm, true);
  view.setFloat32(0x24, settings.normalExposureSec, true);
  view.setFloat32(0x28, settings.bottomExposureSec, true);
  view.setFloat32(0x2c, settings.lightOffDelaySec, true);
  view.setUint32(0x30, settings.bottomLayers, true);
  view.setUint32(0x34, ctbResX, true);
  view.setUint32(0x38, ctbResY, true);
  view.setUint32(0x3c, previewLargeHeaderOffset, true);
  view.setUint32(0x40, layerDefsOffset, true);
  view.setUint32(0x44, layerCount, true);
  view.setUint32(0x48, previewSmallHeaderOffset, true);
  view.setUint32(0x4c, Math.round(input.estimatedTimeSec), true);
  view.setUint32(0x50, 1, true);          // ProjectorType: 1 = LCD_X_MIRROR
  view.setUint32(0x54, printParamsOffset, true);
  view.setUint32(0x58, PRINT_PARAMS_SIZE, true);
  view.setUint32(0x5c, 1, true);          // Header.AntiAliasLevel MUST be 1 for CTB!
  view.setUint16(0x60, 255, true);        // Light PWM
  view.setUint16(0x62, 255, true);        // Bottom Light PWM
  view.setUint32(0x64, encryptionKey, true);
  view.setUint32(0x68, slicerInfoOffset, true);
  view.setUint32(0x6c, SLICER_INFO_SIZE, true);

  // 2. Large Preview Header (32 bytes) & Data
  view.setUint32(previewLargeHeaderOffset + 0x00, largeW, true);
  view.setUint32(previewLargeHeaderOffset + 0x04, largeH, true);
  view.setUint32(previewLargeHeaderOffset + 0x08, previewLargeDataOffset, true);
  view.setUint32(previewLargeHeaderOffset + 0x0c, largeData.byteLength, true);
  bytes.set(largeData, previewLargeDataOffset);

  // 3. Small Preview Header (32 bytes) & Data
  view.setUint32(previewSmallHeaderOffset + 0x00, smallW, true);
  view.setUint32(previewSmallHeaderOffset + 0x04, smallH, true);
  view.setUint32(previewSmallHeaderOffset + 0x08, previewSmallDataOffset, true);
  view.setUint32(previewSmallHeaderOffset + 0x0c, smallData.byteLength, true);
  bytes.set(smallData, previewSmallDataOffset);

  // 4. Print Parameters (60 bytes)
  const p = printParamsOffset;
  view.setFloat32(p + 0x00, settings.liftDistanceMm, true);    // BottomLiftHeight
  view.setFloat32(p + 0x04, settings.liftSpeedMmMin, true);    // BottomLiftSpeed
  view.setFloat32(p + 0x08, settings.liftDistanceMm, true);    // LiftHeight
  view.setFloat32(p + 0x0c, settings.liftSpeedMmMin, true);    // LiftSpeed
  view.setFloat32(p + 0x10, settings.retractSpeedMmMin, true); // RetractSpeed
  view.setFloat32(p + 0x14, input.totalVolumeMl, true);
  view.setFloat32(p + 0x18, input.totalVolumeMl * 1.15, true); // WeightG
  view.setFloat32(p + 0x1c, input.estimatedCost, true);
  view.setFloat32(p + 0x20, settings.lightOffDelaySec, true);  // BottomLightOffDelay
  view.setFloat32(p + 0x24, settings.lightOffDelaySec, true);  // LightOffDelay
  view.setUint32(p + 0x28, settings.bottomLayers, true);

  // 5. SlicerInfo (76 bytes) + ASCII MachineName (including TSMC 2-stage motion + Transition Layers)
  const liftDist2 = Math.max(0, settings.liftDistance2Mm ?? 0);
  const liftSpeed2 = liftDist2 > 0 ? Math.max(20, settings.liftSpeed2MmMin ?? 180) : 0;
  const retractSpeed2 = liftDist2 > 0 ? Math.max(20, settings.retractSpeed2MmMin ?? 65) : 0;
  const transitionCount = Math.max(0, Math.round(settings.transitionLayers ?? 0));

  const s = slicerInfoOffset;
  view.setFloat32(s + 0x00, liftDist2, true);      // BottomLiftHeight2
  view.setFloat32(s + 0x04, liftSpeed2, true);     // BottomLiftSpeed2
  view.setFloat32(s + 0x08, liftDist2, true);      // LiftHeight2
  view.setFloat32(s + 0x0c, liftSpeed2, true);     // LiftSpeed2
  view.setFloat32(s + 0x10, liftDist2, true);      // RetractHeight2
  view.setFloat32(s + 0x14, retractSpeed2, true);  // RetractSpeed2
  view.setFloat32(s + 0x18, 0, true);              // RestTimeAfterLift
  view.setUint32(s + 0x1c, machineNameOffset, true);
  view.setUint32(s + 0x20, machineNameBytes.byteLength, true);
  view.setUint8(s + 0x24, (settings.antiAliasingLevel ?? 1) > 1 ? 0x0f : 0x07); // AntiAliasFlag
  view.setUint16(s + 0x25, 0, true);               // Padding
  view.setUint8(s + 0x27, 0x30);                   // PerLayerSettings = 0x30 for CTB v3
  view.setUint32(s + 0x28, Math.floor(Date.now() / 60000) >>> 0, true); // ModifiedTimestampMinutes
  view.setUint32(s + 0x2c, settings.antiAliasingLevel ?? 1, true);      // User AntiAliasLevel
  view.setUint32(s + 0x30, 0x01060300, true);      // SoftwareVersion 1.6.3 (CTB v3 standard)
  view.setFloat32(s + 0x34, 0, true);              // RestTimeAfterRetract
  view.setFloat32(s + 0x38, 0, true);              // RestTimeAfterLift2
  view.setUint32(s + 0x3c, transitionCount, true); // TransitionLayerCount
  view.setUint32(s + 0x40, 0, true);               // PrintParametersV4Address (0 for v3)
  view.setUint32(s + 0x44, 0, true);               // Padding2
  view.setUint32(s + 0x48, 0, true);               // Padding3
  bytes.set(machineNameBytes, machineNameOffset);

  // 6. Layer Definitions Table (36B each) + Per-Layer LayerDefEx (84B) + Encrypted RLE7 Data
  let cursor = layerDataStartOffset;
  for (let i = 0; i < layerCount; i++) {
    const layer = layers[i];
    const layerExOff = cursor;
    const rleDataOff = layerExOff + LAYER_DEF_EX_SIZE;
    const rleSize = layer.rleData.byteLength;

    // Write LayerDef in main table (36 bytes)
    const defOff = layerDefsOffset + i * LAYER_DEF_SIZE;
    view.setFloat32(defOff + 0x00, layer.zHeightMm, true);
    view.setFloat32(defOff + 0x04, layer.exposureTimeSec, true);
    view.setFloat32(defOff + 0x08, layer.lightOffTimeSec, true);
    view.setUint32(defOff + 0x0c, rleDataOff, true);         // DataAddress points AFTER LayerDefEx
    view.setUint32(defOff + 0x10, rleSize, true);            // DataSize
    view.setUint32(defOff + 0x14, 0, true);                  // PageNumber
    view.setUint32(defOff + 0x18, LAYER_DEF_EX_SIZE, true);  // TableSize = 36 + 48 = 84
    view.setUint32(defOff + 0x1c, 0, true);                  // Unknown3
    view.setUint32(defOff + 0x20, 0, true);                  // Unknown4

    // Write LayerDefEx immediately before RLE data (84 bytes: 36B LayerDef copy + 48B extended)
    bytes.set(bytes.subarray(defOff, defOff + LAYER_DEF_SIZE), layerExOff);
    view.setUint32(layerExOff + 0x24, LAYER_DEF_EX_SIZE + rleSize, true); // TotalSize
    view.setFloat32(layerExOff + 0x28, settings.liftDistanceMm, true);    // LiftHeight (Stage 1)
    view.setFloat32(layerExOff + 0x2c, settings.liftSpeedMmMin, true);    // LiftSpeed (Stage 1)
    view.setFloat32(layerExOff + 0x30, liftDist2, true);                  // LiftHeight2 (Stage 2)
    view.setFloat32(layerExOff + 0x34, liftSpeed2, true);                 // LiftSpeed2 (Stage 2)
    view.setFloat32(layerExOff + 0x38, settings.retractSpeedMmMin, true); // RetractSpeed (Stage 1)
    view.setFloat32(layerExOff + 0x3c, liftDist2, true);                  // RetractHeight2 (Stage 2)
    view.setFloat32(layerExOff + 0x40, retractSpeed2, true);              // RetractSpeed2 (Stage 2)
    view.setFloat32(layerExOff + 0x44, 0, true);                          // RestTimeBeforeLift
    view.setFloat32(layerExOff + 0x48, 0, true);                          // RestTimeAfterLift
    view.setFloat32(layerExOff + 0x4c, 0, true);                          // RestTimeAfterRetract
    view.setFloat32(layerExOff + 0x50, 255, true);                        // LightPWM

    // Copy & XOR-encrypt RLE7 data in-place inside output buffer
    bytes.set(layer.rleData, rleDataOff);
    cryptCtbLayerBuffer(encryptionKey, i, bytes.subarray(rleDataOff, rleDataOff + rleSize));

    cursor = rleDataOff + rleSize;
  }

  return buffer;
}

/**
 * Triggers browser download of a `.ctb` file.
 */
export function downloadCTBFile(plateName: string, buffer: ArrayBuffer): void {
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${plateName.replace(/\s+/g, '_').toLowerCase()}.ctb`;
  a.click();
  URL.revokeObjectURL(url);
}
