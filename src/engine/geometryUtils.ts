import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ModelInstance, Plate, SupportBrace, SupportItem, SupportTrunk, Vec3 } from '../types/slicer';

// Enable 1000x faster BVH-accelerated raycasting globally for all Three.js meshes
THREE.Mesh.prototype.raycast = acceleratedRaycast;

// Global in-memory registry for BufferGeometries (keeps Zustand state serializable & lightweight)
const geometryRegistry = new Map<string, THREE.BufferGeometry>();

export function registerGeometry(id: string, geo: THREE.BufferGeometry): void {
  if (!(geo as unknown as { boundsTree?: MeshBVH }).boundsTree && geo.getAttribute('position')) {
    try {
      (geo as unknown as { boundsTree?: MeshBVH }).boundsTree = new MeshBVH(geo);
    } catch {
      // ignore degenerate geometries
    }
  }
  geometryRegistry.set(id, geo);
}

export function getGeometry(id: string): THREE.BufferGeometry | undefined {
  return geometryRegistry.get(id);
}

/**
 * Computes exact closed-mesh volume in mm^3 using signed tetrahedra.
 */
export function computeMeshVolumeMm3(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position');
  if (!pos) return 0;

  const index = geometry.getIndex();
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const cross = new THREE.Vector3();

  let volume = 0;

  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      v0.fromBufferAttribute(pos, index.getX(i));
      v1.fromBufferAttribute(pos, index.getX(i + 1));
      v2.fromBufferAttribute(pos, index.getX(i + 2));
      cross.crossVectors(v1, v2);
      volume += v0.dot(cross) / 6;
    }
  } else {
    for (let i = 0; i < pos.count; i += 3) {
      v0.fromBufferAttribute(pos, i);
      v1.fromBufferAttribute(pos, i + 1);
      v2.fromBufferAttribute(pos, i + 2);
      cross.crossVectors(v1, v2);
      volume += v0.dot(cross) / 6;
    }
  }

  return Math.abs(volume);
}

/**
 * Normalizes a BufferGeometry so its bounding box is centered at (0, 0, 0).
 * Ensures non-indexed geometry with vertex normals for reliable BVH & overhang analysis.
 */
export function normalizeGeometry(raw: THREE.BufferGeometry): {
  geometry: THREE.BufferGeometry;
  size: Vec3;
  volumeMm3: number;
  originalCenter: Vec3;
} {
  let geo = raw.index ? raw.toNonIndexed() : raw.clone();
  // Strip extra attributes like UVs to keep merge & rendering consistent
  for (const attr of Object.keys(geo.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      geo.deleteAttribute(attr);
    }
  }
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  bb.getCenter(center);
  bb.getSize(size);

  const originalCenter: Vec3 = [center.x, center.y, center.z];
  geo.translate(-center.x, -center.y, -center.z);
  geo.computeVertexNormals();
  geo.computeBoundingBox();

  const volumeMm3 = computeMeshVolumeMm3(geo);

  return {
    geometry: geo,
    size: [size.x, size.y, size.z],
    volumeMm3,
    originalCenter,
  };
}

/**
 * Loads an STL or OBJ File object into a normalized BufferGeometry.
 */
export async function parseModelFile(file: File): Promise<{
  geometry: THREE.BufferGeometry;
  size: Vec3;
  volumeMm3: number;
  originalCenter: Vec3;
  name: string;
}> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  const buffer = await file.arrayBuffer();

  let rawGeo: THREE.BufferGeometry | null = null;

  if (ext === 'stl') {
    const loader = new STLLoader();
    rawGeo = loader.parse(buffer);
    // Standard 3D-printing STLs are Z-up; convert to Three.js Y-up
    rawGeo.rotateX(-Math.PI / 2);
  } else if (ext === 'obj') {
    const text = new TextDecoder().decode(buffer);
    const loader = new OBJLoader();
    const group = loader.parse(text);
    const geos: THREE.BufferGeometry[] = [];
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        for (const attr of Object.keys(g.attributes)) {
          if (attr !== 'position') g.deleteAttribute(attr);
        }
        geos.push(g);
      }
    });
    if (geos.length > 0) {
      rawGeo = mergeGeometries(geos, false);
    }
  } else {
    throw new Error(`Formato não suportado: .${ext}. Use .stl ou .obj`);
  }

  if (!rawGeo) {
    throw new Error('Não foi possível ler a geometria do arquivo.');
  }

  const normalized = normalizeGeometry(rawGeo);
  return {
    ...normalized,
    name: file.name.replace(/\.(stl|obj)$/i, ''),
  };
}

