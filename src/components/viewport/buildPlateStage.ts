import * as THREE from 'three';
import {
  buildOverhangColoredGeometry,
  buildUnifiedRaftGeometry,
  getGeometry,
} from '../../engine/geometryUtils';
import { getPlateOutOfBoundsViolations } from '../../engine/nestingEngine';
import { buildPaintedGeometry, getPaintRegions } from '../../engine/paintSplitEngine';
import { Plate, PrinterProfile } from '../../types/slicer';

export type SupportSection = 'tip' | 'branch' | 'trunk' | 'base';

export interface PlateModelsBuildResult {
  group: THREE.Group;
  modelMeshes: Map<string, THREE.Mesh>;
  pickableModels: THREE.Object3D[];
  pickablePlateFloor: THREE.Mesh;
}

export interface PlateSupportsBuildResult {
  group: THREE.Group;
  pickableSupports: THREE.Object3D[];
}

export function buildPlateModelsGroup(
  plate: Plate,
  printer: PrinterProfile,
  offsetX: number,
  isActive: boolean,
  showBuildVolume: boolean,
  showOverhangHeatmap: boolean,
  overhangAngleDeg: number,
  selectedModelIds: string[],
  selectedPaintRegions: number[],
  xrayMode: boolean,
  clippingPlane: THREE.Plane
): PlateModelsBuildResult {
  const group = new THREE.Group();
  group.position.set(offsetX, 0, 0);

  const W = printer.widthMm;
  const D = printer.depthMm;
  const H = printer.heightMm;

  // Build plate surface (FrontSide only so it automatically vanishes when looking from underneath!)
  const plateGeo = new THREE.PlaneGeometry(W, D);
  const plateMat = new THREE.MeshStandardMaterial({
    color: isActive ? '#182032' : '#131926',
    roughness: 0.85,
    metalness: 0.15,
    side: THREE.FrontSide,
  });
  const plateFloor = new THREE.Mesh(plateGeo, plateMat);
  plateFloor.rotation.x = -Math.PI / 2;
  plateFloor.receiveShadow = true;
  plateFloor.userData = { kind: 'plate-floor', plateId: plate.id };
  group.add(plateFloor);

  // 10mm Grid lines on build plate (hidden automatically when camera looks from below)
  const gridPoints: number[] = [];
  const halfW = W / 2;
  const halfD = D / 2;
  for (let x = -Math.floor(halfW / 10) * 10; x <= halfW; x += 10) {
    gridPoints.push(x, 0.04, -halfD, x, 0.04, halfD);
  }
  for (let z = -Math.floor(halfD / 10) * 10; z <= halfD; z += 10) {
    gridPoints.push(-halfW, 0.04, z, halfW, 0.04, z);
  }
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
  const gridLines = new THREE.LineSegments(
    gridGeo,
    new THREE.LineBasicMaterial({ color: isActive ? '#2c3a57' : '#20293d' })
  );
  gridLines.userData = { kind: 'plate-grid', plateId: plate.id };
  group.add(gridLines);

  // Glowing plate perimeter border
  const borderPts = [
    new THREE.Vector3(-halfW, 0.08, -halfD),
    new THREE.Vector3(halfW, 0.08, -halfD),
    new THREE.Vector3(halfW, 0.08, halfD),
    new THREE.Vector3(-halfW, 0.08, halfD),
    new THREE.Vector3(-halfW, 0.08, -halfD),
  ];
  const borderLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(borderPts),
    new THREE.LineBasicMaterial({ color: isActive ? '#38bdf8' : '#475569' })
  );
  group.add(borderLine);

  // Build volume wireframe box
  if (showBuildVolume) {
    const boxGeo = new THREE.BoxGeometry(W, H, D);
    const edges = new THREE.EdgesGeometry(boxGeo);
    const wire = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({
        color: isActive ? '#38bdf8' : '#334155',
        transparent: true,
        opacity: isActive ? 0.22 : 0.1,
      })
    );
    wire.position.set(0, H / 2, 0);
    group.add(wire);
  }

  // Models
  const modelMeshes = new Map<string, THREE.Mesh>();
  const pickableModels: THREE.Object3D[] = [];
  const oobModelIds = new Set(getPlateOutOfBoundsViolations(plate, printer).map((v) => v.modelId));
  const selectedModelSet = new Set(selectedModelIds);

  for (const m of plate.models) {
    const baseGeo = getGeometry(m.geometryId);
    if (!baseGeo) continue;

    const isSelected = selectedModelSet.has(m.id);
    const isOob = oobModelIds.has(m.id);
    const hasPaint = Boolean(getPaintRegions(m.id));
    const useVertexColors = showOverhangHeatmap || hasPaint;
    const renderGeo = showOverhangHeatmap
      ? buildOverhangColoredGeometry(baseGeo, overhangAngleDeg, m.rotation, m.scale)
      : hasPaint
      ? buildPaintedGeometry(baseGeo, m.id, selectedPaintRegions)
      : baseGeo;

    const mat = new THREE.MeshStandardMaterial({
      color: useVertexColors ? '#ffffff' : isOob ? '#fb7185' : isSelected ? '#7dd3fc' : m.color,
      vertexColors: useVertexColors,
      roughness: 0.42,
      metalness: 0.08,
      emissive: isOob ? '#be123c' : isSelected && !useVertexColors ? '#0284c7' : '#000000',
      emissiveIntensity: isOob ? 0.35 : isSelected && !useVertexColors ? 0.28 : 0,
      transparent: xrayMode,
      opacity: xrayMode ? 0.42 : 1.0,
      depthWrite: !xrayMode,
      side: THREE.DoubleSide,
      clippingPlanes: [clippingPlane],
      clipShadows: true,
    });

    const mesh = new THREE.Mesh(renderGeo, mat);
    mesh.position.set(...m.position);
    mesh.rotation.set(...m.rotation);
    mesh.scale.set(...m.scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      kind: 'model',
      modelId: m.id,
      plateId: plate.id,
      sharedGeometry: renderGeo === baseGeo,
    };

    group.add(mesh);
    modelMeshes.set(m.id, mesh);
    pickableModels.push(mesh);

    // Render user-painted Support Blocker ("No-Support") zones as translucent rose spheres
    if (m.blockedZones && m.blockedZones.length > 0) {
      mesh.updateMatrixWorld(true);
      const blockerMat = new THREE.MeshBasicMaterial({
        color: '#f43f5e',
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      });
      const avgScale = (Math.abs(m.scale[0]) + Math.abs(m.scale[1]) + Math.abs(m.scale[2])) / 3;
      for (const bz of m.blockedZones) {
        const wPos = new THREE.Vector3(...bz.localCenter).applyMatrix4(mesh.matrixWorld);
        const bzMesh = new THREE.Mesh(
          new THREE.SphereGeometry(Math.max(1.5, bz.radiusMm * avgScale), 12, 10),
          blockerMat
        );
        bzMesh.position.copy(wPos);
        bzMesh.renderOrder = 3;
        group.add(bzMesh);
      }
    }

    // GPU Stencil pass for solid cross-section cap (toggled instantaneously via .visible = isClipActive!)
    if (!xrayMode) {
      const baseStencilMatProps = {
        depthWrite: false,
        depthTest: false,
        colorWrite: false,
        stencilWrite: true,
        stencilFunc: THREE.AlwaysStencilFunc,
        clippingPlanes: [clippingPlane],
      };

      const backMat = new THREE.MeshBasicMaterial({
        ...baseStencilMatProps,
        side: THREE.BackSide,
        stencilFail: THREE.IncrementWrapStencilOp,
        stencilZFail: THREE.IncrementWrapStencilOp,
        stencilZPass: THREE.IncrementWrapStencilOp,
      });
      const backMesh = new THREE.Mesh(baseGeo, backMat);
      backMesh.position.set(...m.position);
      backMesh.rotation.set(...m.rotation);
      backMesh.scale.set(...m.scale);
      backMesh.renderOrder = 1;
      backMesh.visible = false;
      backMesh.userData = { kind: 'clip-stencil', sharedGeometry: true };
      group.add(backMesh);

      const frontMat = new THREE.MeshBasicMaterial({
        ...baseStencilMatProps,
        side: THREE.FrontSide,
        stencilFail: THREE.DecrementWrapStencilOp,
        stencilZFail: THREE.DecrementWrapStencilOp,
        stencilZPass: THREE.DecrementWrapStencilOp,
      });
      const frontMesh = new THREE.Mesh(baseGeo, frontMat);
      frontMesh.position.set(...m.position);
      frontMesh.rotation.set(...m.rotation);
      frontMesh.scale.set(...m.scale);
      frontMesh.renderOrder = 1;
      frontMesh.visible = false;
      frontMesh.userData = { kind: 'clip-stencil', sharedGeometry: true };
      group.add(frontMesh);
    }

    // Visual selection indicator: 3D cyan bounding wireframe + plate footprint projection
    if (isSelected) {
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      const boxSize = new THREE.Vector3();
      const boxCenter = new THREE.Vector3();
      box.getSize(boxSize);
      box.getCenter(boxCenter);

      const selBoxGeo = new THREE.BoxGeometry(boxSize.x + 0.6, boxSize.y + 0.6, boxSize.z + 0.6);
      const selEdges = new THREE.EdgesGeometry(selBoxGeo);
      selBoxGeo.dispose();
      const selWire = new THREE.LineSegments(
        selEdges,
        new THREE.LineBasicMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.9,
        })
      );
      selWire.position.copy(boxCenter);
      group.add(selWire);

      const hx = boxSize.x / 2 + 0.4;
      const hz = boxSize.z / 2 + 0.4;
      const footPts = [
        new THREE.Vector3(boxCenter.x - hx, 0.14, boxCenter.z - hz),
        new THREE.Vector3(boxCenter.x + hx, 0.14, boxCenter.z - hz),
        new THREE.Vector3(boxCenter.x + hx, 0.14, boxCenter.z + hz),
        new THREE.Vector3(boxCenter.x - hx, 0.14, boxCenter.z + hz),
        new THREE.Vector3(boxCenter.x - hx, 0.14, boxCenter.z - hz),
      ];
      const footLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(footPts),
        new THREE.LineBasicMaterial({
          color: '#facc15',
          transparent: true,
          opacity: 0.85,
        })
      );
      group.add(footLine);
    }
  }

  // Solid Cross-Section Cap Plane (repositioned & toggled in 0.01ms on slider drag!)
  if (!xrayMode && plate.models.length > 0) {
    const capGeo = new THREE.PlaneGeometry(W * 2.2, D * 2.2);
    const capMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0369a1',
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.1,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilRef: 0,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.ReplaceStencilOp,
      stencilZFail: THREE.ReplaceStencilOp,
      stencilZPass: THREE.ReplaceStencilOp,
    });
    const capMesh = new THREE.Mesh(capGeo, capMat);
    capMesh.rotation.x = -Math.PI / 2;
    capMesh.position.set(0, 0, 0);
    capMesh.renderOrder = 2;
    capMesh.visible = false;
    capMesh.userData = { kind: 'clip-cap' };
    group.add(capMesh);
  }

  return { group, modelMeshes, pickableModels, pickablePlateFloor: plateFloor };
}

