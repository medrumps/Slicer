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
 * Encodes an RGBA image into CTB RGB565 RLE thumbnail format for the printer touchscreen.
 */
function encodePreviewRgb565Rle(
  width: number,
  height: number,
  rgba?: Uint8Array
): Uint8Array {
  const pixelCount = width * height;
  const out: number[] = [];

  const toRgb565 = (idx: number): number => {
    if (!rgba) return 0x18e5; // dark slate fallback
    const r = rgba[idx * 4] >> 3;
    const g = rgba[idx * 4 + 1] >> 2;
    const b = rgba[idx * 4 + 2] >> 3;
    // Clear bit 5 (0x0020) which CTB uses as the RLE repeat marker
    return ((r << 11) | (g << 5) | b) & ~0x0020;
  };

  let i = 0;
  while (i < pixelCount) {
    const color = toRgb565(i);
    let run = 1;
    while (i + run < pixelCount && run < 0x0fff && toRgb565(i + run) === color) {
      run++;
    }
    if (run === 1) {
      out.push(color & 0xff, (color >> 8) & 0xff);
    } else if (run === 2) {
      out.push(color & 0xff, (color >> 8) & 0xff);
      out.push(color & 0xff, (color >> 8) & 0xff);
    } else {
      const flagged = color | 0x0020;
      const countWord = (run - 1) | 0x3000;
      out.push(flagged & 0xff, (flagged >> 8) & 0xff);
      out.push(countWord & 0xff, (countWord >> 8) & 0xff);
    }
    i += run;
  }

  return new Uint8Array(out);
}

/**
 * Builds a complete binary `.ctb` (v2 unencrypted) ArrayBuffer compatible with Creality LD-002H.
 */
