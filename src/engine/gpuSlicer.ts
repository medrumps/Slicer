import * as THREE from 'three';
import { Plate, PrinterProfile, PrintSettings } from '../types/slicer';
import {
  buildSupportsMergedGeometry,
  computeRotatedVerticalBounds,
  getGeometry,
} from './geometryUtils';
import { buildGooFile } from './gooExporter';
import {
  buildCTBFileBuffer,
  CTBSlicedLayer,
  encodeCtbRle7,
  shouldSwapCtbPortraitLcd,
} from './ctbExporter';
import { computeLayerExposureSec, erodeMaskByPixels } from './sliceHelpers';
import type { SlicerWorkerMessage, SlicerWorkerRequest } from './slicerWorker';

export interface PreviewSliceLayer {
  index: number;
  zHeightMm: number;
  litPixels: number;
  islandPixels: number;
  suctionPixels: number;
  mask: Uint8Array; // 0 = black, 255 = white, 128 = island (red), 64 = suction cup cavity (purple)
}

export interface IslandCluster3D {
  layerIndex: number;
  worldPoint: [number, number, number];
}

export interface PreviewSliceResult {
  width: number;
  height: number;
  layerCount: number;
  maxHeightMm: number;
  layers: PreviewSliceLayer[];
  islandLayerIndices: number[];
  islandClusters3D: IslandCluster3D[];
  suctionLayerIndices: number[];
  suctionClusters3D: IslandCluster3D[];
  totalIslandPixels: number;
  sliceVolumeMl: number;
  durationMs: number;
}

/**
 * Builds two Three.js stencil-pass scenes (BackSide +1 and FrontSide -1) for exact
 * winding-number GPU slicing. Using Three.js material stencil properties guarantees
 * WebGLState never clobbers the stencil test, accurately slicing hollow walls,
 * drain holes, and overlapping tree supports!
 */
function buildSliceScenes(plate: Plate): {
  backScene: THREE.Scene;
  frontScene: THREE.Scene;
  maxHeightMm: number;
  cleanup: () => void;
} {
  const backScene = new THREE.Scene();
  const frontScene = new THREE.Scene();

  const commonStencil = {
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc,
  };

  const backMat = new THREE.MeshBasicMaterial({
    ...commonStencil,
    side: THREE.BackSide,
    stencilFail: THREE.IncrementWrapStencilOp,
    stencilZFail: THREE.IncrementWrapStencilOp,
    stencilZPass: THREE.IncrementWrapStencilOp,
  });

  const frontMat = new THREE.MeshBasicMaterial({
    ...commonStencil,
    side: THREE.FrontSide,
    stencilFail: THREE.DecrementWrapStencilOp,
    stencilZFail: THREE.DecrementWrapStencilOp,
    stencilZPass: THREE.DecrementWrapStencilOp,
  });

  let maxHeightMm = 0;

  for (const m of plate.models) {
    const geo = getGeometry(m.geometryId);
    if (!geo) continue;

    const backMesh = new THREE.Mesh(geo, backMat);
    backMesh.position.set(...m.position);
    backMesh.rotation.set(...m.rotation);
    backMesh.scale.set(...m.scale);
    backScene.add(backMesh);

    const frontMesh = new THREE.Mesh(geo, frontMat);
    frontMesh.position.set(...m.position);
    frontMesh.rotation.set(...m.rotation);
    frontMesh.scale.set(...m.scale);
    frontScene.add(frontMesh);

    const bounds = computeRotatedVerticalBounds(geo, m.rotation, m.scale);
    const topY = m.position[1] + bounds.maxY;
    if (topY > maxHeightMm) maxHeightMm = topY;
  }

  const suppGeo = buildSupportsMergedGeometry(
    plate.supports,
    plate.trunks,
    plate.braces,
    plate.unifiedRaft,
    plate.raftThicknessMm
  );
  if (suppGeo) {
    backScene.add(new THREE.Mesh(suppGeo, backMat));
    frontScene.add(new THREE.Mesh(suppGeo, frontMat));
  }

  const cleanup = () => {
    suppGeo?.dispose();
    backMat.dispose();
    frontMat.dispose();
  };

  return { backScene, frontScene, maxHeightMm, cleanup };
}

