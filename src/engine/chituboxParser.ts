import * as THREE from 'three';
import {
  SupportBrace,
  SupportItem,
  SupportSettings,
  SupportTrunk,
  Vec3,
} from '../types/slicer';
import { normalizeGeometry } from './geometryUtils';

const CBX_MAGIC = 0xab231243;
const TAG_EA = 0xea342389;
const REC_SIZE = 72;
const TIP_SUB = 1;
const MODEL_HDR_SUB = 2;
const PILLAR_SUB = 3;
const BASE_SUB = 4;
const FOOT_SUB = 5;
const SUMMARY_SUB = 6;
const KNOT_SUB = 9;
const TWIG_SUB = 12;

const INLINE_PAD = 436;
const INLINE_PAD_MAX = 512;
const COORD_LIMIT = 500;
const BRACE_XY_MIN = 0.3;
const MIN_PROBE_TRIS = 100;
const PROBE_DELTA_MAX = 128;
const ABS_PROBE_LIMIT = 65536;
const NO_SUPPORT = 0xffffffff;

let cbxIdCounter = 1;
const nextCbxId = (prefix: string) => `${prefix}_cbx_${Date.now().toString(36)}_${cbxIdCounter++}`;

function u32(view: DataView, off: number): number {
  return view.getUint32(off, true);
}
function f32(view: DataView, off: number): number {
  return view.getFloat32(off, true);
}

function decodeCString(bytes: Uint8Array, ptr: number, max: number): string {
  if (ptr <= 0 || ptr >= bytes.length) return '';
  let end = ptr;
  const limit = Math.min(ptr + max, bytes.length);
  while (end < limit && bytes[end] !== 0) end++;
  try {
    return new TextDecoder('utf-8').decode(bytes.subarray(ptr, end)).replace(/^;+/, '').trim();
  } catch {
    return '';
  }
}

function resolveSupportBlock(view: DataView, len: number, supPtr: number): number | null {
  if (supPtr + 8 <= len) {
    const authored = u32(view, supPtr + 4);
    if (authored > 0 && authored + 4 <= len && u32(view, authored) === TAG_EA) return authored;
  }
  for (const pad of [INLINE_PAD, 416]) {
    const base = supPtr + pad;
    if (base > 0 && base + 4 <= len && u32(view, base) === TAG_EA) return base;
  }
  const limit = Math.min(len - 4, supPtr + INLINE_PAD_MAX);
  for (let base = Math.max(0, supPtr); base <= limit; base += 4) {
    if (u32(view, base) === TAG_EA) return base;
  }
  return null;
}

interface RawSupportRec {
  sub: number;
  x: number;
  y: number;
  topZ: number;
  x2: number;
  y2: number;
  botZ: number;
  paramA: number;
  paramB: number;
}

function decodeSupportRecords(
  view: DataView,
  recBase: number,
  geoPtr: number,
  zOff: number
): RawSupportRec[] {
  let totalRecBytes = geoPtr - recBase;
  if (totalRecBytes <= 0 || recBase + totalRecBytes > view.byteLength) {
    let end = recBase;
    while (end + REC_SIZE <= view.byteLength && u32(view, end) === TAG_EA) {
      end += REC_SIZE;
    }
    totalRecBytes = end - recBase;
  }
  const totalRecs = Math.floor(totalRecBytes / REC_SIZE);
  const recs: RawSupportRec[] = [];

  for (let i = 0; i < totalRecs; i++) {
    const base = recBase + i * REC_SIZE;
    if (u32(view, base) !== TAG_EA) continue;
    let sub = u32(view, base + 4);
    if (sub === SUMMARY_SUB) continue;

    const x = f32(view, base + 8);
    const y = f32(view, base + 12);
    const topZ = f32(view, base + 16);
    const x2 = f32(view, base + 20);
    const y2 = f32(view, base + 24);
    const botZ = f32(view, base + 28);
    const paramA = f32(view, base + 32);
    const paramB = f32(view, base + 36);

    if (sub === MODEL_HDR_SUB) {
      const spans = Math.abs(topZ - botZ) > 0.05 && paramA > 0 && paramB > 0;
      if (!spans) continue;
      sub = TIP_SUB;
    }

    recs.push({
      sub,
      x,
      y,
      topZ: topZ + zOff,
      x2,
      y2,
      botZ: botZ + zOff,
      paramA,
      paramB,
    });
  }
  return recs;
}

