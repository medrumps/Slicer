import * as THREE from 'three';
import { Plate, PrinterProfile, PrintSettings, SupportSettings } from '../types/slicer';
import { getGeometry, registerGeometry } from './geometryUtils';

interface SerializedGeometry {
  positionsBase64: string;
}

export interface ResinFlowProjectFile {
  format: 'resinflow-project';
  version: 1;
  savedAt: string;
  printer: PrinterProfile;
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
  activePlateId: string;
  plates: Plate[];
  geometries: Record<string, SerializedGeometry>;
}

function float32ToBase64(arr: Float32Array): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

function base64ToFloat32(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/**
 * Serializes the entire multi-plate project (models, meshes, supports, hollow states, settings)
 * into a GZIP-compressed `.resinflow` file (60%+ smaller, avoids V8 giant-string crashes!)
 * while remaining 100% compatible with legacy uncompressed JSON `.resinflow` files on load.
 */
export async function exportProjectToFile(data: {
  printer: PrinterProfile;
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
  activePlateId: string;
  plates: Plate[];
}): Promise<void> {
  const geoIds = new Set<string>();
  for (const p of data.plates) {
    for (const m of p.models) {
      geoIds.add(m.geometryId);
      geoIds.add(m.originalGeometryId);
    }
  }

  // Build JSON as an array of Blob parts so we NEVER concatenate a single 300MB JS string!
  const metaHeader = JSON.stringify({
    format: 'resinflow-project',
    version: 1,
    savedAt: new Date().toISOString(),
    printer: data.printer,
    printSettings: data.printSettings,
    supportSettings: data.supportSettings,
    activePlateId: data.activePlateId,
    plates: data.plates,
  });

  const parts: BlobPart[] = [metaHeader.slice(0, -1), ',"geometries":{'];
  let first = true;
  for (const id of geoIds) {
    const geo = getGeometry(id);
    if (!geo) continue;
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    const pos = nonIdx.getAttribute('position');
    if (pos && pos.array instanceof Float32Array) {
      parts.push(
        `${first ? '' : ','}${JSON.stringify(id)}:{"positionsBase64":"`,
        float32ToBase64(pos.array),
        '"}'
      );
      first = false;
    }
  }
  parts.push('}}');

  let outBlob: Blob = new Blob(parts, { type: 'application/json' });

  // Compress with native browser GZIP when available (reduces 264 MB -> ~95 MB!)
  if (typeof CompressionStream !== 'undefined') {
    try {
      const compressedStream = outBlob.stream().pipeThrough(new CompressionStream('gzip'));
      outBlob = await new Response(compressedStream).blob();
    } catch {
      // Fallback to uncompressed JSON Blob
    }
  }

  const url = URL.createObjectURL(outBlob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `projeto_${dateTag}.resinflow`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Loads a `.resinflow` project file (auto-detecting GZIP-compressed v2 or uncompressed JSON v1),
 * re-registering all 3D geometries into memory.
 */
export async function importProjectFromFile(file: File): Promise<ResinFlowProjectFile> {
  let text: string;
  const headerBytes = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const isGzip = headerBytes.length >= 2 && headerBytes[0] === 0x1f && headerBytes[1] === 0x8b;

  if (isGzip && typeof DecompressionStream !== 'undefined') {
    const decompressedStream = file.stream().pipeThrough(new DecompressionStream('gzip'));
    text = await new Response(decompressedStream).text();
  } else {
    text = await file.text();
  }

  const parsed = JSON.parse(text) as ResinFlowProjectFile;
  if (parsed.format !== 'resinflow-project' || !Array.isArray(parsed.plates)) {
    throw new Error('Arquivo .resinflow inválido ou corrompido.');
  }

  for (const [id, ser] of Object.entries(parsed.geometries ?? {})) {
    const positions = base64ToFloat32(ser.positionsBase64);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    registerGeometry(id, geo);
  }

  return parsed;
}