/**
 * Captures a 3D isometric thumbnail of the plate for the Creality LD-002H touchscreen preview.
 */
function capturePlateThumbnail(
  plate: Plate,
  printer: PrinterProfile,
  width: number,
  height: number
): { width: number; height: number; data: Uint8Array } {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#111827');

  const hemi = new THREE.HemisphereLight('#ffffff', '#334155', 1.0);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight('#ffffff', 1.1);
  dir.position.set(100, 180, 120);
  scene.add(dir);

  const modelMat = new THREE.MeshStandardMaterial({ color: '#60a5fa', roughness: 0.4 });
  for (const m of plate.models) {
    const geo = getGeometry(m.geometryId);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, modelMat);
    mesh.position.set(...m.position);
    mesh.rotation.set(...m.rotation);
    mesh.scale.set(...m.scale);
    scene.add(mesh);
  }

  const suppGeo = buildSupportsMergedGeometry(
    plate.supports,
    plate.trunks,
    plate.braces,
    plate.unifiedRaft,
    plate.raftThicknessMm
  );
  if (suppGeo) {
    scene.add(new THREE.Mesh(suppGeo, new THREE.MeshStandardMaterial({ color: '#10b981' })));
  }

  const cam = new THREE.PerspectiveCamera(42, width / height, 1, 1000);
  cam.position.set(printer.widthMm * 0.7, printer.heightMm * 0.45, printer.depthMm * 1.15);
  cam.lookAt(0, 20, 0);
  renderer.render(scene, cam);

  const gl = renderer.getContext();
  const pixels = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  suppGeo?.dispose();
  modelMat.dispose();
  renderer.forceContextLoss();
  renderer.dispose();

  // Flip Y because WebGL origin is bottom-left
  const flipped = new Uint8Array(width * height * 4);
  const rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    const srcOff = (height - 1 - y) * rowBytes;
    flipped.set(pixels.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
  }

  return { width, height, data: flipped };
}

/**
 * Core GPU Stencil-Winding-Number Slicer.
 * Renders each Z-slice using WebGL stencil buffer (front INCR_WRAP / back DECR_WRAP),
 * which accurately fills closed interiors, hollow cavities, drain holes, and overlapping supports.
 */
