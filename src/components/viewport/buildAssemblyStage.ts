import * as THREE from 'three';
import { Plate } from '../../types/slicer';
import { getGeometry } from '../../engine/geometryUtils';
import { computeAssemblyStats } from '../../engine/assemblyEngine';

/**
 * Builds a clean non-destructive 3D Assembly Preview stage combining all models
 * across all plates at their original STL/OBJ coordinates (scaled to current print scale)
 * with a floor grid, bounding wireframe, and vertical height ruler bar.
 */
export function buildAssemblyStage(plates: Plate[], rotateX90 = false): THREE.Group {
  const group = new THREE.Group();
  const stats = computeAssemblyStats(plates, rotateX90);

  // Studio floor grid
  const floorSize = Math.max(220, Math.ceil(Math.max(stats.widthMm, stats.depthMm) * 1.8 / 20) * 20);
  const grid = new THREE.GridHelper(floorSize, Math.round(floorSize / 10), 0x38bdf8, 0x1e293b);
  grid.position.y = 0.02;
  group.add(grid);

  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(floorSize, floorSize),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.9,
      metalness: 0.1,
      transparent: true,
      opacity: 0.65,
    })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = -0.05;
  group.add(floorMesh);

  if (stats.modelCount === 0) return group;

  // Render every model at its original assembled coordinate * current scale, resting on Y = 0
  const allModels = plates.flatMap((p) => p.models);
  for (const m of allModels) {
    const geo = getGeometry(m.geometryId);
    if (!geo) continue;

    const oc = m.originalCenter ?? [0, 0, 0];
    const sx = m.scale[0];
    const sy = m.scale[1];
    const sz = m.scale[2];

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(m.color),
      roughness: 0.42,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geo, mat);
    const px = oc[0] * sx - stats.centerX;
    const py = (rotateX90 ? -oc[2] * sz : oc[1] * sy) - stats.minY;
    const pz = (rotateX90 ? oc[1] * sy : oc[2] * sz) - stats.centerZ;
    mesh.position.set(px, py, pz);
    if (rotateX90) {
      mesh.rotation.x = Math.PI / 2;
    }
    mesh.scale.set(sx, sy, sz);
    mesh.userData = { sharedGeometry: true };
    group.add(mesh);
  }

  // Glowing cyan bounding wireframe around the assembled figure
  const w = Math.max(1, stats.widthMm);
  const h = Math.max(1, stats.heightMm);
  const d = Math.max(1, stats.depthMm);

  const boxEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
  const boxWire = new THREE.LineSegments(
    boxEdges,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
  );
  boxWire.position.set(0, h / 2, 0);
  group.add(boxWire);

  // Vertical height measurement pole + top/bottom ticks on the right side
  const rulerX = w / 2 + 8;
  const poleMat = new THREE.LineBasicMaterial({ color: 0x34d399 });
  const polePts = [
    new THREE.Vector3(rulerX, 0, 0),
    new THREE.Vector3(rulerX, h, 0),
    // Bottom tick
    new THREE.Vector3(rulerX - 4, 0, 0),
    new THREE.Vector3(rulerX + 4, 0, 0),
    // Top tick
    new THREE.Vector3(rulerX - 4, h, 0),
    new THREE.Vector3(rulerX + 4, h, 0),
  ];
  const poleGeo = new THREE.BufferGeometry().setFromPoints(polePts);
  group.add(new THREE.LineSegments(poleGeo, poleMat));

  // Tick marks every 25mm along the vertical ruler
  const tickPts: THREE.Vector3[] = [];
  for (let y = 25; y < h; y += 25) {
    tickPts.push(new THREE.Vector3(rulerX - 2, y, 0), new THREE.Vector3(rulerX + 2, y, 0));
  }
  if (tickPts.length > 0) {
    group.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(tickPts),
        new THREE.LineBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.6 })
      )
    );
  }

  return group;
}
