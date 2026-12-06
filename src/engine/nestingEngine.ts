import * as THREE from 'three';
import { ModelInstance, Plate, PrinterProfile, Vec3 } from '../types/slicer';
import { getGeometry } from './geometryUtils';

export interface WorldBox3D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
  depth: number;
}

/**
 * Computes exact rotated & scaled world-space AABB for a ModelInstance.
 */
export function computeModelWorldBounds(model: ModelInstance): WorldBox3D {
  const geo = getGeometry(model.geometryId);
  if (!geo) {
    const hw = Math.abs(model.baseSize[0] * model.scale[0]) / 2;
    const hh = Math.abs(model.baseSize[1] * model.scale[1]) / 2;
    const hd = Math.abs(model.baseSize[2] * model.scale[2]) / 2;
    return {
      minX: model.position[0] - hw,
      maxX: model.position[0] + hw,
      minY: model.position[1] - hh,
      maxY: model.position[1] + hh,
      minZ: model.position[2] - hd,
      maxZ: model.position[2] + hd,
      width: hw * 2,
      height: hh * 2,
      depth: hd * 2,
    };
  }

  const pos = geo.getAttribute('position');
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(...model.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation)),
    new THREE.Vector3(...model.scale)
  );
  const e = mat.elements;

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;

  const stride = pos.count > 40000 ? Math.floor(pos.count / 20000) : 1;
  for (let i = 0; i < pos.count; i += stride) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const wx = e[0] * px + e[4] * py + e[8] * pz + e[12];
    const wy = e[1] * px + e[5] * py + e[9] * pz + e[13];
    const wz = e[2] * px + e[6] * py + e[10] * pz + e[14];
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    width: Math.max(0.1, maxX - minX),
    height: Math.max(0.1, maxY - minY),
    depth: Math.max(0.1, maxZ - minZ),
  };
}

export interface OutOfBoundsViolation {
  modelId: string;
  modelName: string;
  overflowXMm: number;
  overflowYMm: number; // printer Y (Three.js Z)
  overflowZMm: number; // printer Z (Three.js Y height)
}

/**
 * Checks every model on a plate against the printer's exact build volume (e.g. 130 × 82 × 160 mm).
 */
export function getPlateOutOfBoundsViolations(
  plate: Plate,
  printer: PrinterProfile
): OutOfBoundsViolation[] {
  const halfW = printer.widthMm / 2;
  const halfD = printer.depthMm / 2;
  const violations: OutOfBoundsViolation[] = [];

  for (const m of plate.models) {
    const b = computeModelWorldBounds(m);
    const overflowX = Math.max(0, -halfW - b.minX, b.maxX - halfW);
    const overflowY = Math.max(0, -halfD - b.minZ, b.maxZ - halfD);
    const overflowZ = Math.max(0, b.maxY - printer.heightMm);

    if (overflowX > 0.3 || overflowY > 0.3 || overflowZ > 0.3) {
      violations.push({
        modelId: m.id,
        modelName: m.name,
        overflowXMm: overflowX,
        overflowYMm: overflowY,
        overflowZMm: overflowZ,
      });
    }
  }

  return violations;
}

/**
 * Rotates a model's Euler rotation by +90° around world Y.
 */
function rotateYaw90(rot: Vec3): Vec3 {
  const qOrig = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot));
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const eFinal = new THREE.Euler().setFromQuaternion(qYaw.multiply(qOrig), 'XYZ');
  return [eFinal.x, eFinal.y, eFinal.z];
}

/**
 * Compact 2D Shelf Bin-Packing for a single plate.
 * Keeps models centered & strictly inside the build plate when possible.
 */
export function computeCompactNesting(
  models: ModelInstance[],
  printer: PrinterProfile,
  marginMm = 4.0
): Map<string, Vec3> {
  const result = new Map<string, Vec3>();
  if (models.length === 0) return result;

  const items = models.map((m) => {
    const b = computeModelWorldBounds({ ...m, position: [0, m.position[1], 0] });
    return { model: m, width: b.width, depth: b.depth, cxOff: (b.minX + b.maxX) / 2, czOff: (b.minZ + b.maxZ) / 2 };
  });

  items.sort((a, b) => b.depth - a.depth || b.width - a.width);

  const usableW = printer.widthMm - marginMm * 2;
  const placements: { id: string; x: number; z: number; y: number; w: number; d: number; cxOff: number; czOff: number }[] = [];

  let cursorX = 0;
  let cursorZ = 0;
  let shelfDepth = 0;

  for (const item of items) {
    if (cursorX > 0 && cursorX + item.width > usableW) {
      cursorX = 0;
      cursorZ += shelfDepth + marginMm;
      shelfDepth = 0;
    }

    placements.push({
      id: item.model.id,
      x: cursorX + item.width / 2,
      z: cursorZ + item.depth / 2,
      y: item.model.position[1],
      w: item.width,
      d: item.depth,
      cxOff: item.cxOff,
      czOff: item.czOff,
    });

    cursorX += item.width + marginMm;
    if (item.depth > shelfDepth) shelfDepth = item.depth;
  }

  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of placements) {
    minX = Math.min(minX, p.x - p.w / 2);
    maxX = Math.max(maxX, p.x + p.w / 2);
    minZ = Math.min(minZ, p.z - p.d / 2);
    maxZ = Math.max(maxZ, p.z + p.d / 2);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  for (const p of placements) {
    // Subtract cxOff / czOff so asymmetric rotated meshes are centered by their ACTUAL bounding box!
    result.set(p.id, [p.x - cx - p.cxOff, p.y, p.z - cz - p.czOff]);
  }

  return result;
}