function createGpuLayerRenderer(
  plate: Plate,
  printer: PrinterProfile,
  width: number,
  height: number,
  portraitSwap = false
) {
  const { backScene, frontScene, maxHeightMm, cleanup } = buildSliceScenes(plate);

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    stencil: true,
    depth: false,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 1);
  renderer.autoClear = false;
  const gl = renderer.getContext();

  // Orthographic camera positioned at Y = +300 looking straight DOWN (-Y).
  // Setting camera.near = 300 - sliceY clips everything ABOVE sliceY, leaving only geometry below sliceY!
  const camY = 300;
  const camHalfX = (portraitSwap ? printer.depthMm : printer.widthMm) / 2;
  const camHalfY = (portraitSwap ? printer.widthMm : printer.depthMm) / 2;
  const camera = new THREE.OrthographicCamera(-camHalfX, camHalfX, camHalfY, -camHalfY, 1, camY + 50);
  camera.position.set(0, camY, 0);
  camera.up.set(portraitSwap ? 1 : 0, 0, portraitSwap ? 0 : -1);
  camera.lookAt(0, 0, 0);

  // Fullscreen white quad scene using Three.js native stencilFunc = NotEqual 0
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    depthTest: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: 0,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp,
  });
  const quadMesh = new THREE.Mesh(quadGeo, quadMat);
  quadScene.add(quadMesh);

  const rgbaBuf = new Uint8Array(width * height * 4);
  const pixelW = (camHalfX * 2) / width;
  const pixelD = (camHalfY * 2) / height;

  const renderSingleSample = (sliceY: number, jitterX: number, jitterZ: number): void => {
    camera.left = -camHalfX + jitterX;
    camera.right = camHalfX + jitterX;
    camera.top = camHalfY + jitterZ;
    camera.bottom = -camHalfY + jitterZ;
    camera.near = Math.max(0.1, camY - sliceY);
    camera.far = camY + 50;
    camera.updateProjectionMatrix();

    renderer.clear(true, false, true);

    // Pass 1: Back faces increment stencil (+1), Front faces decrement stencil (-1)
    renderer.render(backScene, camera);
    renderer.render(frontScene, camera);

    // Pass 2: Paint crisp white wherever stencil !== 0 (exact solid cross-section!)
    renderer.render(quadScene, quadCam);

    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgbaBuf);
  };

  /**
   * Renders a slice mask with optional GPU Sub-pixel Supersampling Anti-Aliasing (1x, 2x, 4x).
   */
  const renderSliceMask = (sliceY: number, aaLevel: 1 | 2 | 4 = 1): Uint8Array => {
    const offsets: [number, number][] =
      aaLevel === 4
        ? [
            [-0.25 * pixelW, -0.35 * pixelD],
            [0.35 * pixelW, -0.25 * pixelD],
            [-0.35 * pixelW, 0.25 * pixelD],
            [0.25 * pixelW, 0.35 * pixelD],
          ]
        : aaLevel === 2
        ? [
            [-0.25 * pixelW, -0.25 * pixelD],
            [0.25 * pixelW, 0.25 * pixelD],
          ]
        : [[0, 0]];

    const totalPixels = width * height;
    if (offsets.length === 1) {
      renderSingleSample(sliceY, 0, 0);
      const mask = new Uint8Array(totalPixels);
      for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
        mask[i] = rgbaBuf[p] > 127 ? 255 : 0;
      }
      return mask;
    }

    const accum = new Uint16Array(totalPixels);
    for (const [jx, jz] of offsets) {
      renderSingleSample(sliceY, jx, jz);
      for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
        if (rgbaBuf[p] > 127) accum[i]++;
      }
    }

    const mask = new Uint8Array(totalPixels);
    const inv = 255 / offsets.length;
    for (let i = 0; i < totalPixels; i++) {
      mask[i] = Math.round(accum[i] * inv);
    }
    return mask;
  };

  const dispose = () => {
    cleanup();
    quadGeo.dispose();
    quadMat.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };

  return { maxHeightMm, renderSliceMask, dispose };
}

/**
 * Detects enclosed dark pockets (Suction Cups) on a layer mask using fast border BFS flood-fill.
 * Any dark pixel unreachable from the image border is trapped inside a closed resin ring!
 */
