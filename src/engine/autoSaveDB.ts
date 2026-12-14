import * as THREE from 'three';
import { Plate, PrinterProfile, PrintSettings, SupportSettings } from '../types/slicer';
import { getGeometry, registerGeometry } from './geometryUtils';

const DB_NAME = 'resinflow_autosave_v1';
const STORE_NAME = 'snapshots';
const KEY_LATEST = 'latest';

export interface AutoSaveSnapshot {
  savedAt: string;
  modelCount: number;
  plateCount: number;
  printer: PrinterProfile;
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
  activePlateId: string;
  plates: Plate[];
  geometries: Record<string, Float32Array>;
}

export interface AutoSaveMeta {
  savedAt: string;
  modelCount: number;
  plateCount: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAutoSaveSnapshot(data: {
  printer: PrinterProfile;
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
  activePlateId: string;
  plates: Plate[];
}): Promise<void> {
  const modelCount = data.plates.reduce((sum, p) => sum + p.models.length, 0);
  if (modelCount === 0) return;

  const geoIds = new Set<string>();
  for (const p of data.plates) {
    for (const m of p.models) {
      geoIds.add(m.geometryId);
      geoIds.add(m.originalGeometryId);
    }
  }

  const geometries: Record<string, Float32Array> = {};
  for (const id of geoIds) {
    const geo = getGeometry(id);
    if (!geo) continue;
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    const pos = nonIdx.getAttribute('position');
    if (pos && pos.array instanceof Float32Array) {
      // Copy slice so structured clone doesn't hold giant detached buffers
      geometries[id] = new Float32Array(pos.array);
    }
    if (nonIdx !== geo) nonIdx.dispose();
  }

  const snapshot: AutoSaveSnapshot = {
    savedAt: new Date().toISOString(),
    modelCount,
    plateCount: data.plates.length,
    printer: data.printer,
    printSettings: data.printSettings,
    supportSettings: data.supportSettings,
    activePlateId: data.activePlateId,
    plates: data.plates,
    geometries,
  };

  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(snapshot, KEY_LATEST);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadAutoSaveSnapshot(): Promise<AutoSaveSnapshot | null> {
  try {
    const db = await openDB();
    const snap = await new Promise<AutoSaveSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_LATEST);
      req.onsuccess = () => resolve((req.result as AutoSaveSnapshot) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return snap;
  } catch {
    return null;
  }
}

export function hydrateAutoSaveGeometries(snap: AutoSaveSnapshot): void {
  for (const [id, positions] of Object.entries(snap.geometries)) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    registerGeometry(id, geo);
  }
}

export async function clearAutoSaveSnapshot(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY_LATEST);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