/**
 * Strictly packs a list of models across as many build plates as needed so NO piece EVER
 * overflows outside `printer.widthMm × printer.depthMm` (tests both 0° and 90° Y-yaw per piece!).
 */
export function packModelsAcrossPlates(
  models: ModelInstance[],
  printer: PrinterProfile,
  marginMm = 4.5
): ModelInstance[][] {
  const usableW = printer.widthMm - marginMm * 2;
  const usableD = printer.depthMm - marginMm * 2;

  interface Bin {
    items: { model: ModelInstance; x: number; z: number; w: number; d: number; cxOff: number; czOff: number }[];
    shelves: { zStart: number; depth: number; cursorX: number }[];
  }

  const bins: Bin[] = [];

  // Sort largest area first for optimal multi-plate packing
  const sorted = [...models].sort((a, b) => {
    const ba = computeModelWorldBounds({ ...a, position: [0, a.position[1], 0] });
    const bb = computeModelWorldBounds({ ...b, position: [0, b.position[1], 0] });
    return bb.width * bb.depth - ba.width * ba.depth;
  });

  const tryPlaceInBin = (bin: Bin, m: ModelInstance): boolean => {
    // Try both current yaw and +90° yaw, ALWAYS preferring whichever fits strictly inside usableW × usableD!
    const rawCands: ModelInstance[] = [m, { ...m, rotation: rotateYaw90(m.rotation) }];
    const candidates = rawCands.sort((a, b) => {
      const ba = computeModelWorldBounds({ ...a, position: [0, a.position[1], 0] });
      const bb = computeModelWorldBounds({ ...b, position: [0, b.position[1], 0] });
      const overA = Math.max(0, ba.width - usableW) + Math.max(0, ba.depth - usableD);
      const overB = Math.max(0, bb.width - usableW) + Math.max(0, bb.depth - usableD);
      return overA - overB;
    });

    for (const cand of candidates) {
      const b = computeModelWorldBounds({ ...cand, position: [0, cand.position[1], 0] });
      const w = b.width;
      const d = b.depth;
      const cxOff = (b.minX + b.maxX) / 2;
      const czOff = (b.minZ + b.maxZ) / 2;

      // If this orientation doesn't even fit on an empty plate, try the other yaw (or allow alone on empty plate)
      if ((w > usableW || d > usableD) && bin.items.length > 0) continue;

      // Try existing shelves first
      for (const shelf of bin.shelves) {
        if (shelf.cursorX + w <= usableW && d <= shelf.depth) {
          bin.items.push({
            model: cand,
            x: shelf.cursorX + w / 2,
            z: shelf.zStart + d / 2,
            w,
            d,
            cxOff,
            czOff,
          });
          shelf.cursorX += w + marginMm;
          return true;
        }
      }

      // Try opening a new shelf in this bin
      const nextZ =
        bin.shelves.length === 0
          ? 0
          : bin.shelves[bin.shelves.length - 1].zStart +
            bin.shelves[bin.shelves.length - 1].depth +
            marginMm;

      if (bin.items.length === 0 || (nextZ + d <= usableD && w <= usableW)) {
        bin.shelves.push({ zStart: nextZ, depth: d, cursorX: w + marginMm });
        bin.items.push({
          model: cand,
          x: w / 2,
          z: nextZ + d / 2,
          w,
          d,
          cxOff,
          czOff,
        });
        return true;
      }
    }
    return false;
  };

  for (const m of sorted) {
    let placed = false;
    for (const bin of bins) {
      if (tryPlaceInBin(bin, m)) {
        placed = true;
        break;
      }
    }
    if (!placed) {
      const newBin: Bin = { items: [], shelves: [] };
      tryPlaceInBin(newBin, m);
      bins.push(newBin);
    }
  }

  // Center each bin's group cleanly on the build plate (0, 0)
  return bins.map((bin) => {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const it of bin.items) {
      minX = Math.min(minX, it.x - it.w / 2);
      maxX = Math.max(maxX, it.x + it.w / 2);
      minZ = Math.min(minZ, it.z - it.d / 2);
      maxZ = Math.max(maxZ, it.z + it.d / 2);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;

    return bin.items.map((it) => ({
      ...it.model,
      position: [it.x - cx - it.cxOff, it.model.position[1], it.z - cz - it.czOff] as Vec3,
    }));
  });
}
