import { ModelInstance, Plate } from '../types/slicer';

export interface AssemblyStats {
  modelCount: number;
  /** Assembled total width along X (mm) */
  widthMm: number;
  /** Assembled total depth along Z in Three.js / Y in slicer (mm) */
  depthMm: number;
  /** Assembled total height along Y in Three.js / Z in slicer (mm) */
  heightMm: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  /** True when multiple models carry distinct original world coordinates from ZBrush/Blender */
  hasOriginalCoords: boolean;
}

/**
 * Reconstructs the real-world assembled bounding box of all models across all plates
 * using each STL's preserved `originalCenter` and current scale — even after parts have
 * been rotated, elevated, or distributed across multiple build plates.
 */
export function computeAssemblyStats(plates: Plate[], rotateX90 = false): AssemblyStats {
  const models: ModelInstance[] = plates.flatMap((p) => p.models);
  if (models.length === 0) {
    return {
      modelCount: 0,
      widthMm: 0,
      depthMm: 0,
      heightMm: 0,
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      centerX: 0,
      centerZ: 0,
      hasOriginalCoords: false,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  let maxCenterSpread = 0;
  const firstOc = models[0].originalCenter ?? [0, 0, 0];

  for (const m of models) {
    const oc = m.originalCenter ?? [0, 0, 0];
    const distFromFirst = Math.hypot(
      oc[0] - firstOc[0],
      oc[1] - firstOc[1],
      oc[2] - firstOc[2]
    );
    if (distFromFirst > maxCenterSpread) maxCenterSpread = distFromFirst;

    const sx = Math.abs(m.scale[0]);
    const sy = Math.abs(m.scale[1]);
    const sz = Math.abs(m.scale[2]);

    // When rotateX90 is true (ZBrush Y-up STLs), undo the -90° X import rotation: (x, y, z) -> (x, -z, y)
    const cx = oc[0] * sx;
    const cy = rotateX90 ? -oc[2] * sz : oc[1] * sy;
    const cz = rotateX90 ? oc[1] * sy : oc[2] * sz;

    const hx = (m.baseSize[0] * sx) / 2;
    const hy = (rotateX90 ? m.baseSize[2] * sz : m.baseSize[1] * sy) / 2;
    const hz = (rotateX90 ? m.baseSize[1] * sy : m.baseSize[2] * sz) / 2;

    minX = Math.min(minX, cx - hx);
    maxX = Math.max(maxX, cx + hx);
    minY = Math.min(minY, cy - hy);
    maxY = Math.max(maxY, cy + hy);
    minZ = Math.min(minZ, cz - hz);
    maxZ = Math.max(maxZ, cz + hz);
  }

  return {
    modelCount: models.length,
    widthMm: Math.max(0, maxX - minX),
    heightMm: Math.max(0, maxY - minY),
    depthMm: Math.max(0, maxZ - minZ),
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    hasOriginalCoords: models.length >= 2 && maxCenterSpread > 1.5,
  };
}