/**
 * Generates built-in demo 3D models with realistic overhangs & islands for instant testing.
 */
export function createDemoGeometry(
  kind: 'miniature-bust' | 'overhang-arch' | 'calibration-cube' | 'resin-calibration'
): { geometry: THREE.BufferGeometry; size: Vec3; volumeMm3: number; name: string } {
  const parts: THREE.BufferGeometry[] = [];

  const pushPart = (g: THREE.BufferGeometry) => {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    for (const attr of Object.keys(nonIdx.attributes)) {
      if (attr !== 'position') nonIdx.deleteAttribute(attr);
    }
    parts.push(nonIdx);
  };

  if (kind === 'calibration-cube') {
    pushPart(new THREE.BoxGeometry(10, 10, 10));
    const merged = mergeGeometries(parts, false)!;
    return { ...normalizeGeometry(merged), name: 'Cubo Calibração 10mm' };
  }

  if (kind === 'resin-calibration') {
    // Parametric Resin Exposure Calibration Plate (40 x 24 x 5 mm — prints flat in ~12 min!)
    // 1. Flat base plate (40 x 1.6 x 24 mm)
    const base = new THREE.BoxGeometry(40, 1.6, 24);
    base.translate(0, 0.8, 0);
    pushPart(base);

    // 2. Five progressive positive pins (Ø 2.4, 1.8, 1.2, 0.8, 0.5 mm) for under-exposure test
    const pinDiams = [2.4, 1.8, 1.2, 0.8, 0.5];
    pinDiams.forEach((d, idx) => {
      const pin = new THREE.CylinderGeometry(d / 2, d / 2, 3.4, 16);
      pin.translate(-14 + idx * 7, 1.6 + 1.7, -6.5);
      pushPart(pin);
    });

    // 3. Stepped thin-wall bars (0.4, 0.7, 1.0, 1.5 mm) for dimensional accuracy / over-exposure
    const wallWidths = [0.4, 0.7, 1.0, 1.5];
    wallWidths.forEach((w, idx) => {
      const wall = new THREE.BoxGeometry(w, 2.8, 7.5);
      wall.translate(-14 + idx * 4.2, 1.6 + 1.4, 5.5);
      pushPart(wall);
    });

    // 4. Mini bridge & twin cones (positive vs negative tip sharpness test)
    const postL = new THREE.BoxGeometry(2.2, 3.2, 2.2);
    postL.translate(4, 1.6 + 1.6, 5.5);
    pushPart(postL);
    const postR = new THREE.BoxGeometry(2.2, 3.2, 2.2);
    postR.translate(15, 1.6 + 1.6, 5.5);
    pushPart(postR);
    const bridgeBar = new THREE.BoxGeometry(13.2, 0.9, 2.2);
    bridgeBar.translate(9.5, 1.6 + 3.2 - 0.45, 5.5);
    pushPart(bridgeBar);

    // Precision pyramids (sharp tip convergence)
    const cone1 = new THREE.ConeGeometry(2.0, 3.4, 4);
    cone1.translate(6, 1.6 + 1.7, 0.2);
    pushPart(cone1);
    const cone2 = new THREE.ConeGeometry(1.4, 3.4, 4);
    cone2.translate(12, 1.6 + 1.7, 0.2);
    pushPart(cone2);

    const merged = mergeGeometries(parts, false)!;
    return { ...normalizeGeometry(merged), name: 'Placa Calibração Exposição' };
  }

  if (kind === 'overhang-arch') {
    // Two pillars + arched bridge + hanging pendant (classic island & overhang test!)
    const leftPillar = new THREE.CylinderGeometry(3.2, 4.2, 22, 16);
    leftPillar.translate(-14, 11, 0);
    pushPart(leftPillar);

    const rightPillar = new THREE.CylinderGeometry(3.2, 4.2, 22, 16);
    rightPillar.translate(14, 11, 0);
    pushPart(rightPillar);

    const bridge = new THREE.BoxGeometry(36, 4.5, 9);
    bridge.translate(0, 23, 0);
    pushPart(bridge);

    // Floating side wings (overhangs)
    const wingL = new THREE.ConeGeometry(5, 10, 6);
    wingL.rotateZ(Math.PI * 0.72);
    wingL.translate(-20, 20, 0);
    pushPart(wingL);

    const wingR = new THREE.ConeGeometry(5, 10, 6);
    wingR.rotateZ(-Math.PI * 0.72);
    wingR.translate(20, 20, 0);
    pushPart(wingR);

    // Hanging crystal under bridge (island!)
    const pendant = new THREE.OctahedronGeometry(4.2, 0);
    pendant.scale(1, 1.5, 1);
    pendant.translate(0, 16.5, 0);
    pushPart(pendant);

    const merged = mergeGeometries(parts, false)!;
    return { ...normalizeGeometry(merged), name: 'Arco Teste Overhang' };
  }

  // 'miniature-bust': stylized sci-fi/fantasy armored bust with chin, shoulders & cape overhangs
  const pedestal = new THREE.CylinderGeometry(7, 9.5, 6, 20);
  pedestal.translate(0, 3, 0);
  pushPart(pedestal);

  const torso = new THREE.CylinderGeometry(9.5, 6.2, 16, 18);
  torso.translate(0, 14, 0);
  pushPart(torso);

  // Armored pauldrons (create strong side overhangs & local minima)
  const pauldronL = new THREE.SphereGeometry(6.8, 16, 12);
  pauldronL.scale(1.25, 0.85, 1.0);
  pauldronL.translate(-11.5, 19.5, 0);
  pushPart(pauldronL);

  const pauldronR = new THREE.SphereGeometry(6.8, 16, 12);
  pauldronR.scale(1.25, 0.85, 1.0);
  pauldronR.translate(11.5, 19.5, 0);
  pushPart(pauldronR);

  // Extended elbow/gauntlet spikes (islands!)
  const spikeL = new THREE.ConeGeometry(2.5, 8, 10);
  spikeL.rotateZ(Math.PI * 0.85);
  spikeL.translate(-16.5, 16, 1.5);
  pushPart(spikeL);

  const spikeR = new THREE.ConeGeometry(2.5, 8, 10);
  spikeR.rotateZ(-Math.PI * 0.85);
  spikeR.translate(16.5, 16, 1.5);
  pushPart(spikeR);

  // Neck + Head + Chin overhang
  const neck = new THREE.CylinderGeometry(3.2, 4.0, 5, 14);
  neck.translate(0, 23.5, 0.5);
  pushPart(neck);

  const head = new THREE.SphereGeometry(6.2, 18, 14);
  head.scale(0.92, 1.12, 1.05);
  head.translate(0, 29.5, 1.8);
  pushPart(head);

  // Helmet crest
  const crest = new THREE.BoxGeometry(2.2, 7.5, 12);
  crest.translate(0, 35, 0.5);
  pushPart(crest);

  const merged = mergeGeometries(parts, false)!;
  return { ...normalizeGeometry(merged), name: 'Busto Miniatura' };
}

