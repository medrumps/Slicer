import * as THREE from 'three';
import {
  buildOverhangColoredGeometry,
  buildUnifiedRaftGeometry,
  createStrutGeometry,
  getGeometry,
} from '../../engine/geometryUtils';
import { getPlateOutOfBoundsViolations } from '../../engine/nestingEngine';
import { buildPaintedGeometry, getPaintRegions } from '../../engine/paintSplitEngine';
import { Plate, PrinterProfile } from '../../types/slicer';

export interface PlateStageBuildResult {
  group: THREE.Group;
  modelMeshes: Map<string, THREE.Mesh>;
  pickableModels: THREE.Object3D[];
  pickableSupports: THREE.Object3D[];
  pickablePlateFloor: THREE.Mesh;
}

export function buildPlateStageGroup(
  plate: Plate,
  printer: PrinterProfile,
  offsetX: number,
  isActive: boolean,
  showBuildVolume: boolean,
  showOverhangHeatmap: boolean,
  overhangAngleDeg: number,
  selectedModelIds: string[],
  selectedSupportIds: string[],
  selectedPaintRegions: number[],
  xrayMode: boolean,
  clippingPlane: THREE.Plane | null
): PlateStageBuildResult {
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
      emissive: isOob ? '#be123c' : isSelected && !hasPaint ? '#0284c7' : '#000000',
      emissiveIntensity: isOob ? 0.35 : isSelected && !hasPaint ? 0.28 : 0,
      transparent: xrayMode,
      opacity: xrayMode ? 0.42 : 1.0,
      depthWrite: !xrayMode,
      side: clippingPlane || m.hollow.enabled ? THREE.DoubleSide : THREE.FrontSide,
      clippingPlanes: clippingPlane ? [clippingPlane] : [],
      clipShadows: Boolean(clippingPlane),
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

    // GPU Stencil pass for solid cross-section cap when horizontal Z-cutaway is active
    if (clippingPlane && !xrayMode) {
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
      backMesh.userData = { sharedGeometry: true };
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
      frontMesh.userData = { sharedGeometry: true };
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

  // Solid Cross-Section Cap Plane
  if (clippingPlane && !xrayMode && plate.models.length > 0) {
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
    capMesh.position.set(0, clippingPlane.constant, 0);
    capMesh.renderOrder = 2;
    group.add(capMesh);
  }

  // Supports (Trunks, Branches, Tips, Mini-Supports, Cross-Bracing)
  const pickableSupports: THREE.Object3D[] = [];
  const selectedSet = new Set(selectedSupportIds);
  const trunkMap = new Map(plate.trunks.map((t) => [t.id, t]));

  const supportClipProps = clippingPlane
    ? { clippingPlanes: [clippingPlane], clipShadows: true, side: THREE.DoubleSide }
    : {};

  const trunkMatNormal = new THREE.MeshStandardMaterial({
    color: '#10b981',
    roughness: 0.45,
    metalness: 0.1,
    ...supportClipProps,
  });
  const trunkMatSelected = new THREE.MeshStandardMaterial({
    color: '#facc15',
    roughness: 0.35,
    emissive: '#ca8a04',
    emissiveIntensity: 0.35,
    ...supportClipProps,
  });
  const tipMatIsland = new THREE.MeshStandardMaterial({
    color: '#f97316',
    roughness: 0.4,
    ...supportClipProps,
  });
  const tipMatNormal = new THREE.MeshStandardMaterial({
    color: '#34d399',
    roughness: 0.45,
    ...supportClipProps,
  });
  const braceMat = new THREE.MeshStandardMaterial({
    color: '#06b6d4',
    roughness: 0.4,
    metalness: 0.15,
    ...supportClipProps,
  });
  const baseMat = new THREE.MeshStandardMaterial({
    color: '#0f766e',
    roughness: 0.55,
    ...supportClipProps,
  });
  const miniMat = new THREE.MeshStandardMaterial({
    color: '#a3e635',
    roughness: 0.4,
    ...supportClipProps,
  });

  if (plate.unifiedRaft && plate.trunks.length > 0) {
    const raftGeo = buildUnifiedRaftGeometry(plate.trunks, plate.raftThicknessMm || 0.9);
    if (raftGeo) {
      const raftMesh = new THREE.Mesh(raftGeo, baseMat);
      raftMesh.receiveShadow = true;
      group.add(raftMesh);
    }
  }

  for (const t of plate.trunks) {
    const anySelected = t.supportIds.some((sid) => selectedSet.has(sid));
    const mat = anySelected ? trunkMatSelected : trunkMatNormal;
    const primarySupportId = t.supportIds[0] ?? '';

    if (!plate.unifiedRaft) {
      const baseGeo = createStrutGeometry(
        [t.basePoint[0], 0, t.basePoint[2]],
        [t.basePoint[0], t.baseHeight, t.basePoint[2]],
        t.baseRadius,
        t.baseRadius * 0.85,
        12
      );
      if (baseGeo) {
        const m = new THREE.Mesh(baseGeo, anySelected ? trunkMatSelected : baseMat);
        m.userData = { kind: 'support', supportId: primarySupportId, trunkId: t.id };
        group.add(m);
        pickableSupports.push(m);
      }
    }

    const trunkGeo = createStrutGeometry(
      [
        t.basePoint[0],
        plate.unifiedRaft ? (plate.raftThicknessMm || 0.9) * 0.8 : t.baseHeight,
        t.basePoint[2],
      ],
      t.topPoint,
      t.radius * 1.08,
      t.radius,
      10
    );
    if (trunkGeo) {
      const m = new THREE.Mesh(trunkGeo, mat);
      m.userData = { kind: 'support', supportId: primarySupportId, trunkId: t.id };
      group.add(m);
      pickableSupports.push(m);
    }

    const jSphere = new THREE.Mesh(new THREE.SphereGeometry(t.radius * 1.12, 8, 6), mat);
    jSphere.position.set(...t.topPoint);
    jSphere.userData = { kind: 'support', supportId: primarySupportId, trunkId: t.id };
    group.add(jSphere);
    pickableSupports.push(jSphere);
  }

  for (const s of plate.supports) {
    const isSel = selectedSet.has(s.id);
    const tipMat = isSel ? trunkMatSelected : s.isIsland ? tipMatIsland : tipMatNormal;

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

    const tipGeo = createStrutGeometry(
      s.tipEndPoint,
      embeddedContact,
      s.branchRadius,
      s.tipRadius,
      8
    );
    if (tipGeo) {
      const m = new THREE.Mesh(tipGeo, tipMat);
      m.userData = { kind: 'support', supportId: s.id, trunkId: s.trunkId };
      group.add(m);
      pickableSupports.push(m);
    }

    const contactBall = new THREE.Mesh(new THREE.SphereGeometry(s.tipRadius * 1.1, 7, 6), tipMat);
    contactBall.position.set(...embeddedContact);
    contactBall.userData = { kind: 'support', supportId: s.id, trunkId: s.trunkId };
    group.add(contactBall);
    pickableSupports.push(contactBall);

    const neckBall = new THREE.Mesh(
      new THREE.SphereGeometry(s.branchRadius * 1.02, 7, 6),
      isSel ? trunkMatSelected : s.isMiniSupport ? miniMat : trunkMatNormal
    );
    neckBall.position.set(...s.tipEndPoint);
    neckBall.userData = { kind: 'support', supportId: s.id, trunkId: s.trunkId };
    group.add(neckBall);
    pickableSupports.push(neckBall);

    if (s.isMiniSupport && s.miniAnchorPoint) {
      const miniGeo = createStrutGeometry(
        s.miniAnchorPoint,
        s.tipEndPoint,
        s.tipRadius * 1.1,
        s.branchRadius,
        8
      );
      if (miniGeo) {
        const m = new THREE.Mesh(miniGeo, isSel ? trunkMatSelected : miniMat);
        m.userData = { kind: 'support', supportId: s.id, trunkId: s.trunkId };
        group.add(m);
        pickableSupports.push(m);
      }
      continue;
    }

    const trunk = trunkMap.get(s.trunkId);
    if (trunk) {
      const branchGeo = createStrutGeometry(
        trunk.topPoint,
        s.tipEndPoint,
        Math.max(s.branchRadius, trunk.radius * 0.85),
        s.branchRadius,
        8
      );
      if (branchGeo) {
        const m = new THREE.Mesh(branchGeo, isSel ? trunkMatSelected : trunkMatNormal);
        m.userData = { kind: 'support', supportId: s.id, trunkId: s.trunkId };
        group.add(m);
        pickableSupports.push(m);
      }
    }
  }

  for (const b of plate.braces) {
    const bGeo = createStrutGeometry(b.start, b.end, b.radius, b.radius, 6);
    if (bGeo) {
      const m = new THREE.Mesh(bGeo, braceMat);
      m.userData = { kind: 'brace', braceId: b.id };
      group.add(m);
    }
  }

  return { group, modelMeshes, pickableModels, pickableSupports, pickablePlateFloor: plateFloor };
}
