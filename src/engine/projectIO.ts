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
 * into a `.resinflow` file and triggers download.
 */
export function exportProjectToFile(data: {
  printer: PrinterProfile;
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
  activePlateId: string;
  plates: Plate[];
}): void {
  const geometries: Record<string, SerializedGeometry> = {};
  const geoIds = new Set<string>();

  for (const p of data.plates) {
    for (const m of p.models) {
      geoIds.add(m.geometryId);
      geoIds.add(m.originalGeometryId);
    }
  }

  for (const id of geoIds) {
    const geo = getGeometry(id);
    if (!geo) continue;
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    const pos = nonIdx.getAttribute('position');
    if (pos && pos.array instanceof Float32Array) {
      geometries[id] = { positionsBase64: float32ToBase64(pos.array) };
    }
  }

  const payload: ResinFlowProjectFile = {
    format: 'resinflow-project',
    version: 1,
    savedAt: new Date().toISOString(),
    printer: data.printer,
    printSettings: data.printSettings,
    supportSettings: data.supportSettings,
    activePlateId: data.activePlateId,
    plates: data.plates,
    geometries,
  };

  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `projeto_${dateTag}.resinflow`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Loads a `.resinflow` project file, re-registering all 3D geometries into memory.
 */
export async function importProjectFromFile(file: File): Promise<ResinFlowProjectFile> {
  const text = await file.text();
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
