import * as THREE from 'three';
import { PrinterProfile, PrintSettings } from '../types/slicer';
import {
  buildCTBFileBuffer,
  CTBSlicedLayer,
  encodeCtbRle7,
  shouldSwapCtbPortraitLcd,
} from './ctbExporter';
import { computeLayerExposureSec, erodeMaskByPixels } from './sliceHelpers';

export interface SlicerWorkerRequest {
  plateName: string;
  printer: PrinterProfile;
  settings: PrintSettings;
  estimatedTimeSec: number;
  estimatedCost: number;
  maxHeightMm: number;
  /** Flat world-space triangle positions (x,y,z * 3 per tri) for all models + supports */
  mergedPositions: Float32Array;
  previewLargeRgba: { width: number; height: number; data: Uint8Array };
  previewSmallRgba: { width: number; height: number; data: Uint8Array };
}

export type SlicerWorkerMessage =
  | { type: 'progress'; pct: number; currentLayer: number; totalLayers: number }
  | {
      type: 'done';
      buffer: ArrayBuffer;
      layerCount: number;
      sliceVolumeMl: number;
      sizeBytes: number;
    }
  | { type: 'error'; message: string };

self.onmessage = (ev: MessageEvent<SlicerWorkerRequest>) => {
  const req = ev.data;
  try {
    if (typeof OffscreenCanvas === 'undefined') {
      throw new Error('OffscreenCanvas indisponível neste navegador');
    }

    const { printer, settings } = req;
    const isPortraitLcd = shouldSwapCtbPortraitLcd(printer);
    const width = isPortraitLcd ? Math.min(printer.resX, printer.resY) : printer.resX;
    const height = isPortraitLcd ? Math.max(printer.resX, printer.resY) : printer.resY;
    const aa = settings.antiAliasingLevel ?? 1;

    const canvas = new OffscreenCanvas(width, height);
    const renderer = new THREE.WebGLRenderer({
      canvas: canvas as unknown as HTMLCanvasElement,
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

    // Build shared world-space geometry
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(req.mergedPositions, 3));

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

    const backScene = new THREE.Scene();
    const frontScene = new THREE.Scene();
    backScene.add(new THREE.Mesh(geo, backMat));
    frontScene.add(new THREE.Mesh(geo, frontMat));

    const camY = 300;
    const camHalfX = (isPortraitLcd ? printer.depthMm : printer.widthMm) / 2;
    const camHalfY = (isPortraitLcd ? printer.widthMm : printer.depthMm) / 2;
    const camera = new THREE.OrthographicCamera(
      -camHalfX,
      camHalfX,
      camHalfY,
      -camHalfY,
      1,
      camY + 50
    );
    camera.position.set(0, camY, 0);
    camera.up.set(isPortraitLcd ? 1 : 0, 0, isPortraitLcd ? 0 : -1);
    camera.lookAt(0, 0, 0);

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
    quadScene.add(new THREE.Mesh(quadGeo, quadMat));

    const totalPixels = width * height;
    const rgbaBuf = new Uint8Array(totalPixels * 4);
    const pixelW = (camHalfX * 2) / width;
    const pixelD = (camHalfY * 2) / height;

    const offsets: [number, number][] =
      aa === 4
        ? [
            [-0.25 * pixelW, -0.35 * pixelD],
            [0.35 * pixelW, -0.25 * pixelD],
            [-0.35 * pixelW, 0.25 * pixelD],
            [0.25 * pixelW, 0.35 * pixelD],
          ]
        : aa === 2
        ? [
            [-0.25 * pixelW, -0.25 * pixelD],
            [0.25 * pixelW, 0.25 * pixelD],
          ]
        : [[0, 0]];

    const renderSingleSample = (sliceY: number, jx: number, jz: number) => {
      camera.left = -camHalfX + jx;
      camera.right = camHalfX + jx;
      camera.top = camHalfY + jz;
      camera.bottom = -camHalfY + jz;
      camera.near = Math.max(0.1, camY - sliceY);
      camera.far = camY + 50;
      camera.updateProjectionMatrix();

      renderer.clear(true, false, true);
      renderer.render(backScene, camera);
      renderer.render(frontScene, camera);
      renderer.render(quadScene, quadCam);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgbaBuf);
    };

    const layerCount = Math.max(
      1,
      Math.ceil(req.maxHeightMm / Math.max(0.01, settings.layerHeightMm))
    );
    const elephantRadiusPx = Math.round(
      Math.max(0, settings.elephantFootCompMm ?? 0) / Math.max(0.005, (pixelW + pixelD) * 0.5)
    );

    const ctbLayers: CTBSlicedLayer[] = [];
    let totalLitPixels = 0;

    try {
      for (let i = 0; i < layerCount; i++) {
        const zHeightMm = (i + 0.5) * settings.layerHeightMm;
        let mask: Uint8Array;

        if (offsets.length === 1) {
          renderSingleSample(zHeightMm, 0, 0);
          mask = new Uint8Array(totalPixels);
          for (let px = 0, p = 0; px < totalPixels; px++, p += 4) {
            mask[px] = rgbaBuf[p] > 127 ? 255 : 0;
          }
        } else {
          const accum = new Uint16Array(totalPixels);
          for (const [jx, jz] of offsets) {
            renderSingleSample(zHeightMm, jx, jz);
            for (let px = 0, p = 0; px < totalPixels; px++, p += 4) {
              if (rgbaBuf[p] > 127) accum[px]++;
            }
          }
          mask = new Uint8Array(totalPixels);
          const inv = 255 / offsets.length;
          for (let px = 0; px < totalPixels; px++) {
            mask[px] = Math.round(accum[px] * inv);
          }
        }

        // Apply Elephant Foot Compensation on bottom layers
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

        if (i % 8 === 0 || i === layerCount - 1) {
          const msg: SlicerWorkerMessage = {
            type: 'progress',
            pct: Math.round(((i + 1) / layerCount) * 100),
            currentLayer: i + 1,
            totalLayers: layerCount,
          };
          self.postMessage(msg);
        }
      }
    } finally {
      geo.dispose();
      backMat.dispose();
      frontMat.dispose();
      quadGeo.dispose();
      quadMat.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    }

    const pixelAreaMm2 = (printer.widthMm / width) * (printer.depthMm / height);
    const sliceVolumeMl = (totalLitPixels * pixelAreaMm2 * settings.layerHeightMm) / 1000;

    const buffer = buildCTBFileBuffer({
      plateName: req.plateName,
      printer,
      settings,
      layers: ctbLayers,
      totalVolumeMl: sliceVolumeMl,
      estimatedTimeSec: req.estimatedTimeSec,
      estimatedCost: req.estimatedCost,
      previewLargeRgba: req.previewLargeRgba,
      previewSmallRgba: req.previewSmallRgba,
    });

    const doneMsg: SlicerWorkerMessage = {
      type: 'done',
      buffer,
      layerCount,
      sliceVolumeMl,
      sizeBytes: buffer.byteLength,
    };
    (self as unknown as Worker).postMessage(doneMsg, [buffer]);
  } catch (err) {
    const errMsg: SlicerWorkerMessage = {
      type: 'error',
      message: err instanceof Error ? err.message : 'Erro no Web Worker de fatiamento',
    };
    self.postMessage(errMsg);
  }
};