/** Converts ChiTuBox Z-up [x, y, z] to ResinFlow Three.js Y-up [x, z, -y] */
function cbxToThree(x: number, y: number, z: number): Vec3 {
  return [x, z, -y];
}

export interface ParsedChituboxModel {
  name: string;
  geometry: THREE.BufferGeometry;
  size: Vec3;
  volumeMm3: number;
  originalCenter: Vec3;
  position: Vec3;
  supports: SupportItem[];
  trunks: SupportTrunk[];
  braces: SupportBrace[];
}

export interface ParsedChituboxResult {
  filename: string;
  models: ParsedChituboxModel[];
  totalSupports: number;
  totalTrunks: number;
  totalBraces: number;
}

/**
 * Parses a binary `.chitubox` project file (magic 0xAB231243), extracting every embedded
 * 3D model mesh AND rebuilding its parametric ChiTuBox supports (pillars, tips, braces, twigs)
 * into native editable ResinFlow supports!
 */
export async function parseChituboxFile(
  file: File,
  supportSettings: SupportSettings
): Promise<ParsedChituboxResult> {
  const buffer = await file.arrayBuffer();
  return parseChituboxBuffer(buffer, file.name, supportSettings);
}

export function parseChituboxBuffer(
  buffer: ArrayBuffer,
  sourceName: string,
  supportSettings: SupportSettings
): ParsedChituboxResult {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const len = bytes.length;

  if (len < 16 || u32(view, 0) !== CBX_MAGIC) {
    const magicHex = len >= 4 ? `0x${u32(view, 0).toString(16)}` : 'vazio';
    throw new Error(
      `Arquivo .chitubox não reconhecido (cabeçalho ${magicHex}). Apenas arquivos .chitubox clássicos (0xab231243) são suportados no momento.`
    );
  }

  const nInstances = u32(view, 4);
  const tablePtr = u32(view, 8);
  const ptrBlock = u32(view, 12);
  const ptrBlockUsable = ptrBlock > 0 && ptrBlock + 16 <= len;
  const meshOffset = ptrBlockUsable ? u32(view, ptrBlock + 12) : u32(view, 424);
  const tableDelta = ptrBlockUsable ? u32(view, ptrBlock + 8) : 444;

  const TAIL = 256;
  const STRIDE = 680;

  const recordLooksValid = (recBase: number): boolean => {
    const tail = recBase + TAIL;
    if (recBase < 0 || tail + 28 > len) return false;
    const geoStart = u32(view, tail + 16);
    const byteCount = u32(view, tail + 20);
    return (
      geoStart > 0 &&
      geoStart < len &&
      byteCount > 0 &&
      geoStart + byteCount <= len &&
      byteCount % 36 === 0 &&
      byteCount / 36 >= MIN_PROBE_TRIS
    );
  };

  const baseLooksValid = (recBase: number): boolean => {
    if (!recordLooksValid(recBase)) return false;
    if (nInstances >= 2 && !recordLooksValid(recBase + STRIDE)) return false;
    return true;
  };

  const findRecordBase = (): number => {
    const expected = meshOffset + tableDelta;
    if (meshOffset > 0 && meshOffset < len && baseLooksValid(expected)) return expected;
    if (tablePtr > 0 && tablePtr < len && baseLooksValid(tablePtr)) return tablePtr;
    if (meshOffset > 0 && meshOffset < len) {
      for (let d = 1; d <= PROBE_DELTA_MAX; d++) {
        if (baseLooksValid(expected - d)) return expected - d;
        if (baseLooksValid(expected + d)) return expected + d;
      }
    }
    for (let cand = 0; cand < Math.min(ABS_PROBE_LIMIT, len); cand += 4) {
      if (baseLooksValid(cand)) return cand;
    }
    return expected;
  };

  const REC_BASE = findRecordBase();

  // Compute global Z offset so the lowest support foot / raft lands cleanly on Z = 0
  let minZ = 0.0;
  for (let k = 0; k < nInstances; k++) {
    const tail = REC_BASE + k * STRIDE + TAIL;
    if (tail + 28 > len) break;
    const supPtr = u32(view, tail + 12);
    if (supPtr === NO_SUPPORT || supPtr === 0) continue;
    const blockBase = resolveSupportBlock(view, len, supPtr);
    if (blockBase === null) continue;
    let rb = blockBase;
    for (; rb + REC_SIZE <= len && u32(view, rb) === TAG_EA; rb += REC_SIZE) {
      const sub = u32(view, rb + 4);
      if (sub === SUMMARY_SUB) continue;
      const topZ = f32(view, rb + 16);
      const botZ = f32(view, rb + 28);
      if (!Number.isNaN(topZ) && topZ > -500 && topZ < minZ) minZ = topZ;
      if (!Number.isNaN(botZ) && botZ > -500 && botZ < minZ) minZ = botZ;
    }
    const geoStart = u32(view, tail + 16);
    const geoEnd = geoStart + u32(view, tail + 20);
    const bakedStart = rb;
    const bakedEnd = geoStart > bakedStart ? geoStart : geoEnd;
    if (bakedEnd > bakedStart && bakedEnd <= len) {
      for (let i = bakedStart + 8; i + 4 <= bakedEnd; i += 12) {
        const z = f32(view, i);
        if (!Number.isNaN(z) && z > -500 && z < minZ) minZ = z;
      }
    }
  }
  const zOff = -minZ;

  const models: ParsedChituboxModel[] = [];
  let totalSupports = 0;
  let totalTrunks = 0;
  let totalBraces = 0;

  for (let k = 0; k < nInstances; k++) {
    const rec = REC_BASE + k * STRIDE;
    const tail = rec + TAIL;
    if (tail + 28 > len) break;

    const supPtr = u32(view, tail + 12);
    const geoStart = u32(view, tail + 16);
    const byteCount = u32(view, tail + 20);
    const rawName = decodeCString(bytes, rec, 256);
    const cleanName = (rawName || sourceName.replace(/\.chitubox$/i, ''))
      .replace(/\.(stl|obj|chitubox)$/i, '')
      .trim();

    if (geoStart <= 0 || geoStart >= len || geoStart + byteCount > len || byteCount < 36) {
      continue;
    }

    // Read flat 36-byte Z-up triangles -> convert directly to Three.js Y-up [x, z, -y]
    const triCount = Math.floor(byteCount / 36);
    const posArr = new Float32Array(triCount * 9);
    let outIdx = 0;

    for (let t = 0; t < triCount; t++) {
      const base = geoStart + t * 36;
      if (base + 36 > len) break;
      const x0 = f32(view, base);
      const y0 = f32(view, base + 4);
      const z0 = f32(view, base + 8) + zOff;
      const x1 = f32(view, base + 12);
      const y1 = f32(view, base + 16);
      const z1 = f32(view, base + 20) + zOff;
      const x2 = f32(view, base + 24);
      const y2 = f32(view, base + 28);
      const z2 = f32(view, base + 32) + zOff;

      if (
        Number.isNaN(x0) || Number.isNaN(y0) || Number.isNaN(z0) ||
        Number.isNaN(x1) || Number.isNaN(y1) || Number.isNaN(z1) ||
        Number.isNaN(x2) || Number.isNaN(y2) || Number.isNaN(z2) ||
        Math.abs(x0) >= COORD_LIMIT || Math.abs(y0) >= COORD_LIMIT || Math.abs(z0) >= COORD_LIMIT ||
        Math.abs(x1) >= COORD_LIMIT || Math.abs(y1) >= COORD_LIMIT || Math.abs(z1) >= COORD_LIMIT ||
        Math.abs(x2) >= COORD_LIMIT || Math.abs(y2) >= COORD_LIMIT || Math.abs(z2) >= COORD_LIMIT
      ) {
        continue;
      }

      // Z-up (x, y, z) -> Y-up (x, z, -y) preserves right-handed triangle winding!
      posArr[outIdx++] = x0; posArr[outIdx++] = z0; posArr[outIdx++] = -y0;
      posArr[outIdx++] = x1; posArr[outIdx++] = z1; posArr[outIdx++] = -y1;
      posArr[outIdx++] = x2; posArr[outIdx++] = z2; posArr[outIdx++] = -y2;
    }

    if (outIdx < 9) continue;

    const rawGeo = new THREE.BufferGeometry();
    rawGeo.setAttribute('position', new THREE.BufferAttribute(posArr.subarray(0, outIdx), 3));
    const norm = normalizeGeometry(rawGeo);
    // Keep the model at its exact authored plate position (originalCenter already has zOff applied!)
    const position: Vec3 = [
      norm.originalCenter[0],
      Math.max(norm.size[1] / 2, norm.originalCenter[1]),
      norm.originalCenter[2],
    ];

    // Parse parametric ChiTuBox supports for this model instance
    const supports: SupportItem[] = [];
    const trunks: SupportTrunk[] = [];
    const braces: SupportBrace[] = [];

    if (supPtr !== NO_SUPPORT && supPtr !== 0) {
      const recBase = resolveSupportBlock(view, len, supPtr);
      if (recBase !== null) {
        const geoPtr = u32(view, recBase + 40);
        const recs = decodeSupportRecords(view, recBase, geoPtr, zOff);

        const pillars = recs.filter(
          (r) => r.sub === PILLAR_SUB && Math.hypot(r.x - r.x2, r.y - r.y2) <= BRACE_XY_MIN
        );
        const rawBraces = recs.filter(
          (r) => r.sub === PILLAR_SUB && Math.hypot(r.x - r.x2, r.y - r.y2) > BRACE_XY_MIN
        );
        const tips = recs.filter((r) => r.sub === TIP_SUB);
        const bases = recs.filter((r) => r.sub === BASE_SUB);
        const feet = recs.filter((r) => r.sub === FOOT_SUB);
        const knots = recs.filter((r) => r.sub === KNOT_SUB);
        const twigs = recs.filter((r) => r.sub === TWIG_SUB);

        const modelTempId = nextCbxId('mdl');
        const trunkList: { trunk: SupportTrunk; px: number; py: number; topZ: number }[] = [];

        // Build vertical trunks from pillars
        for (const p of pillars) {
          const topZ = Math.max(p.topZ, p.botZ);
          const botZ = Math.min(p.topZ, p.botZ);
          if (topZ - botZ < 0.2) continue;

          const baseRec = bases.find(
            (b) => Math.hypot(b.x - p.x, b.y - p.y) < 0.25 && Math.abs(b.topZ - botZ) < 0.35
          );
          const footRec = feet.find((f) => Math.hypot(f.x - p.x, f.y - p.y) < 1.2);
          const radius = Math.max(0.25, Math.min(2.0, Math.max(p.paramA, p.paramB) || supportSettings.shaftDiameterMm / 2));
          const baseRadius = Math.max(
            radius * 1.4,
            Math.min(4.0, (baseRec ? Math.max(baseRec.paramA, baseRec.paramB) : 0) || supportSettings.baseDiameterMm / 2)
          );
          const baseH = footRec
            ? Math.max(0.4, Math.min(1.5, Math.abs(footRec.topZ - footRec.botZ) || supportSettings.baseHeightMm))
            : supportSettings.baseHeightMm;

          const knot = knots.find(
            (kn) => Math.hypot(kn.x - p.x, kn.y - p.y) < 0.2 && Math.abs((kn.topZ + kn.botZ) / 2 - topZ) < 0.3
          );
          const finalTopZ = knot ? (knot.topZ + knot.botZ) / 2 : topZ;

          const trunk: SupportTrunk = {
            id: nextCbxId('trk'),
            topPoint: cbxToThree(p.x, p.y, Math.max(baseH + 0.2, finalTopZ)),
            basePoint: cbxToThree(p.x, p.y, 0),
            radius,
            baseRadius,
            baseHeight: baseH,
            supportIds: [],
          };
          trunks.push(trunk);
          trunkList.push({ trunk, px: p.x, py: p.y, topZ: finalTopZ });
        }

        // Attach tips to their closest matching pillar trunk (or create a direct trunk if standalone)
        for (const t of tips) {
          const contactPt = cbxToThree(t.x, t.y, Math.max(0.1, t.topZ));
          const socketPt = cbxToThree(t.x2, t.y2, Math.max(0.2, t.botZ));
          const tipRadius = Math.max(0.09, Math.min(0.8, (t.paramA || 0.18)));
          const branchRadius = Math.max(tipRadius * 1.2, Math.min(1.2, (t.paramB || 0.45)));

          let bestTrunk: SupportTrunk | null = null;
          let bestScore = Infinity;
          for (const entry of trunkList) {
            const dz = Math.abs(entry.topZ - t.botZ);
            if (dz > 1.2) continue;
            const dxy = Math.hypot(t.x2 - entry.px, t.y2 - entry.py);
            if (dxy > 9.0) continue;
            const score = dz * 8 + dxy;
            if (score < bestScore) {
              bestScore = score;
              bestTrunk = entry.trunk;
            }
          }

          const supId = nextCbxId('sup');
          if (bestTrunk) {
            bestTrunk.supportIds.push(supId);
            supports.push({
              id: supId,
              modelId: modelTempId,
              contactPoint: contactPt,
              contactNormal: [0, -1, 0],
              tipEndPoint: socketPt,
              trunkId: bestTrunk.id,
              isIsland: false,
              loadClass: tipRadius > 0.22 ? 'heavy' : tipRadius > 0.14 ? 'medium' : 'light',
              tipRadius,
              branchRadius,
            });
          } else {
            // Standalone / upper junction tip: attach as a clean mini-support strut between contact and socket
            supports.push({
              id: supId,
              modelId: modelTempId,
              contactPoint: contactPt,
              contactNormal: [0, -1, 0],
              tipEndPoint: socketPt,
              trunkId: 'mini',
              isIsland: false,
              isMiniSupport: true,
              miniAnchorPoint: socketPt,
              loadClass: 'light',
              tipRadius,
              branchRadius,
            });
          }
        }

        // Convert ChiTuBox twigs (sub-12) to ResinFlow part-to-part mini-supports
        for (const tw of twigs) {
          const r = Math.max(0.12, Math.min(0.8, Math.max(tw.paramA, tw.paramB) || 0.22));
          const pA = cbxToThree(tw.x, tw.y, Math.max(0.1, tw.topZ));
          const pB = cbxToThree(tw.x2, tw.y2, Math.max(0.1, tw.botZ));
          const mid: Vec3 = [(pA[0] + pB[0]) / 2, (pA[1] + pB[1]) / 2, (pA[2] + pB[2]) / 2];
          supports.push({
            id: nextCbxId('sup'),
            modelId: modelTempId,
            contactPoint: pA,
            contactNormal: [0, -1, 0],
            tipEndPoint: mid,
            trunkId: 'mini',
            isIsland: false,
            isMiniSupport: true,
            miniAnchorPoint: pB,
            loadClass: 'light',
            tipRadius: r * 0.7,
            branchRadius: r,
          });
        }

        // Convert diagonal sub-3 braces into ResinFlow cross-braces
        const fallbackTrunkId = trunks[0]?.id ?? 'cbx_brace';
        for (const br of rawBraces) {
          const r = Math.max(0.18, Math.min(1.0, Math.max(br.paramA, br.paramB) || 0.35));
          braces.push({
            id: nextCbxId('brc'),
            trunkAId: fallbackTrunkId,
            trunkBId: fallbackTrunkId,
            start: cbxToThree(br.x, br.y, Math.max(0.1, br.topZ)),
            end: cbxToThree(br.x2, br.y2, Math.max(0.1, br.botZ)),
            radius: r,
          });
        }
      }
    }

    totalSupports += supports.length;
    totalTrunks += trunks.length;
    totalBraces += braces.length;

    models.push({
      name: cleanName || `Modelo ${k + 1}`,
      geometry: norm.geometry,
      size: norm.size,
      volumeMm3: norm.volumeMm3,
      originalCenter: norm.originalCenter,
      position,
      supports,
      trunks,
      braces,
    });
  }

  if (models.length === 0) {
    throw new Error('Nenhuma malha 3D encontrada dentro do arquivo .chitubox.');
  }

  return {
    filename: sourceName,
    models,
    totalSupports,
    totalTrunks,
    totalBraces,
  };
}