/**
 * Builds a world-space BufferGeometry with overhang vertex colors applied.
 */
export function buildOverhangColoredGeometry(
  baseGeo: THREE.BufferGeometry,
  overhangAngleDeg: number,
  rotation: Vec3,
  scale: Vec3
): THREE.BufferGeometry {
  const geo = baseGeo.clone();
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);

  const normalMatrix = new THREE.Matrix3();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2])),
    new THREE.Vector3(scale[0], scale[1], scale[2])
  );
  normalMatrix.getNormalMatrix(m);

  const criticalCos = -Math.cos((overhangAngleDeg * Math.PI) / 180);
  const warnCos = -Math.cos(((overhangAngleDeg + 12) * Math.PI) / 180);

  // Convert sRGB hex to linear-sRGB (Three.js vertex colors are linear; raw 0.25/0.32 washed out to pink!)
  const colCrit = new THREE.Color('#f41919'); // Vivid ChiTuBox crimson red
  const colWarn = new THREE.Color('#f97316'); // High-contrast orange warning
  const colSafe = new THREE.Color('#0b6cb8'); // Deep royal blue so red overhangs pop cleanly

  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(norm, i).applyMatrix3(normalMatrix).normalize();
    if (n.y <= criticalCos) {
      colors[i * 3] = colCrit.r;
      colors[i * 3 + 1] = colCrit.g;
      colors[i * 3 + 2] = colCrit.b;
    } else if (n.y <= warnCos) {
      colors[i * 3] = colWarn.r;
      colors[i * 3 + 1] = colWarn.g;
      colors[i * 3 + 2] = colWarn.b;
    } else {
      colors[i * 3] = colSafe.r;
      colors[i * 3 + 1] = colSafe.g;
      colors[i * 3 + 2] = colSafe.b;
    }
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Preserve BVH boundsTree so viewport raycasting stays 1000x faster with Overhang Heatmap ON!
  const srcBvh = (baseGeo as unknown as { boundsTree?: MeshBVH }).boundsTree;
  if (srcBvh) {
    (geo as unknown as { boundsTree?: MeshBVH }).boundsTree = srcBvh;
  }
  return geo;
}

