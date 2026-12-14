import { PrintSettings } from '../types/slicer';

/**
 * Computes exact per-layer UV exposure time (seconds) including smooth linear
 * Transition Layers between `bottomExposureSec` and `normalExposureSec`.
 */
export function computeLayerExposureSec(layerIndex: number, settings: PrintSettings): number {
  const bottomCount = Math.max(0, Math.round(settings.bottomLayers));
  if (layerIndex < bottomCount) {
    return settings.bottomExposureSec;
  }
  const transCount = Math.max(0, Math.round(settings.transitionLayers ?? 0));
  if (transCount > 0 && layerIndex < bottomCount + transCount) {
    const step = layerIndex - bottomCount + 1;
    const t = step / (transCount + 1);
    const val = settings.bottomExposureSec + (settings.normalExposureSec - settings.bottomExposureSec) * t;
    return Math.round(val * 100) / 100;
  }
  return settings.normalExposureSec;
}

/**
 * Fast separable 2D morphological erosion (shrinks lit regions inward by `radiusPx` pixels)
 * used for Elephant Foot Compensation on bottom layers.
 * Preserves grayscale AA values via min-filter in O(width * height) time!
 */
export function erodeMaskByPixels(
  mask: Uint8Array,
  width: number,
  height: number,
  radiusPx: number
): Uint8Array {
  const r = Math.max(0, Math.round(radiusPx));
  if (r <= 0) return mask;

  const temp = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);

  // Pass 1: Horizontal sliding-window min (O(N) using monotonic deque)
  const deque = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let head = 0;
    let tail = 0;
    for (let x = 0; x < width + r; x++) {
      if (x < width) {
        const val = mask[rowOff + x];
        while (tail > head && mask[rowOff + deque[tail - 1]] >= val) {
          tail--;
        }
        deque[tail++] = x;
      }
      const outX = x - r;
      if (outX >= 0) {
        while (head < tail && deque[head] < outX - r) {
          head++;
        }
        // Treat out-of-bounds pixels as 0 (dark) so edges touching border also erode cleanly
        const hitsEdge = outX - r < 0 || outX + r >= width;
        temp[rowOff + outX] = hitsEdge ? 0 : mask[rowOff + deque[head]];
      }
    }
  }

  // Pass 2: Vertical sliding-window min (O(N))
  const vDeque = new Int32Array(height);
  for (let x = 0; x < width; x++) {
    let head = 0;
    let tail = 0;
    for (let y = 0; y < height + r; y++) {
      if (y < height) {
        const val = temp[y * width + x];
        while (tail > head && temp[vDeque[tail - 1] * width + x] >= val) {
          tail--;
        }
        vDeque[tail++] = y;
      }
      const outY = y - r;
      if (outY >= 0) {
        while (head < tail && vDeque[head] < outY - r) {
          head++;
        }
        const hitsEdge = outY - r < 0 || outY + r >= height;
        out[outY * width + x] = hitsEdge ? 0 : temp[vDeque[head] * width + x];
      }
    }
  }

  return out;
}
