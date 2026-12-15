import { PrinterProfile, PrintSettings } from '../types/slicer';
import { computeLayerExposureSec } from './sliceHelpers';

export interface GooExportOptions {
  printer: PrinterProfile;
  settings: PrintSettings;
  layers: Uint8Array[];
  resX: number;
  resY: number;
  estimatedTimeSec: number;
  volumeMl: number;
  resinCost: number;
  previewSmallRgb565?: Uint16Array; // 116x116
  previewBigRgb565?: Uint16Array; // 290x290
}

/**
 * Encodes a single grayscale layer (resX * resY bytes) using Elegoo's open .goo RLE algorithm.
 */
function encodeGooRLE(pixels: Uint8Array): Uint8Array {
  const out: number[] = [];
  const total = pixels.length;
  let i = 0;

  const pushChunk = (typeBits: number, runLen: number, greyVal?: number) => {
    if (runLen <= 15) {
      out.push((typeBits << 6) | (0b00 << 4) | (runLen & 0x0f));
    } else if (runLen <= 4095) {
      out.push((typeBits << 6) | (0b01 << 4) | ((runLen >> 8) & 0x0f));
      out.push(runLen & 0xff);
    } else if (runLen <= 1048575) {
      out.push((typeBits << 6) | (0b10 << 4) | ((runLen >> 16) & 0x0f));
      out.push((runLen >> 8) & 0xff);
      out.push(runLen & 0xff);
    } else {
      const clamped = Math.min(runLen, 268435455);
      out.push((typeBits << 6) | (0b11 << 4) | ((clamped >> 24) & 0x0f));
      out.push((clamped >> 16) & 0xff);
      out.push((clamped >> 8) & 0xff);
      out.push(clamped & 0xff);
    }
    if (greyVal !== undefined) {
      out.push(greyVal & 0xff);
    }
  };

  while (i < total) {
    const v = pixels[i];
    let run = 1;
    while (i + run < total && pixels[i + run] === v && run < 1048575) {
      run++;
    }
    if (v === 0) {
      pushChunk(0b00, run);
    } else if (v === 255) {
      pushChunk(0b11, run);
    } else {
      pushChunk(0b01, run, v);
    }
    i += run;
  }

  return new Uint8Array(out);
}

function writeAsciiFixed(view: DataView, offset: number, str: string, len: number): number {
  for (let i = 0; i < len; i++) {
    view.setUint8(offset + i, i < str.length ? str.charCodeAt(i) & 0x7f : 0);
  }
  return offset + len;
}

function makeFallbackPreview(w: number, h: number, layers: Uint8Array[], resX: number, resY: number): Uint16Array {
  const out = new Uint16Array(w * h);
  // Subtle dark slate background + top-down projection of layers
  const bg = ((18 >> 3) << 11) | ((24 >> 2) << 5) | (38 >> 3);
  out.fill(bg);
  if (layers.length === 0) return out;

  const sampleStep = Math.max(1, Math.floor(layers.length / 24));
  for (let l = 0; l < layers.length; l += sampleStep) {
    const buf = layers[l];
    const shade = Math.min(255, Math.round(90 + (l / Math.max(1, layers.length)) * 155));
    const col565 = (((shade * 0.45) >> 3) << 11) | (((shade * 0.85) >> 2) << 5) | (shade >> 3);
    for (let py = 0; py < h; py++) {
      const sy = Math.min(resY - 1, Math.floor((py / h) * resY));
      const rowOff = sy * resX;
      for (let px = 0; px < w; px++) {
        const sx = Math.min(resX - 1, Math.floor((px / w) * resX));
        if (buf[rowOff + sx] > 64) {
          out[py * w + px] = col565;
        }
      }
    }
  }
  return out;
}

/**
 * Generates an official Elegoo .goo v3.0 binary print file (big-endian),
 * compatible with Elegoo Saturn 3/4, Mars 4/5, Jupiter SE, and UVtools.
 */