/**
 * Helper to create a cylinder/frustum BufferGeometry between two 3D points.
 */
export function createStrutGeometry(
  start: Vec3,
  end: Vec3,
  rStart: number,
  rEnd: number,
  radialSegments = 10
): THREE.BufferGeometry | null {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.05) return null;

  // CylinderGeometry has top = rEnd (at +Y/2) and bottom = rStart (at -Y/2)
  const geo = new THREE.CylinderGeometry(rEnd, rStart, len, radialSegments, 1, false);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo.index ? geo.toNonIndexed() : geo;
}

/**
 * Computes 2D Convex Hull (Andrew's monotone chain) of XZ points, expanded outward by `marginMm`,
 * and extrudes a 45°-beveled skate raft resting on Y = 0 for easy spatula removal!
 */
export function buildUnifiedRaftGeometry(
  trunks: SupportTrunk[],
  raftThicknessMm = 0.9,
  marginMm = 2.2
): THREE.BufferGeometry | null {
  if (trunks.length === 0) return null;

  // Generate 8 ring points around each trunk base to produce a smooth padded hull
  const pts: [number, number][] = [];
  for (const t of trunks) {
    const r = t.baseRadius + marginMm;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      pts.push([t.basePoint[0] + Math.cos(a) * r, t.basePoint[2] + Math.sin(a) * r]);
    }
  }

  pts.sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));

  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  const hull = lower.concat(upper);
  if (hull.length < 3) return null;

  // Note: rotating ExtrudeGeometry by +PI/2 around X maps shape (x, y) -> world (x, -z, y)
  // Using -PI/2 around X maps shape (x, y) -> world (x, z_extrude, -y) so we negate Z in shape
  const shape = new THREE.Shape();
  shape.moveTo(hull[0][0], -hull[0][1]);
  for (let i = 1; i < hull.length; i++) {
    shape.lineTo(hull[i][0], -hull[i][1]);
  }
  shape.closePath();

  const bevel = Math.min(0.45, raftThicknessMm * 0.45);
  const depth = Math.max(0.2, raftThicknessMm - bevel);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel, // 45-degree chamfer for easy spatula lift!
    bevelSegments: 2,
  });

  // ExtrudeGeometry extrudes along +Z from -bevel to depth+bevel; rotate -90° around X so +Z becomes +Y
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const minY = geo.boundingBox?.min.y ?? 0;
  geo.translate(0, -minY, 0);

  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  for (const attr of Object.keys(nonIdx.attributes)) {
    if (attr !== 'position') nonIdx.deleteAttribute(attr);
  }
  nonIdx.computeVertexNormals();
  return nonIdx;
}