export function buildCTBFileBuffer(input: CTBExportInput): ArrayBuffer {
  const { printer, settings, layers } = input;
  const layerCount = layers.length;
  const totalHeightMm = layerCount * settings.layerHeightMm;

  const HEADER_SIZE = 108;
  const PRINT_PARAMS_SIZE = 60;
  const PREVIEW_HEADER_SIZE = 32;
  const LAYER_DEF_SIZE = 36;

  const largeW = input.previewLargeRgba?.width ?? 400;
  const largeH = input.previewLargeRgba?.height ?? 300;
  const smallW = input.previewSmallRgba?.width ?? 200;
  const smallH = input.previewSmallRgba?.height ?? 125;

  const largeData = encodePreviewRgb565Rle(largeW, largeH, input.previewLargeRgba?.data);
  const smallData = encodePreviewRgb565Rle(smallW, smallH, input.previewSmallRgba?.data);

  // Sequential layout offsets
  const printParamsOffset = HEADER_SIZE;
  const previewLargeHeaderOffset = printParamsOffset + PRINT_PARAMS_SIZE;
  const previewLargeDataOffset = previewLargeHeaderOffset + PREVIEW_HEADER_SIZE;
  const previewSmallHeaderOffset = previewLargeDataOffset + largeData.byteLength;
  const previewSmallDataOffset = previewSmallHeaderOffset + PREVIEW_HEADER_SIZE;
  const layerDefsOffset = previewSmallDataOffset + smallData.byteLength;
  const layerDataStartOffset = layerDefsOffset + layerCount * LAYER_DEF_SIZE;

  let totalLayerBytes = 0;
  for (const l of layers) totalLayerBytes += l.rleData.byteLength;

  const totalSize = layerDataStartOffset + totalLayerBytes;
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // 1. Main CTB Header (108 bytes, little-endian)
  view.setUint32(0x00, 0x12fd0086, true); // CTB Magic
  view.setUint32(0x04, 2, true); // Version 2 (unencrypted, native Creality LD-002H)
  view.setFloat32(0x08, printer.widthMm, true);
  view.setFloat32(0x0c, printer.depthMm, true);
  view.setFloat32(0x10, printer.heightMm, true);
  view.setUint32(0x14, 0, true);
  view.setUint32(0x18, 0, true);
  view.setFloat32(0x1c, totalHeightMm, true);
  view.setFloat32(0x20, settings.layerHeightMm, true);
  view.setFloat32(0x24, settings.normalExposureSec, true);
  view.setFloat32(0x28, settings.bottomExposureSec, true);
  view.setFloat32(0x2c, settings.lightOffDelaySec, true);
  view.setUint32(0x30, settings.bottomLayers, true);
  view.setUint32(0x34, printer.resX, true);
  view.setUint32(0x38, printer.resY, true);
  view.setUint32(0x3c, previewLargeHeaderOffset, true);
  view.setUint32(0x40, layerDefsOffset, true);
  view.setUint32(0x44, layerCount, true);
  view.setUint32(0x48, previewSmallHeaderOffset, true);
  view.setUint32(0x4c, Math.round(input.estimatedTimeSec), true);
  view.setUint32(0x50, 1, true); // LCD_X_MIRROR
  view.setUint32(0x54, printParamsOffset, true);
  view.setUint32(0x58, PRINT_PARAMS_SIZE, true);
  view.setUint32(0x5c, settings.antiAliasingLevel ?? 1, true); // Anti-alias level (1, 2, 4)
  view.setUint16(0x60, 255, true); // Light PWM
  view.setUint16(0x62, 255, true); // Bottom Light PWM
  view.setUint32(0x64, 0, true); // Encryption key = 0 (unencrypted)
  view.setUint32(0x68, 0, true); // Slicer config offset

  // 2. Print Parameters (60 bytes)
  const p = printParamsOffset;
  view.setFloat32(p + 0x00, settings.liftDistanceMm, true);
  view.setFloat32(p + 0x04, settings.liftSpeedMmMin, true);
  view.setFloat32(p + 0x08, settings.liftDistanceMm, true);
  view.setFloat32(p + 0x0c, settings.liftSpeedMmMin, true);
  view.setFloat32(p + 0x10, settings.retractSpeedMmMin, true);
  view.setFloat32(p + 0x14, input.totalVolumeMl, true);
  view.setFloat32(p + 0x18, input.totalVolumeMl * 1.15, true); // weight in grams
  view.setFloat32(p + 0x1c, input.estimatedCost, true);
  view.setFloat32(p + 0x20, settings.lightOffDelaySec, true);
  view.setFloat32(p + 0x24, settings.lightOffDelaySec, true);
  view.setUint32(p + 0x28, settings.bottomLayers, true);

  // 3. Large Preview Header & Data
  view.setUint32(previewLargeHeaderOffset + 0x00, largeW, true);
  view.setUint32(previewLargeHeaderOffset + 0x04, largeH, true);
  view.setUint32(previewLargeHeaderOffset + 0x08, previewLargeDataOffset, true);
  view.setUint32(previewLargeHeaderOffset + 0x0c, largeData.byteLength, true);
  bytes.set(largeData, previewLargeDataOffset);

  // 4. Small Preview Header & Data
  view.setUint32(previewSmallHeaderOffset + 0x00, smallW, true);
  view.setUint32(previewSmallHeaderOffset + 0x04, smallH, true);
  view.setUint32(previewSmallHeaderOffset + 0x08, previewSmallDataOffset, true);
  view.setUint32(previewSmallHeaderOffset + 0x0c, smallData.byteLength, true);
  bytes.set(smallData, previewSmallDataOffset);

  // 5. Layer Definitions Table + RLE Layer Data Blocks
  let cursor = layerDataStartOffset;
  for (let i = 0; i < layerCount; i++) {
    const layer = layers[i];
    const defOff = layerDefsOffset + i * LAYER_DEF_SIZE;
    view.setFloat32(defOff + 0x00, layer.zHeightMm, true);
    view.setFloat32(defOff + 0x04, layer.exposureTimeSec, true);
    view.setFloat32(defOff + 0x08, layer.lightOffTimeSec, true);
    view.setUint32(defOff + 0x0c, cursor, true);
    view.setUint32(defOff + 0x10, layer.rleData.byteLength, true);

    bytes.set(layer.rleData, cursor);
    cursor += layer.rleData.byteLength;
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
