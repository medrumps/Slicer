import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { normalizeGeometry } from './geometryUtils';
import { Vec3 } from '../types/slicer';

export interface ParsedSceneMesh {
  name: string;
  geometry: THREE.BufferGeometry;
  size: Vec3;
  volumeMm3: number;
  originalCenter: Vec3;
}

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedData: Uint8Array;
}

/**
 * Lightweight zero-dependency ZIP reader supporting stored (method 0) and deflate (method 8)
 * via native Web `DecompressionStream('deflate-raw')`.
 */
function parseZipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: ZipEntry[] = [];

  // Locate End of Central Directory (EOCD: 0x06054b50)
  let eocdOffset = -1;
  const minOff = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return entries;

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let cdOff = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  for (let i = 0; i < cdCount && cdOff + 46 <= bytes.length; i++) {
    if (view.getUint32(cdOff, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOff + 10, true);
    const compSize = view.getUint32(cdOff + 20, true);
    const nameLen = view.getUint16(cdOff + 28, true);
    const extraLen = view.getUint16(cdOff + 30, true);
    const commentLen = view.getUint16(cdOff + 32, true);
    const localHeaderOff = view.getUint32(cdOff + 42, true);
    const name = decoder.decode(bytes.subarray(cdOff + 46, cdOff + 46 + nameLen));

    if (localHeaderOff + 30 <= bytes.length && view.getUint32(localHeaderOff, true) === 0x04034b50) {
      const lNameLen = view.getUint16(localHeaderOff + 26, true);
      const lExtraLen = view.getUint16(localHeaderOff + 28, true);
      const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize <= bytes.length) {
        entries.push({
          name,
          compressionMethod: method,
          compressedData: bytes.subarray(dataStart, dataStart + compSize),
        });
      }
    }

    cdOff += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

async function inflateEntry(entry: ZipEntry): Promise<Uint8Array> {
  if (entry.compressionMethod === 0) return entry.compressedData;
  if (entry.compressionMethod === 8 && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const copy = new Uint8Array(entry.compressedData.byteLength);
    copy.set(entry.compressedData);
    const stream = new Blob([copy.buffer as ArrayBuffer]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error(`Unsupported ZIP compression method ${entry.compressionMethod}`);
}

function tryParseSTLBuffer(data: Uint8Array, fallbackName: string): ParsedSceneMesh | null {
  try {
    if (data.byteLength < 84) return null;
    const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    const loader = new STLLoader();
    const rawGeo = loader.parse(ab);
    const pos = rawGeo.getAttribute('position');
    if (!pos || pos.count < 9) return null;
    rawGeo.rotateX(-Math.PI / 2); // Standard Z-up STL -> Three.js Y-up
    const norm = normalizeGeometry(rawGeo);
    return {
      name: fallbackName,
      geometry: norm.geometry,
      size: norm.size,
      volumeMm3: norm.volumeMm3,
      originalCenter: norm.originalCenter,
    };
  } catch {
    return null;
  }
}

function tryParseOBJBuffer(data: Uint8Array, fallbackName: string): ParsedSceneMesh | null {
  try {
    const text = new TextDecoder('utf-8').decode(data);
    if (!text.includes('v ') || !text.includes('f ')) return null;
    const loader = new OBJLoader();
    const grp = loader.parse(text);
    const geos: THREE.BufferGeometry[] = [];
    grp.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const g = (child as THREE.Mesh).geometry;
        const nonIdx = g.index ? g.toNonIndexed() : g.clone();
        for (const attr of Object.keys(nonIdx.attributes)) {
          if (attr !== 'position') nonIdx.deleteAttribute(attr);
        }
        geos.push(nonIdx);
      }
    });
    if (geos.length === 0) return null;
    const merged = mergeGeometries(geos, false);
    if (!merged) return null;
    const norm = normalizeGeometry(merged);
    return {
      name: fallbackName,
      geometry: norm.geometry,
      size: norm.size,
      volumeMm3: norm.volumeMm3,
      originalCenter: norm.originalCenter,
    };
  } catch {
    return null;
  }
}

/**
 * Parses Lychee Slicer (.lys / .lyt) and ChiTuBox Pro (.ctp) scene containers,
 * extracting all embedded 3D meshes into ResinFlow-ready geometries.
 */
export async function parseLycheeOrCtpFile(file: File): Promise<ParsedSceneMesh[]> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const baseName = file.name.replace(/\.(lys|lyt|ctp)$/i, '');
  const results: ParsedSceneMesh[] = [];

  // Check for ZIP magic (PK\x03\x04) — used by modern .lys, .lyt, and .ctp containers
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = parseZipEntries(bytes);
    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      if (lower.endsWith('/') || lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.json') || lower.endsWith('.txt')) {
        continue;
      }
      try {
        const data = await inflateEntry(entry);
        const entryTitle = entry.name
          .split('/')
          .pop()
          ?.replace(/\.(stl|obj|bin|mesh)$/i, '') || baseName;

        if (lower.endsWith('.stl')) {
          const parsed = tryParseSTLBuffer(data, entryTitle);
          if (parsed) results.push(parsed);
        } else if (lower.endsWith('.obj')) {
          const parsed = tryParseOBJBuffer(data, entryTitle);
          if (parsed) results.push(parsed);
        } else if (data.byteLength > 256) {
          // Best-effort probe for unnamed STL/OBJ mesh blobs inside .lys / .ctp containers
          const stlAttempt = tryParseSTLBuffer(data, entryTitle);
          if (stlAttempt) {
            results.push(stlAttempt);
          } else {
            const objAttempt = tryParseOBJBuffer(data, entryTitle);
            if (objAttempt) results.push(objAttempt);
          }
        }
      } catch {
        // skip unreadable internal metadata entries
      }
    }
  }

  if (results.length === 0) {
    throw new Error(
      `Nenhuma malha aberta encontrada em "${file.name}" (alguns arquivos .lys/.ctp criptografados só liberam geometria quando exportados como .STL ou .chitubox).`
    );
  }

  return results;
}