function markSuctionCupsOnMask(
  mask: Uint8Array,
  width: number,
  height: number
): { suctionPixels: number; cx: number; cy: number } {
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueue = (idx: number) => {
    if (visited[idx] || mask[idx] > 0) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueue(y * width);
    enqueue(y * width + (width - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(idx - 1);
    if (x < width - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - width);
    if (y < height - 1) enqueue(idx + width);
  }

  let suctionPixels = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < total; i++) {
    if (mask[i] === 0 && !visited[i]) {
      mask[i] = 64; // Purple suction cup pocket marker
      suctionPixels++;
      const x = i % width;
      const y = (i - x) / width;
      sumX += x;
      sumY += y;
    }
  }
  return {
    suctionPixels,
    cx: suctionPixels > 0 ? sumX / suctionPixels : width / 2,
    cy: suctionPixels > 0 ? sumY / suctionPixels : height / 2,
  };
}

/**
 * Slices a plate at fast preview resolution with post-slicing Island & Suction Cup detection!
 */
export async function slicePlateForPreview(
  plate: Plate,
  printer: PrinterProfile,
  settings: PrintSettings,
  onProgress?: (pct: number, currentLayer: number, totalLayers: number) => void
): Promise<PreviewSliceResult> {
  const t0 = performance.now();
  const scale = 5;
  const width = Math.max(160, Math.round(printer.resX / scale));
  const height = Math.max(100, Math.round(printer.resY / scale));

  const gpu = createGpuLayerRenderer(plate, printer, width, height);
  const layerCount = Math.max(1, Math.ceil(gpu.maxHeightMm / Math.max(0.01, settings.layerHeightMm)));

  const layers: PreviewSliceLayer[] = [];
  const islandLayerIndices: number[] = [];
  const islandClusters3D: IslandCluster3D[] = [];
  const suctionLayerIndices: number[] = [];
  const suctionClusters3D: IslandCluster3D[] = [];
  let totalIslandPixels = 0;
  let totalLitPixels = 0;

  let prevMask: Uint8Array | null = null;
  const pixelAreaMm2 = (printer.widthMm / width) * (printer.depthMm / height);
  const previewPixelMm = ((printer.widthMm / width) + (printer.depthMm / height)) * 0.5;
  const previewElephantPx = Math.round(
    Math.max(0, settings.elephantFootCompMm ?? 0) / Math.max(0.01, previewPixelMm)
  );

  try {
    for (let i = 0; i < layerCount; i++) {
      const zHeightMm = (i + 0.5) * settings.layerHeightMm;
      let mask = gpu.renderSliceMask(zHeightMm, 1);
      if (previewElephantPx > 0 && i < settings.bottomLayers) {
        mask = erodeMaskByPixels(mask, width, height, previewElephantPx);
      }

      let litPixels = 0;
      let islandPixels = 0;
      let islandSumX = 0;
      let islandSumY = 0;

      for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
          const idx = rowOff + x;
          if (mask[idx] === 255) {
            litPixels++;
            if (prevMask && i > 0) {
              let supported = false;
              const yMin = y > 0 ? y - 1 : 0;
              const yMax = y < height - 1 ? y + 1 : height - 1;
              const xMin = x > 0 ? x - 1 : 0;
              const xMax = x < width - 1 ? x + 1 : width - 1;
              for (let ny = yMin; ny <= yMax && !supported; ny++) {
                const nRow = ny * width;
                for (let nx = xMin; nx <= xMax; nx++) {
                  if (prevMask[nRow + nx] >= 128) {
                    supported = true;
                    break;
                  }
                }
              }
              if (!supported) {
                mask[idx] = 128;
                islandPixels++;
                islandSumX += x;
                islandSumY += y;
              }
            }
          }
        }
      }

      if (islandPixels >= 4) {
        islandLayerIndices.push(i);
        totalIslandPixels += islandPixels;

        // Connected-components BFS on island pixels (mask === 128) so each separate island gets its own exact 3D centroid!
        const visitedIsl = new Uint8Array(width * height);
        const qIsl = new Int32Array(Math.min(width * height, Math.max(64, islandPixels * 2)));
        let foundClusters = 0;

        for (let y = 0; y < height; y++) {
          const rowOff = y * width;
          for (let x = 0; x < width; x++) {
            const startIdx = rowOff + x;
            if (mask[startIdx] !== 128 || visitedIsl[startIdx]) continue;
            visitedIsl[startIdx] = 1;
            let head = 0;
            let tail = 0;
            qIsl[tail++] = startIdx;
            let sumX = 0;
            let sumY = 0;
            let count = 0;

            while (head < tail) {
              const cur = qIsl[head++];
              const cx0 = cur % width;
              const cy0 = (cur - cx0) / width;
              sumX += cx0;
              sumY += cy0;
              count++;

              const neighbors = [
                cx0 > 0 ? cur - 1 : -1,
                cx0 < width - 1 ? cur + 1 : -1,
                cy0 > 0 ? cur - width : -1,
                cy0 < height - 1 ? cur + width : -1,
              ];
              for (const nIdx of neighbors) {
                if (nIdx >= 0 && mask[nIdx] === 128 && !visitedIsl[nIdx]) {
                  visitedIsl[nIdx] = 1;
                  if (tail < qIsl.length) qIsl[tail++] = nIdx;
                }
              }
            }

            if (count >= 3) {
              const cx = sumX / count;
              const cy = sumY / count;
              const worldX = (cx / width - 0.5) * printer.widthMm;
              const worldZ = (0.5 - cy / height) * printer.depthMm;
              islandClusters3D.push({
                layerIndex: i,
                worldPoint: [worldX, zHeightMm, worldZ],
              });
              foundClusters++;
            }
          }
        }

        if (foundClusters === 0) {
          const cx = islandSumX / islandPixels;
          const cy = islandSumY / islandPixels;
          const worldX = (cx / width - 0.5) * printer.widthMm;
          const worldZ = (0.5 - cy / height) * printer.depthMm;
          islandClusters3D.push({
            layerIndex: i,
            worldPoint: [worldX, zHeightMm, worldZ],
          });
        }
      }

      let suctionPixels = 0;
      if (litPixels > 80 && i > settings.bottomLayers) {
        const sc = markSuctionCupsOnMask(mask, width, height);
        suctionPixels = sc.suctionPixels;
        if (suctionPixels >= 28) {
          suctionLayerIndices.push(i);
          const worldX = (sc.cx / width - 0.5) * printer.widthMm;
          const worldZ = (0.5 - sc.cy / height) * printer.depthMm;
          // Deduplicate pockets within 12mm XZ so we record the LOWEST layer of each closed pocket
          const alreadyTracked = suctionClusters3D.some(
            (c) =>
              Math.hypot(c.worldPoint[0] - worldX, c.worldPoint[2] - worldZ) < 12 &&
              Math.abs(c.worldPoint[1] - zHeightMm) < 18
          );
          if (!alreadyTracked) {
            suctionClusters3D.push({
              layerIndex: i,
              worldPoint: [worldX, zHeightMm, worldZ],
            });
          }
        }
      }

      totalLitPixels += litPixels;
      layers.push({ index: i, zHeightMm, litPixels, islandPixels, suctionPixels, mask });
      prevMask = mask;

      if (i % 20 === 0 || i === layerCount - 1) {
        onProgress?.(Math.round(((i + 1) / layerCount) * 100), i + 1, layerCount);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    gpu.dispose();
  }

  const sliceVolumeMl = (totalLitPixels * pixelAreaMm2 * settings.layerHeightMm) / 1000;

  return {
    width,
    height,
    layerCount,
    maxHeightMm: gpu.maxHeightMm,
    layers,
    islandLayerIndices,
    islandClusters3D,
    suctionLayerIndices,
    suctionClusters3D,
    totalIslandPixels,
    sliceVolumeMl,
    durationMs: Math.round(performance.now() - t0),
  };
}

/**
 * Collects all world-transformed triangle positions (models + supports) into one contiguous
 * Float32Array for zero-copy transfer to the OffscreenCanvas Web Worker.
 */
function collectMergedWorldPositions(plate: Plate): {
  mergedPositions: Float32Array;
  maxHeightMm: number;
} {
  const chunks: Float32Array[] = [];
  let totalFloats = 0;
  let maxHeightMm = 0;

  const tmpMat = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpScale = new THREE.Vector3();

  for (const m of plate.models) {
    const geo = getGeometry(m.geometryId);
    if (!geo) continue;

    const bounds = computeRotatedVerticalBounds(geo, m.rotation, m.scale);
    const topY = m.position[1] + bounds.maxY;
    if (topY > maxHeightMm) maxHeightMm = topY;

    tmpPos.set(...m.position);
    tmpEuler.set(...m.rotation);
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.set(...m.scale);
    tmpMat.compose(tmpPos, tmpQuat, tmpScale);
    const e = tmpMat.elements;

    const pos = geo.getAttribute('position');
    const idx = geo.getIndex();
    const vertCount = idx ? idx.count : pos.count;
    const arr = new Float32Array(vertCount * 3);

    for (let i = 0; i < vertCount; i++) {
      const vi = idx ? idx.getX(i) : i;
      const x = pos.getX(vi);
      const y = pos.getY(vi);
      const z = pos.getZ(vi);
      const o = i * 3;
      arr[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      arr[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      arr[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    chunks.push(arr);
    totalFloats += arr.length;
  }

  const suppGeo = buildSupportsMergedGeometry(
    plate.supports,
    plate.trunks,
    plate.braces,
    plate.unifiedRaft,
    plate.raftThicknessMm
  );
  if (suppGeo) {
    const pos = suppGeo.getAttribute('position');
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const o = i * 3;
      arr[o] = pos.getX(i);
      arr[o + 1] = pos.getY(i);
      arr[o + 2] = pos.getZ(i);
    }
    chunks.push(arr);
    totalFloats += arr.length;
    suppGeo.dispose();
  }

  const mergedPositions = new Float32Array(totalFloats);
  let offset = 0;
  for (const c of chunks) {
    mergedPositions.set(c, offset);
    offset += c.length;
  }

  return { mergedPositions, maxHeightMm };
}

/**
 * Slices a plate at FULL native LCD resolution (e.g. 1620 × 2560 for Creality LD-002H)
 * using an OffscreenCanvas Web Worker (keeps UI 100% responsive!), with automatic main-thread
 * WebGL fallback if OffscreenCanvas is unavailable.
 */
export async function slicePlateToCTB(
  plate: Plate,
  printer: PrinterProfile,
  settings: PrintSettings,
  estimatedTimeSec: number,
  estimatedCost: number,
  onProgress?: (pct: number, currentLayer: number, totalLayers: number) => void
): Promise<{ buffer: ArrayBuffer; layerCount: number; sliceVolumeMl: number; sizeBytes: number }> {
  const previewLargeRgba = capturePlateThumbnail(plate, printer, 400, 300);
  const previewSmallRgba = capturePlateThumbnail(plate, printer, 200, 125);

  // 1. Try non-blocking OffscreenCanvas Web Worker first!
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      const { mergedPositions, maxHeightMm } = collectMergedWorldPositions(plate);
      const workerResult = await new Promise<{
        buffer: ArrayBuffer;
        layerCount: number;
        sliceVolumeMl: number;
        sizeBytes: number;
      }>((resolve, reject) => {
        const worker = new Worker(new URL('./slicerWorker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (ev: MessageEvent<SlicerWorkerMessage>) => {
          const msg = ev.data;
          if (msg.type === 'progress') {
            onProgress?.(msg.pct, msg.currentLayer, msg.totalLayers);
          } else if (msg.type === 'done') {
            worker.terminate();
            resolve({
              buffer: msg.buffer,
              layerCount: msg.layerCount,
              sliceVolumeMl: msg.sliceVolumeMl,
              sizeBytes: msg.sizeBytes,
            });
          } else if (msg.type === 'error') {
            worker.terminate();
            reject(new Error(msg.message));
          }
        };
        worker.onerror = (err) => {
          worker.terminate();
          reject(new Error(err.message || 'Worker WebGL error'));
        };

        const req: SlicerWorkerRequest = {
          plateName: plate.name,
          printer,
          settings,
          estimatedTimeSec,
          estimatedCost,
          maxHeightMm,
          mergedPositions,
          previewLargeRgba,
          previewSmallRgba,
        };
        worker.postMessage(req, [mergedPositions.buffer]);
      });
      return workerResult;
    } catch {
      // Fall through cleanly to main-thread GPU slicer
    }
  }

  // 2. Main-thread WebGL fallback
  const isPortraitLcd = shouldSwapCtbPortraitLcd(printer);
  const width = isPortraitLcd ? Math.min(printer.resX, printer.resY) : printer.resX;
  const height = isPortraitLcd ? Math.max(printer.resX, printer.resY) : printer.resY;
  const aa = settings.antiAliasingLevel ?? 1;

  const gpu = createGpuLayerRenderer(plate, printer, width, height, isPortraitLcd);
  const layerCount = Math.max(1, Math.ceil(gpu.maxHeightMm / Math.max(0.01, settings.layerHeightMm)));
  const pxMm = ((printer.widthMm / width) + (printer.depthMm / height)) * 0.5;
  const elephantRadiusPx = Math.round(
    Math.max(0, settings.elephantFootCompMm ?? 0) / Math.max(0.005, pxMm)
  );

  const ctbLayers: CTBSlicedLayer[] = [];
  let totalLitPixels = 0;

  try {
    for (let i = 0; i < layerCount; i++) {
      const zHeightMm = (i + 0.5) * settings.layerHeightMm;
      let mask = gpu.renderSliceMask(zHeightMm, aa);
      if (elephantRadiusPx > 0 && i < settings.bottomLayers) {
        mask = erodeMaskByPixels(mask, width, height, elephantRadiusPx);
      }
      const { rle, litPixels } = encodeCtbRle7(mask);
      totalLitPixels += litPixels;

      ctbLayers.push({
        zHeightMm,
        exposureTimeSec: computeLayerExposureSec(i, settings),
        lightOffTimeSec: settings.lightOffDelaySec,
        rleData: rle,
        litPixels,
      });

      if (i % 6 === 0 || i === layerCount - 1) {
        onProgress?.(Math.round(((i + 1) / layerCount) * 100), i + 1, layerCount);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    gpu.dispose();
  }

  const pixelAreaMm2 = (printer.widthMm / width) * (printer.depthMm / height);
  const sliceVolumeMl = (totalLitPixels * pixelAreaMm2 * settings.layerHeightMm) / 1000;

  const buffer = buildCTBFileBuffer({
    plateName: plate.name,
    printer,
    settings,
    layers: ctbLayers,
    totalVolumeMl: sliceVolumeMl,
    estimatedTimeSec,
    estimatedCost,
    previewLargeRgba,
    previewSmallRgba,
  });

  return {
    buffer,
    layerCount,
    sliceVolumeMl,
    sizeBytes: buffer.byteLength,
  };
}

export async function slicePlateToGOO(
  plate: Plate,
  printer: PrinterProfile,
  settings: PrintSettings,
  estimatedTimeSec: number,
  estimatedCost: number,
  onProgress?: (percent: number, layerIndex: number, totalLayers: number) => void
): Promise<{ blob: Blob; layerCount: number; sliceVolumeMl: number; sizeBytes: number }> {
  const width = printer.resX;
  const height = printer.resY;
  const aa = settings.antiAliasingLevel ?? 1;

  const gpu = createGpuLayerRenderer(plate, printer, width, height, false);
  const layerCount = Math.max(1, Math.ceil(gpu.maxHeightMm / Math.max(0.01, settings.layerHeightMm)));
  const pxMm = ((printer.widthMm / width) + (printer.depthMm / height)) * 0.5;
  const elephantRadiusPx = Math.round(
    Math.max(0, settings.elephantFootCompMm ?? 0) / Math.max(0.005, pxMm)
  );

  const layers: Uint8Array[] = [];
  let totalLitPixels = 0;

  try {
    for (let i = 0; i < layerCount; i++) {
      const zHeightMm = (i + 0.5) * settings.layerHeightMm;
      let mask = gpu.renderSliceMask(zHeightMm, aa);
      if (elephantRadiusPx > 0 && i < settings.bottomLayers) {
        mask = erodeMaskByPixels(mask, width, height, elephantRadiusPx);
      }
      for (let p = 0; p < mask.length; p++) {
        if (mask[p] > 0) totalLitPixels++;
      }
      layers.push(new Uint8Array(mask));
      if (i % 6 === 0 || i === layerCount - 1) {
        onProgress?.(Math.round(((i + 1) / layerCount) * 100), i + 1, layerCount);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    gpu.dispose();
  }

  const pixelAreaMm2 = (printer.widthMm / width) * (printer.depthMm / height);
  const sliceVolumeMl = (totalLitPixels * pixelAreaMm2 * settings.layerHeightMm) / 1000;

  const blob = buildGooFile({
    printer,
    settings,
    layers,
    resX: width,
    resY: height,
    estimatedTimeSec,
    volumeMl: sliceVolumeMl,
    resinCost: estimatedCost,
  });

  return {
    blob,
    layerCount,
    sliceVolumeMl,
    sizeBytes: blob.size,
  };
}