/**
 * Builds ONLY the supports, trunks, braces, and raft for a plate using 3 GPU InstancedMeshes (< 1ms).
 * Separated from model geometry so selecting/editing/mouse-wheel resizing supports NEVER touches 500k-tri meshes!
 */
export function buildPlateSupportsGroup(
  plate: Plate,
  offsetX: number,
  selectedSupportIds: string[],
  activeSupportSection: SupportSection,
  clippingPlane: THREE.Plane,
  supportVisibility: 'all' | 'tips-only' | 'hidden' = 'all'
): PlateSupportsBuildResult {
  const group = new THREE.Group();
  group.position.set(offsetX, 0, 0);

  const pickableSupports: THREE.Object3D[] = [];
  if (supportVisibility === 'hidden') {
    return { group, pickableSupports };
  }
  const tipsOnly = supportVisibility === 'tips-only';
  const selectedSet = new Set(selectedSupportIds);
  const trunkMap = new Map(plate.trunks.map((t) => [t.id, t]));

  const supportClipProps = {
    clippingPlanes: [clippingPlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  };

  const baseMat = new THREE.MeshStandardMaterial({
    color: '#0f766e',
    roughness: 0.55,
    ...supportClipProps,
  });

  if (!tipsOnly && plate.unifiedRaft && plate.trunks.length > 0) {
    const raftGeo = buildUnifiedRaftGeometry(plate.trunks, plate.raftThicknessMm || 0.9);
    if (raftGeo) {
      const raftMesh = new THREE.Mesh(raftGeo, baseMat);
      raftMesh.receiveShadow = true;
      raftMesh.userData = { kind: 'support-raft' };
      group.add(raftMesh);
    }
  }

  // Instance entry descriptors (with 4-section part tag for direct click & mouse-wheel editing!)
  interface InstanceEntry {
    matrix: THREE.Matrix4;
    color: THREE.Color;
    supportId: string; // '' for non-pickable braces
    part: SupportSection;
  }

  const cylEntries: InstanceEntry[] = [];
  const coneEntries: InstanceEntry[] = [];
  const sphereEntries: InstanceEntry[] = [];

  const COL_TRUNK = new THREE.Color('#10b981');
  const COL_SELECTED = new THREE.Color('#facc15');
  const COL_ACTIVE_PART = new THREE.Color('#38bdf8'); // Electric cyan highlight for the active editable section!
  const COL_TIP_ISLAND = new THREE.Color('#f97316');
  const COL_TIP_NORMAL = new THREE.Color('#34d399');
  const COL_BRACE = new THREE.Color('#06b6d4');
  const COL_BASE = new THREE.Color('#0f766e');
  const COL_MINI = new THREE.Color('#a3e635');

  const pickSelColor = (isSel: boolean, part: SupportSection, normalCol: THREE.Color) =>
    isSel ? (activeSupportSection === part ? COL_ACTIVE_PART : COL_SELECTED) : normalCol;

  const _up = new THREE.Vector3(0, 1, 0);
  const _start = new THREE.Vector3();
  const _end = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _mid = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();

  const pushStrut = (
    target: InstanceEntry[],
    start: [number, number, number],
    end: [number, number, number],
    radius: number,
    color: THREE.Color,
    supportId: string,
    part: SupportSection
  ) => {
    _start.set(start[0], start[1], start[2]);
    _end.set(end[0], end[1], end[2]);
    _dir.subVectors(_end, _start);
    const len = _dir.length();
    if (len < 0.05) return;
    _mid.addVectors(_start, _end).multiplyScalar(0.5);
    _quat.setFromUnitVectors(_up, _dir.divideScalar(len));
    _scale.set(radius, len, radius);
    const matrix = new THREE.Matrix4().compose(_mid, _quat, _scale);
    target.push({ matrix, color, supportId, part });
  };

  const pushSphere = (
    center: [number, number, number],
    radius: number,
    color: THREE.Color,
    supportId: string,
    part: SupportSection
  ) => {
    _mid.set(center[0], center[1], center[2]);
    _quat.identity();
    _scale.set(radius, radius, radius);
    const matrix = new THREE.Matrix4().compose(_mid, _quat, _scale);
    sphereEntries.push({ matrix, color, supportId, part });
  };

  if (!tipsOnly) {
    for (const t of plate.trunks) {
      const anySelected = t.supportIds.some((sid) => selectedSet.has(sid));
      const trunkCol = pickSelColor(anySelected, 'trunk', COL_TRUNK);
      const baseCol = pickSelColor(anySelected, 'base', COL_BASE);
      const primarySupportId = t.supportIds[0] ?? '';

      // Render individual base foot (always visible when selected OR when unifiedRaft is off)
      if (!plate.unifiedRaft || anySelected) {
        pushStrut(
          coneEntries,
          [t.basePoint[0], 0, t.basePoint[2]],
          [t.basePoint[0], Math.max(t.baseHeight, (plate.raftThicknessMm || 0.9) + 0.35), t.basePoint[2]],
          t.baseRadius,
          baseCol,
          primarySupportId,
          'base'
        );
      }

      pushStrut(
        cylEntries,
        [
          t.basePoint[0],
          plate.unifiedRaft ? (plate.raftThicknessMm || 0.9) * 0.8 : t.baseHeight,
          t.basePoint[2],
        ],
        t.topPoint,
        t.radius * 1.04,
        trunkCol,
        primarySupportId,
        'trunk'
      );

      pushSphere(t.topPoint, t.radius * 1.12, trunkCol, primarySupportId, 'trunk');
    }
  }

  for (const s of plate.supports) {
    const isSel = selectedSet.has(s.id);
    const tipCol = pickSelColor(isSel, 'tip', s.isIsland ? COL_TIP_ISLAND : COL_TIP_NORMAL);
    const branchCol = pickSelColor(isSel, 'branch', s.isMiniSupport ? COL_MINI : COL_TRUNK);

    const penMm = s.penetrationMm ?? 0.2;
    const nx = s.contactNormal?.[0] ?? 0;
    const ny = s.contactNormal?.[1] ?? -1;
    const nz = s.contactNormal?.[2] ?? 0;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const embeddedContact: [number, number, number] = [
      s.contactPoint[0] - (nx / nLen) * penMm,
      s.contactPoint[1] - (ny / nLen) * penMm,
      s.contactPoint[2] - (nz / nLen) * penMm,
    ];

    pushStrut(coneEntries, s.tipEndPoint, embeddedContact, s.branchRadius, tipCol, s.id, 'tip');
    if (s.loadClass === 'heavy' || tipsOnly) {
      pushSphere(embeddedContact, s.tipRadius * (tipsOnly ? 1.35 : 0.9), tipCol, s.id, 'tip');
    }
    if (tipsOnly) continue;

    pushSphere(s.tipEndPoint, s.branchRadius * 1.02, branchCol, s.id, 'branch');

    if (s.isMiniSupport && s.miniAnchorPoint) {
      pushStrut(
        cylEntries,
        s.miniAnchorPoint,
        s.tipEndPoint,
        (s.tipRadius * 1.1 + s.branchRadius) * 0.5,
        branchCol,
        s.id,
        'branch'
      );
      pushSphere(
        s.miniAnchorPoint,
        Math.max(s.tipRadius * 1.3, s.branchRadius * 0.95),
        pickSelColor(isSel, 'base', COL_MINI),
        s.id,
        'base'
      );
      continue;
    }

    const trunk = trunkMap.get(s.trunkId);
    if (trunk) {
      const knotPt: [number, number, number] =
        s.knotY !== undefined
          ? [trunk.basePoint[0], Math.min(trunk.topPoint[1], s.knotY), trunk.basePoint[2]]
          : trunk.topPoint;
      pushStrut(
        cylEntries,
        knotPt,
        s.tipEndPoint,
        s.branchRadius,
        branchCol,
        s.id,
        'branch'
      );
      if (s.knotY !== undefined) {
        pushSphere(knotPt, Math.max(s.branchRadius * 1.15, trunk.radius * 1.06), branchCol, s.id, 'trunk');
      }
    }
  }

  if (!tipsOnly) {
    for (const b of plate.braces) {
      pushStrut(cylEntries, b.start, b.end, b.radius, COL_BRACE, '', 'trunk');
    }
  }

  const buildInstancedBatch = (
    geo: THREE.BufferGeometry,
    entries: InstanceEntry[],
    roughness: number
  ) => {
    if (entries.length === 0) {
      geo.dispose();
      return;
    }
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness,
      metalness: 0.1,
      ...supportClipProps,
    });
    const inst = new THREE.InstancedMesh(geo, mat, entries.length);
    const supportIds: string[] = new Array(entries.length);
    const supportParts: SupportSection[] = new Array(entries.length);
    for (let i = 0; i < entries.length; i++) {
      inst.setMatrixAt(i, entries[i].matrix);
      inst.setColorAt(i, entries[i].color);
      supportIds[i] = entries[i].supportId;
      supportParts[i] = entries[i].part;
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.userData = {
      kind: 'support-instanced',
      instanceSupportIds: supportIds,
      instanceSupportParts: supportParts,
    };
    group.add(inst);
    pickableSupports.push(inst);
  };

  buildInstancedBatch(new THREE.CylinderGeometry(1, 1, 1, 8, 1), cylEntries, 0.45);
  buildInstancedBatch(new THREE.CylinderGeometry(0.45, 1, 1, 8, 1), coneEntries, 0.42);
  buildInstancedBatch(new THREE.SphereGeometry(1, 7, 6), sphereEntries, 0.42);

  return { group, pickableSupports };
}