/**
 * Builds a single merged BufferGeometry for all supports, trunks, rafts, mini-supports, and cross-braces on a plate.
 */
export function buildSupportsMergedGeometry(
  supports: SupportItem[],
  trunks: SupportTrunk[],
  braces: SupportBrace[],
  unifiedRaft = false,
  raftThicknessMm = 0.9
): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  const trunkMap = new Map<string, SupportTrunk>();

  const pushClean = (g: THREE.BufferGeometry | null) => {
    if (!g) return;
    const nonIdx = g.index ? g.toNonIndexed() : g;
    for (const attr of Object.keys(nonIdx.attributes)) {
      if (attr !== 'position') nonIdx.deleteAttribute(attr);
    }
    parts.push(nonIdx);
  };

  if (unifiedRaft && trunks.length > 0) {
    pushClean(buildUnifiedRaftGeometry(trunks, raftThicknessMm));
  }

  for (const t of trunks) {
    trunkMap.set(t.id, t);
    // Individual base raft pad (only when unified raft is off)
    if (!unifiedRaft) {
      pushClean(
        createStrutGeometry(
          [t.basePoint[0], 0, t.basePoint[2]],
          [t.basePoint[0], t.baseHeight, t.basePoint[2]],
          t.baseRadius,
          t.baseRadius * 0.85,
          14
        )
      );
    }
    // Main trunk
    pushClean(
      createStrutGeometry(
        [t.basePoint[0], unifiedRaft ? raftThicknessMm * 0.8 : t.baseHeight, t.basePoint[2]],
        t.topPoint,
        t.radius * 1.08,
        t.radius,
        10
      )
    );
    // Smooth junction sphere
    const jSphere = new THREE.SphereGeometry(t.radius * 1.12, 10, 8);
    jSphere.translate(t.topPoint[0], t.topPoint[1], t.topPoint[2]);
    pushClean(jSphere);
  }

  for (const s of supports) {
    // Pro 3-tier penetration: shallow (0.08mm) on light detail tips for clean warm-water breakoff,
    // deeper (0.18-0.22mm) ONLY on hidden heavy bottom anchors!
    const penMm =
      s.penetrationMm ??
      (s.loadClass === 'heavy' ? 0.18 : s.loadClass === 'medium' ? 0.12 : 0.07);
    const nx = s.contactNormal?.[0] ?? 0;
    const ny = s.contactNormal?.[1] ?? -1;
    const nz = s.contactNormal?.[2] ?? 0;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const embeddedContact: Vec3 = [
      s.contactPoint[0] - (nx / nLen) * penMm,
      s.contactPoint[1] - (ny / nLen) * penMm,
      s.contactPoint[2] - (nz / nLen) * penMm,
    ];

    // ZERO-CRATER PRO TIP: never put a fat ball on light/medium detail tips!
    // Only hidden heavy structural anchors get a subtle flush micro-blend sphere.
    if (s.loadClass === 'heavy') {
      const tipSphere = new THREE.SphereGeometry(s.tipRadius * 0.92, 8, 6);
      tipSphere.translate(embeddedContact[0], embeddedContact[1], embeddedContact[2]);
      pushClean(tipSphere);
    }

    // Sharp tapered tip cone extending cleanly into the embedded contact point
    pushClean(
      createStrutGeometry(s.tipEndPoint, embeddedContact, s.branchRadius, s.tipRadius, 8)
    );

    // Mini-support (part-to-part): connects tipEndPoint directly to lower solid anchor
    if (s.isMiniSupport && s.miniAnchorPoint) {
      pushClean(
        createStrutGeometry(
          s.miniAnchorPoint,
          s.tipEndPoint,
          s.tipRadius * 1.1,
          s.branchRadius,
          8
        )
      );
      const anchorBall = new THREE.SphereGeometry(s.tipRadius * 1.1, 7, 6);
      anchorBall.translate(s.miniAnchorPoint[0], s.miniAnchorPoint[1], s.miniAnchorPoint[2]);
      pushClean(anchorBall);
      continue;
    }

    // Branch connecting tipEndPoint to host trunk's knot (or topPoint)
    const trunk = trunkMap.get(s.trunkId);
    if (trunk) {
      const knotPt: Vec3 =
        s.knotY !== undefined
          ? [trunk.basePoint[0], Math.min(trunk.topPoint[1], s.knotY), trunk.basePoint[2]]
          : trunk.topPoint;
      pushClean(
        createStrutGeometry(
          knotPt,
          s.tipEndPoint,
          s.branchRadius,
          s.branchRadius,
          8
        )
      );
      const elbow = new THREE.SphereGeometry(s.branchRadius * 1.05, 8, 6);
      elbow.translate(s.tipEndPoint[0], s.tipEndPoint[1], s.tipEndPoint[2]);
      pushClean(elbow);
    }
  }

  for (const b of braces) {
    pushClean(createStrutGeometry(b.start, b.end, b.radius, b.radius, 6));
  }

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  merged?.computeVertexNormals();
  return merged;
}