export function buildGooFile(opts: GooExportOptions): Blob {
  const { printer, settings, layers, resX, resY, estimatedTimeSec, volumeMl, resinCost } = opts;

  const smallPrev = opts.previewSmallRgb565 ?? makeFallbackPreview(116, 116, layers, resX, resY);
  const bigPrev = opts.previewBigRgb565 ?? makeFallbackPreview(290, 290, layers, resX, resY);

  // Header size in Elegoo .goo v3.0 spec:
  // Fixed fields + 116*116*2 + 2 + 290*290*2 + 2 = 195,931 bytes
  const HEADER_SIZE = 195931;
  const headerBuf = new ArrayBuffer(HEADER_SIZE);
  const hv = new DataView(headerBuf);
  let o = 0;

  // Version (4 bytes)
  o = writeAsciiFixed(hv, o, '3.0', 4);
  // Magic tag (8 bytes): 07 00 00 00 44 4C 50 00
  const magic = [0x07, 0x00, 0x00, 0x00, 0x44, 0x4c, 0x50, 0x00];
  for (const b of magic) hv.setUint8(o++, b);

  o = writeAsciiFixed(hv, o, 'ResinFlow', 32);
  o = writeAsciiFixed(hv, o, '2.0.0', 24);
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
  o = writeAsciiFixed(hv, o, nowStr, 24);
  o = writeAsciiFixed(hv, o, printer.name, 32);
  o = writeAsciiFixed(hv, o, 'MSLA', 32);
  o = writeAsciiFixed(hv, o, 'ResinFlow Profile', 32);

  hv.setUint16(o, settings.antiAliasingLevel ?? 1, false); o += 2;
  hv.setUint16(o, 0, false); o += 2; // greyLevel
  hv.setUint16(o, 0, false); o += 2; // blurLevel

  // Small preview (116x116 RGB565 BE) + delimiter 0x0D 0x0A
  for (let i = 0; i < 116 * 116; i++) {
    hv.setUint16(o, smallPrev[i] ?? 0, false);
    o += 2;
  }
  hv.setUint8(o++, 0x0d);
  hv.setUint8(o++, 0x0a);

  // Big preview (290x290 RGB565 BE) + delimiter 0x0D 0x0A
  for (let i = 0; i < 290 * 290; i++) {
    hv.setUint16(o, bigPrev[i] ?? 0, false);
    o += 2;
  }
  hv.setUint8(o++, 0x0d);
  hv.setUint8(o++, 0x0a);

  const liftSpeedMmMin = settings.liftSpeedMmMin ?? 65;
  const retractSpeedMmMin = settings.retractSpeedMmMin ?? 150;
  const liftDist1 = settings.liftDistanceMm ?? 5;
  const liftDist2 = settings.liftDistance2Mm ?? 0;
  const liftSpeed2 = settings.liftSpeed2MmMin ?? 180;
  const retractDist2 = liftDist2;
  const retractSpeed2 = settings.retractSpeed2MmMin ?? 65;
  const transLayers = settings.transitionLayers ?? 0;
  const lightOffSec = settings.lightOffDelaySec ?? 0.5;

  hv.setUint32(o, layers.length, false); o += 4;
  hv.setUint16(o, resX, false); o += 2;
  hv.setUint16(o, resY, false); o += 2;
  hv.setUint8(o++, 0); // xMirror
  hv.setUint8(o++, 0); // yMirror
  hv.setFloat32(o, printer.widthMm, false); o += 4;
  hv.setFloat32(o, printer.depthMm, false); o += 4;
  hv.setFloat32(o, printer.heightMm, false); o += 4;
  hv.setFloat32(o, settings.layerHeightMm, false); o += 4;
  hv.setFloat32(o, settings.normalExposureSec, false); o += 4;
  hv.setUint8(o++, 0); // exposureDelayMode (0 = turn-off time)
  hv.setFloat32(o, lightOffSec, false); o += 4;
  hv.setFloat32(o, 0, false); o += 4; // bottomBeforeLiftTime
  hv.setFloat32(o, 0, false); o += 4; // bottomAfterLiftTime
  hv.setFloat32(o, lightOffSec, false); o += 4; // bottomAfterRetractTime
  hv.setFloat32(o, 0, false); o += 4; // beforeLiftTime
  hv.setFloat32(o, 0, false); o += 4; // afterLiftTime
  hv.setFloat32(o, lightOffSec, false); o += 4; // afterRetractTime
  hv.setFloat32(o, settings.bottomExposureSec, false); o += 4;
  hv.setUint32(o, settings.bottomLayers, false); o += 4;
  hv.setFloat32(o, liftDist1, false); o += 4; // bottomLiftDistance
  hv.setFloat32(o, liftSpeedMmMin, false); o += 4; // bottomLiftSpeed
  hv.setFloat32(o, liftDist1, false); o += 4; // liftDistance
  hv.setFloat32(o, liftSpeedMmMin, false); o += 4; // liftSpeed
  hv.setFloat32(o, liftDist1, false); o += 4; // bottomRetractDistance
  hv.setFloat32(o, retractSpeedMmMin, false); o += 4; // bottomRetractSpeed
  hv.setFloat32(o, liftDist1, false); o += 4; // retractDistance
  hv.setFloat32(o, retractSpeedMmMin, false); o += 4; // retractSpeed
  hv.setFloat32(o, liftDist2, false); o += 4; // bottomLiftDistance2
  hv.setFloat32(o, liftSpeed2, false); o += 4; // bottomLiftSpeed2
  hv.setFloat32(o, liftDist2, false); o += 4; // liftDistance2
  hv.setFloat32(o, liftSpeed2, false); o += 4; // liftSpeed2
  hv.setFloat32(o, retractDist2, false); o += 4; // bottomRetractDistance2
  hv.setFloat32(o, retractSpeed2, false); o += 4; // bottomRetractSpeed2
  hv.setFloat32(o, retractDist2, false); o += 4; // retractDistance2
  hv.setFloat32(o, retractSpeed2, false); o += 4; // retractSpeed2
  hv.setUint16(o, 255, false); o += 2; // bottomLightPWM
  hv.setUint16(o, 255, false); o += 2; // lightPWM
  hv.setUint8(o++, 0); // advanceMode
  hv.setUint32(o, Math.max(1, Math.round(estimatedTimeSec)), false); o += 4;
  hv.setFloat32(o, volumeMl, false); o += 4;
  hv.setFloat32(o, volumeMl * 1.1, false); o += 4; // totalWeight (g)
  hv.setFloat32(o, resinCost, false); o += 4;
  o = writeAsciiFixed(hv, o, 'BRL', 8);
  hv.setUint32(o, HEADER_SIZE, false); o += 4; // offsetLayerContent
  hv.setUint8(o++, 1); // greyScaleLevel (0..255)
  hv.setUint16(o, transLayers, false); o += 2;

  const chunks: BlobPart[] = [headerBuf];

  for (let i = 0; i < layers.length; i++) {
    const rle = encodeGooRLE(layers[i]);
    let sum = 0;
    for (let k = 0; k < rle.length; k++) sum = (sum + rle[k]) & 0xff;
    const checksum = ~sum & 0xff;

    const layerHeader = new ArrayBuffer(74);
    const lv = new DataView(layerHeader);
    let lo = 0;
    const expSec = computeLayerExposureSec(i, settings);
    lv.setUint16(lo, 0, false); lo += 2; // pauseFlag
    lv.setFloat32(lo, 0, false); lo += 4; // pausePositionZ
    lv.setFloat32(lo, (i + 1) * settings.layerHeightMm, false); lo += 4; // layerPositionZ
    lv.setFloat32(lo, expSec, false); lo += 4; // layerExposureTime
    lv.setFloat32(lo, lightOffSec, false); lo += 4; // layerOffTime
    lv.setFloat32(lo, 0, false); lo += 4; // beforeLiftTime
    lv.setFloat32(lo, 0, false); lo += 4; // afterLiftTime
    lv.setFloat32(lo, lightOffSec, false); lo += 4; // afterRetractTime
    lv.setFloat32(lo, liftDist1, false); lo += 4;
    lv.setFloat32(lo, liftSpeedMmMin, false); lo += 4;
    lv.setFloat32(lo, liftDist2, false); lo += 4;
    lv.setFloat32(lo, liftSpeed2, false); lo += 4;
    lv.setFloat32(lo, liftDist1, false); lo += 4;
    lv.setFloat32(lo, retractSpeedMmMin, false); lo += 4;
    lv.setFloat32(lo, retractDist2, false); lo += 4;
    lv.setFloat32(lo, retractSpeed2, false); lo += 4;
    lv.setUint16(lo, 255, false); lo += 2; // lightPWM
    lv.setUint8(lo++, 0x0d);
    lv.setUint8(lo++, 0x0a);
    lv.setUint32(lo, rle.length + 2, false); lo += 4; // dataSize (0x55 + rle + checksum)

    const trailer = new Uint8Array([checksum, 0x0d, 0x0a]);
    chunks.push(layerHeader, new Uint8Array([0x55]), rle.buffer as ArrayBuffer, trailer);
  }

  // Official .goo ending marker (11 bytes)
  const ending = new Uint8Array([0x00, 0x00, 0x00, 0x07, 0x00, 0x00, 0x00, 0x44, 0x4c, 0x50, 0x00]);
  chunks.push(ending);

  return new Blob(chunks, { type: 'application/octet-stream' });
}

export function downloadGooFile(opts: GooExportOptions, fileName: string): void {
  const blob = buildGooFile(opts);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.goo') ? fileName : `${fileName}.goo`;
  a.click();
  URL.revokeObjectURL(url);
}