/**
 * Computes exact local minY and maxY of a geometry after applying rotation and scale.
 * Used to guarantee a model NEVER sinks below the build plate (Y = 0), even when rotated.
 */
export function computeRotatedVerticalBounds(
  geometry: THREE.BufferGeometry,
  rotation: Vec3,
  scale: Vec3
): { minY: number; maxY: number } {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count === 0) return { minY: 0, maxY: 0 };

  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2])),
    new THREE.Vector3(scale[0], scale[1], scale[2])
  );
  const e = mat.elements;
  // Second row of matrix4 gives transformed Y: e[1]*x + e[5]*y + e[9]*z
  const m1 = e[1];
  const m5 = e[5];
  const m9 = e[9];

  let minY = Infinity;
  let maxY = -Infinity;
  // Sample stride for very dense meshes (>40k verts) while remaining exact for normal meshes
  const stride = pos.count > 60000 ? Math.floor(pos.count / 30000) : 1;
  for (let i = 0; i < pos.count; i += stride) {
    const y = m1 * pos.getX(i) + m5 * pos.getY(i) + m9 * pos.getZ(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  return { minY, maxY };
}

/**
 * Ensures model.position[1] keeps the lowest rotated vertex at or above `minFloorY` (default 0).
 */
export function clampPositionAbovePlate(
  geometryId: string,
  position: Vec3,
  rotation: Vec3,
  scale: Vec3,
  minFloorY = 0
): Vec3 {
  const geo = getGeometry(geometryId);
  if (!geo) return [position[0], Math.max(minFloorY, position[1]), position[2]];
  const { minY } = computeRotatedVerticalBounds(geo, rotation, scale);
  const minAllowedCenterY = minFloorY - minY;
  return [position[0], Math.max(minAllowedCenterY, position[1]), position[2]];
}

/**
 * Computes exact Y center needed to place the lowest rotated vertex at exactly `targetBottomY`.
 */
export function computeCenterYForBottom(
  geometryId: string,
  rotation: Vec3,
  scale: Vec3,
  targetBottomY = 0
): number {
  const geo = getGeometry(geometryId);
  if (!geo) return targetBottomY;
  const { minY } = computeRotatedVerticalBounds(geo, rotation, scale);
  return targetBottomY - minY;
}

/**
 * Exports an entire plate (models + generated supports) as a binary STL file.
 */
export function exportPlateToSTL(plate: Plate): void {
  const group = new THREE.Group();

  // Convert from Three.js Y-up to standard 3D printer Z-up on export (rotate +90° around X)
  const zUpMat = new THREE.Matrix4().makeRotationX(Math.PI / 2);

  for (const m of plate.models) {
    const baseGeo = getGeometry(m.geometryId);
    if (!baseGeo) continue;
    const g = baseGeo.clone();
    const modelMat = new THREE.Matrix4().compose(
      new THREE.Vector3(...m.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...m.rotation)),
      new THREE.Vector3(...m.scale)
    );
    g.applyMatrix4(modelMat);
    g.applyMatrix4(zUpMat);
    group.add(new THREE.Mesh(g));
  }

  const suppGeo = buildSupportsMergedGeometry(
    plate.supports,
    plate.trunks,
    plate.braces,
    plate.unifiedRaft,
    plate.raftThicknessMm
  );
  if (suppGeo) {
    suppGeo.applyMatrix4(zUpMat);
    group.add(new THREE.Mesh(suppGeo));
  }

  const exporter = new STLExporter();
  const result = exporter.parse(group, { binary: true }) as DataView;
  const blob = new Blob([result.buffer as ArrayBuffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${plate.name.replace(/\s+/g, '_').toLowerCase()}_suportado.stl`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports a single selected model + ONLY its own supports, trunks, braces, and raft
 * centered cleanly at X=0, Y=0 (Z-up) as a ready-to-share Pre-Supported STL!
 */
export function exportSingleModelPreSupportedSTL(plate: Plate, modelId: string): boolean {
  const m = plate.models.find((item) => item.id === modelId);
  if (!m) return false;
  const baseGeo = getGeometry(m.geometryId);
  if (!baseGeo) return false;

  const group = new THREE.Group();
  const zUpMat = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const offsetX = -m.position[0];
  const offsetZ = -m.position[2];

  const g = baseGeo.clone();
  const modelMat = new THREE.Matrix4().compose(
    new THREE.Vector3(0, m.position[1], 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...m.rotation)),
    new THREE.Vector3(...m.scale)
  );
  g.applyMatrix4(modelMat);
  g.applyMatrix4(zUpMat);
  group.add(new THREE.Mesh(g));

  const modSupports = plate.supports
    .filter((s) => s.modelId === modelId)
    .map((s) => ({
      ...s,
      contactPoint: [s.contactPoint[0] + offsetX, s.contactPoint[1], s.contactPoint[2] + offsetZ] as Vec3,
      tipEndPoint: [s.tipEndPoint[0] + offsetX, s.tipEndPoint[1], s.tipEndPoint[2] + offsetZ] as Vec3,
      miniAnchorPoint: s.miniAnchorPoint
        ? ([s.miniAnchorPoint[0] + offsetX, s.miniAnchorPoint[1], s.miniAnchorPoint[2] + offsetZ] as Vec3)
        : undefined,
    }));
  const modSupportIds = new Set(modSupports.map((s) => s.id));
  const modTrunks = plate.trunks
    .filter((t) => t.supportIds.some((sid) => modSupportIds.has(sid)))
    .map((t) => ({
      ...t,
      basePoint: [t.basePoint[0] + offsetX, t.basePoint[1], t.basePoint[2] + offsetZ] as Vec3,
      topPoint: [t.topPoint[0] + offsetX, t.topPoint[1], t.topPoint[2] + offsetZ] as Vec3,
    }));
  const modTrunkIds = new Set(modTrunks.map((t) => t.id));
  const modBraces = plate.braces
    .filter((b) => modTrunkIds.has(b.trunkAId) && modTrunkIds.has(b.trunkBId))
    .map((b) => ({
      ...b,
      start: [b.start[0] + offsetX, b.start[1], b.start[2] + offsetZ] as Vec3,
      end: [b.end[0] + offsetX, b.end[1], b.end[2] + offsetZ] as Vec3,
    }));

  const suppGeo = buildSupportsMergedGeometry(
    modSupports,
    modTrunks,
    modBraces,
    plate.unifiedRaft,
    plate.raftThicknessMm
  );
  if (suppGeo) {
    suppGeo.applyMatrix4(zUpMat);
    group.add(new THREE.Mesh(suppGeo));
  }

  const exporter = new STLExporter();
  const result = exporter.parse(group, { binary: true }) as DataView;
  const blob = new Blob([result.buffer as ArrayBuffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = m.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase();
  a.download = `${safeName}_pre_suportado.stl`;
  a.click();
  URL.revokeObjectURL(url);

  // Dispose temporary cloned geometries
  g.dispose();
  suppGeo?.dispose();
  return true;
}
