import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { useSlicerStore } from '../store/useSlicerStore';
import {
  buildOverhangColoredGeometry,
  buildUnifiedRaftGeometry,
  computeRotatedVerticalBounds,
  createStrutGeometry,
  getGeometry,
} from '../engine/geometryUtils';
import { getPlateOutOfBoundsViolations } from '../engine/nestingEngine';
import {
  buildPaintedGeometry,
  getPaintRegions,
  REGION_PALETTE,
} from '../engine/paintSplitEngine';
import { Plate, PrinterProfile, Vec3 } from '../types/slicer';

function buildPlateStageGroup(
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
): {
  group: THREE.Group;
  modelMeshes: Map<string, THREE.Mesh>;
  pickableModels: THREE.Object3D[];
  pickableSupports: THREE.Object3D[];
  pickablePlateFloor: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.position.set(offsetX, 0, 0);

  const W = printer.widthMm;
  const D = printer.depthMm;
  const H = printer.heightMm;

  // Build plate surface
  const plateGeo = new THREE.PlaneGeometry(W, D);
  const plateMat = new THREE.MeshStandardMaterial({
    color: isActive ? '#182032' : '#131926',
    roughness: 0.85,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const plateFloor = new THREE.Mesh(plateGeo, plateMat);
  plateFloor.rotation.x = -Math.PI / 2;
  plateFloor.receiveShadow = true;
  plateFloor.userData = { kind: 'plate-floor', plateId: plate.id };
  group.add(plateFloor);

  // 10mm Grid lines on build plate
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

  // Build volume wireframe box (130 x 82 x 160 mm for LD-002H)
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
    mesh.userData = { kind: 'model', modelId: m.id, plateId: plate.id };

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
      group.add(frontMesh);
    }

    // Clear visual selection indicator: glowing 3D bounding wireframe + plate footprint projection
    if (isSelected) {
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      const boxSize = new THREE.Vector3();
      const boxCenter = new THREE.Vector3();
      box.getSize(boxSize);
      box.getCenter(boxCenter);

      // 3D cyan bounding wireframe around the selected model
      const selBoxGeo = new THREE.BoxGeometry(
        boxSize.x + 0.6,
        boxSize.y + 0.6,
        boxSize.z + 0.6
      );
      const selEdges = new THREE.EdgesGeometry(selBoxGeo);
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

      // Projected footprint outline on the build plate (Y = 0.14)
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

  // Solid Cross-Section Cap Plane (fills the exact solid wall thickness at the Z-cutaway height)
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

  // Supports (Trunks, Branches, Tips, Cross-Bracing)
  const pickableSupports: THREE.Object3D[] = [];
  const selectedSet = new Set(selectedSupportIds);
  const trunkMap = new Map(plate.trunks.map((t) => [t.id, t]));

  const trunkMatNormal = new THREE.MeshStandardMaterial({
    color: '#10b981',
    roughness: 0.45,
    metalness: 0.1,
  });
  const trunkMatSelected = new THREE.MeshStandardMaterial({
    color: '#facc15',
    roughness: 0.35,
    emissive: '#ca8a04',
    emissiveIntensity: 0.35,
  });
  const tipMatIsland = new THREE.MeshStandardMaterial({
    color: '#f97316',
    roughness: 0.4,
  });
  const tipMatNormal = new THREE.MeshStandardMaterial({
    color: '#34d399',
    roughness: 0.45,
  });
  const braceMat = new THREE.MeshStandardMaterial({
    color: '#06b6d4',
    roughness: 0.4,
    metalness: 0.15,
  });
  const baseMat = new THREE.MeshStandardMaterial({
    color: '#0f766e',
    roughness: 0.55,
  });
  const miniMat = new THREE.MeshStandardMaterial({
    color: '#a3e635',
    roughness: 0.4,
  });

  // Unified 45°-beveled skate raft (when enabled)
  if (plate.unifiedRaft && plate.trunks.length > 0) {
    const raftGeo = buildUnifiedRaftGeometry(plate.trunks, plate.raftThicknessMm || 0.9);
    if (raftGeo) {
      const raftMesh = new THREE.Mesh(raftGeo, baseMat);
      raftMesh.receiveShadow = true;
      group.add(raftMesh);
    }
  }

  // Trunks + Individual Rafts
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
      [t.basePoint[0], plate.unifiedRaft ? (plate.raftThicknessMm || 0.9) * 0.8 : t.baseHeight, t.basePoint[2]],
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

  // Tips & Branches
  for (const s of plate.supports) {
    const isSel = selectedSet.has(s.id);
    const tipMat = isSel ? trunkMatSelected : s.isIsland ? tipMatIsland : tipMatNormal;

    const tipGeo = createStrutGeometry(s.tipEndPoint, s.contactPoint, s.branchRadius, s.tipRadius, 8);
    if (tipGeo) {
      const m = new THREE.Mesh(tipGeo, tipMat);
      m.userData = { kind: 'support', supportId: s.id, trunkId: s.trunkId };
      group.add(m);
      pickableSupports.push(m);
    }

    const contactBall = new THREE.Mesh(new THREE.SphereGeometry(s.tipRadius * 1.15, 7, 6), tipMat);
    contactBall.position.set(...s.contactPoint);
    contactBall.userData = { kind: 'support', supportId: s.id, trunkId: s.trunkId };
    group.add(contactBall);
    pickableSupports.push(contactBall);

    // Mini-support (part-to-part strut in crisp lime)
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

  // Cross-bracing struts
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

export const Viewport3D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const plates = useSlicerStore((s) => s.plates);
  const activePlateId = useSlicerStore((s) => s.activePlateId);
  const printer = useSlicerStore((s) => s.printer);
  const viewMode = useSlicerStore((s) => s.viewMode);
  const activeTool = useSlicerStore((s) => s.activeTool);
  const selectionMode = useSlicerStore((s) => s.selectionMode);
  const selectedModelId = useSlicerStore((s) => s.selectedModelId);
  const selectedModelIds = useSlicerStore((s) => s.selectedModelIds);
  const selectedSupportIds = useSlicerStore((s) => s.selectedSupportIds);
  const selectedPaintRegions = useSlicerStore((s) => s.selectedPaintRegions);
  const paintVersion = useSlicerStore((s) => s.paintVersion);
  const showOverhangHeatmap = useSlicerStore((s) => s.showOverhangHeatmap);
  const showBuildVolume = useSlicerStore((s) => s.showBuildVolume);
  const xrayMode = useSlicerStore((s) => s.xrayMode);
  const clippingPercent = useSlicerStore((s) => s.clippingPercent);
  const overhangAngleDeg = useSlicerStore((s) => s.supportSettings.overhangAngleDeg);

  // Refs for persistent Three.js objects
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const transformRef = useRef<TransformControls | null>(null);
  const contentGroupRef = useRef<THREE.Group | null>(null);
  const pickablesRef = useRef<{
    models: THREE.Object3D[];
    supports: THREE.Object3D[];
    floors: THREE.Object3D[];
  }>({ models: [], supports: [], floors: [] });
  const activeModelMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());

  // Initialize Three.js once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0f16');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.5,
      4000
    );
    camera.position.set(110, 95, 130);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      stencil: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Studio lighting
    const hemi = new THREE.HemisphereLight('#cbd5e1', '#1e293b', 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.1);
    keyLight.position.set(120, 220, 140);
    keyLight.castShadow = true;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.55);
    rimLight.position.set(-140, 100, -120);
    scene.add(rimLight);

    const underLight = new THREE.DirectionalLight('#f97316', 0.25);
    underLight.position.set(0, -100, 40);
    scene.add(underLight);

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.08;
    orbit.target.set(0, 22, 0);
    orbit.update();
    orbitRef.current = orbit;

    const transform = new TransformControls(camera, renderer.domElement);
    transform.setSize(0.75);

    // Real-time safety clamp: never let the rotated mesh sink below the build plate (Y = 0) while dragging/rotating
    transform.addEventListener('objectChange', () => {
      const obj = transform.object as THREE.Mesh | undefined;
      if (!obj || !obj.geometry) return;
      const { minY } = computeRotatedVerticalBounds(
        obj.geometry,
        [obj.rotation.x, obj.rotation.y, obj.rotation.z],
        [obj.scale.x, obj.scale.y, obj.scale.z]
      );
      const minCenterY = -minY;
      if (obj.position.y < minCenterY) {
        obj.position.y = minCenterY;
      }
    });

    transform.addEventListener('dragging-changed', (event) => {
      orbit.enabled = !event.value;
      if (!event.value && transform.object) {
        const obj = transform.object;
        const modelId = obj.userData.modelId as string | undefined;
        if (modelId) {
          useSlicerStore.getState().updateModelTransform(modelId, {
            position: [obj.position.x, obj.position.y, obj.position.z],
            rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
            scale: [obj.scale.x, obj.scale.y, obj.scale.z],
          });
        }
      }
    });
    scene.add(transform.getHelper());
    transformRef.current = transform;

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);
    contentGroupRef.current = contentGroup;

    // Live 3D Ghost Support Preview (follows cursor in add-support / delete-support modes)
    const ghostGroup = new THREE.Group();
    ghostGroup.visible = false;
    const ghostTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.65, 12, 10),
      new THREE.MeshBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.9 })
    );
    const ghostLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -10, 0),
    ]);
    const ghostLine = new THREE.Line(
      ghostLineGeo,
      new THREE.LineBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.85 })
    );
    const ghostBaseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.4, 20),
      new THREE.MeshBasicMaterial({ color: '#34d399', side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
    );
    ghostBaseRing.rotation.x = -Math.PI / 2;
    ghostGroup.add(ghostTip, ghostLine, ghostBaseRing);
    scene.add(ghostGroup);

    const deleteRing = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 14, 12),
      new THREE.MeshBasicMaterial({ color: '#f43f5e', wireframe: true })
    );
    deleteRing.visible = false;
    scene.add(deleteRing);

    const paintBrushSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 14),
      new THREE.MeshBasicMaterial({
        color: '#fb7185',
        transparent: true,
        opacity: 0.32,
        wireframe: true,
      })
    );
    paintBrushSphere.visible = false;
    scene.add(paintBrushSphere);

    // Pointer click & hover handling (distinguish click vs orbit drag)
    let downX = 0;
    let downY = 0;
    let isPaintingStroke = false;

    const onPointerMove = (e: PointerEvent) => {
      const state = useSlicerStore.getState();
      if (state.viewMode !== 'single') {
        ghostGroup.visible = false;
        deleteRing.visible = false;
        paintBrushSphere.visible = false;
        return;
      }

      if (
        state.activeTool !== 'add-support' &&
        state.activeTool !== 'delete-support' &&
        state.activeTool !== 'paint-split'
      ) {
        ghostGroup.visible = false;
        deleteRing.visible = false;
        paintBrushSphere.visible = false;
        return;
      }

      const rect = renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);

      if (state.activeTool === 'paint-split') {
        ghostGroup.visible = false;
        deleteRing.visible = false;
        const hits = raycaster.intersectObjects(pickablesRef.current.models, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const col = REGION_PALETTE[state.paintActiveRegion]?.hex ?? '#fb7185';
          (paintBrushSphere.material as THREE.MeshBasicMaterial).color.set(col);
          paintBrushSphere.scale.setScalar(state.paintBrushRadiusMm);
          paintBrushSphere.position.copy(hit.point);
          paintBrushSphere.visible = true;

          if (isPaintingStroke && (e.buttons & 1) === 1) {
            const mid = hit.object.userData.modelId as string;
            if (mid) {
              state.paintAtWorldPoint(mid, [hit.point.x, hit.point.y, hit.point.z]);
            }
          }
        } else {
          paintBrushSphere.visible = false;
        }
        return;
      }

      paintBrushSphere.visible = false;

      if (state.activeTool === 'add-support') {
        deleteRing.visible = false;
        const hits = raycaster.intersectObjects(pickablesRef.current.models, false);
        if (hits.length > 0) {
          const pt = hits[0].point;
          ghostGroup.visible = true;
          ghostTip.position.copy(pt);
          ghostLineGeo.setFromPoints([pt, new THREE.Vector3(pt.x, 0.1, pt.z)]);
          ghostBaseRing.position.set(pt.x, 0.15, pt.z);
        } else {
          ghostGroup.visible = false;
        }
      } else if (state.activeTool === 'delete-support') {
        ghostGroup.visible = false;
        const hits = raycaster.intersectObjects(pickablesRef.current.supports, false);
        if (hits.length > 0) {
          deleteRing.visible = true;
          deleteRing.position.copy(hits[0].point);
        } else {
          deleteRing.visible = false;
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      const state = useSlicerStore.getState();
      if (e.button === 0 && state.viewMode === 'single' && state.activeTool === 'paint-split') {
        const rect = renderer.domElement.getBoundingClientRect();
        const mouse = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(mouse, camera);
        const hits = raycaster.intersectObjects(pickablesRef.current.models, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const mid = hit.object.userData.modelId as string;
          if (e.shiftKey && hit.faceIndex != null) {
            // Shift+Click on a painted region toggles it for merging!
            const arr = getPaintRegions(mid);
            if (arr && hit.faceIndex < arr.length) {
              state.toggleSelectPaintRegion(arr[hit.faceIndex]);
            }
            return;
          }
          isPaintingStroke = true;
          orbit.enabled = false;
          if (mid) {
            state.paintAtWorldPoint(mid, [hit.point.x, hit.point.y, hit.point.z]);
          }
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isPaintingStroke) {
        isPaintingStroke = false;
        orbit.enabled = true;
        return;
      }
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;

      const rect = renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);

      const state = useSlicerStore.getState();

      // Overview mode: in Multi mode (or Shift+click), clicking a model toggles cross-plate selection!
      // Clicking a plate floor (or a model in Single mode) switches to that plate.
      if (state.viewMode === 'overview') {
        if (state.selectionMode === 'multi' || e.shiftKey || e.ctrlKey) {
          const modHits = raycaster.intersectObjects(pickablesRef.current.models, false);
          if (modHits.length > 0) {
            const mid = modHits[0].object.userData.modelId as string | undefined;
            if (mid) {
              state.selectModel(mid, true);
              return;
            }
          }
        }
        const hits = raycaster.intersectObjects([
          ...pickablesRef.current.models,
          ...pickablesRef.current.floors,
        ]);
        if (hits.length > 0) {
          const pid = hits[0].object.userData.plateId as string | undefined;
          if (pid) state.setActivePlate(pid);
        }
        return;
      }

      // Add manual drain hole mode: click on model surface
      if (state.activeTool === 'add-hole') {
        const hits = raycaster.intersectObjects(pickablesRef.current.models, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const modelId = hit.object.userData.modelId as string;
          const pt: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
          const normVec = hit.face
            ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
            : new THREE.Vector3(0, -1, 0);
          state.addDrainHoleAt(modelId, pt, [normVec.x, normVec.y, normVec.z]);
        }
        return;
      }

      // Add manual support mode: click on model surface
      if (state.activeTool === 'add-support') {
        const hits = raycaster.intersectObjects(pickablesRef.current.models, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const modelId = hit.object.userData.modelId as string;
          const pt: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
          const normVec = hit.face
            ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
            : new THREE.Vector3(0, -1, 0);
          state.addManualSupportAt(modelId, pt, [normVec.x, normVec.y, normVec.z]);
        }
        return;
      }

      // Delete support mode
      if (state.activeTool === 'delete-support') {
        const hits = raycaster.intersectObjects(pickablesRef.current.supports, false);
        if (hits.length > 0) {
          const sid = hits[0].object.userData.supportId as string | undefined;
          if (sid) state.deleteSupportById(sid);
        }
        return;
      }

      // Select support (for manual fuse / connect)
      const supHits = raycaster.intersectObjects(pickablesRef.current.supports, false);
      if (supHits.length > 0) {
        const sid = supHits[0].object.userData.supportId as string | undefined;
        if (sid) {
          state.toggleSelectSupport(sid, e.shiftKey || e.ctrlKey);
          return;
        }
      }

      // Select model
      const modHits = raycaster.intersectObjects(pickablesRef.current.models, false);
      if (modHits.length > 0) {
        const mid = modHits[0].object.userData.modelId as string | undefined;
        if (mid) {
          state.selectModel(mid, e.shiftKey || e.ctrlKey);
          state.clearSupportSelection();
          return;
        }
      }

      // Clicked empty space / build plate -> deselect model & supports
      state.selectModel(null);
      state.clearSupportSelection();
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      orbit.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      transform.dispose();
      orbit.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild scene graph when plates/printer/selection/heatmap change
  useEffect(() => {
    const content = contentGroupRef.current;
    const transform = transformRef.current;
    if (!content || !transform) return;

    transform.detach();
    while (content.children.length > 0) {
      const child = content.children[0];
      content.remove(child);
    }

    const allModels: THREE.Object3D[] = [];
    const allSupports: THREE.Object3D[] = [];
    const allFloors: THREE.Object3D[] = [];
    activeModelMeshesRef.current.clear();

    const platesToRender =
      viewMode === 'overview'
        ? plates
        : plates.filter((p) => p.id === activePlateId);

    const gap = printer.widthMm + 28;
    const totalW = (platesToRender.length - 1) * gap;

    // Compute horizontal Z-clipping plane if clippingPercent < 100
    let clippingPlane: THREE.Plane | null = null;
    if (clippingPercent < 100) {
      let maxModelY = 40;
      for (const pl of platesToRender) {
        for (const m of pl.models) {
          const topY = m.position[1] + (m.baseSize[1] * Math.abs(m.scale[1])) / 2;
          if (topY > maxModelY) maxModelY = topY;
        }
      }
      const clipY = (clippingPercent / 100) * (maxModelY + 2);
      clippingPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), clipY);
    }

    platesToRender.forEach((plate, idx) => {
      const offsetX = viewMode === 'overview' ? idx * gap - totalW / 2 : 0;
      const isActive = plate.id === activePlateId;
      const built = buildPlateStageGroup(
        plate,
        printer,
        offsetX,
        isActive,
        showBuildVolume,
        showOverhangHeatmap,
        overhangAngleDeg,
        selectedModelIds,
        isActive ? selectedSupportIds : [],
        selectedPaintRegions,
        xrayMode,
        clippingPlane
      );
      content.add(built.group);
      allModels.push(...built.pickableModels);
      allSupports.push(...built.pickableSupports);
      allFloors.push(built.pickablePlateFloor);
      if (isActive) {
        activeModelMeshesRef.current = built.modelMeshes;
      }
    });

    pickablesRef.current = { models: allModels, supports: allSupports, floors: allFloors };

    // Attach TransformControls in single-plate mode for move/rotate/scale tools
    if (
      viewMode === 'single' &&
      selectedModelId &&
      (activeTool === 'move' || activeTool === 'rotate' || activeTool === 'scale')
    ) {
      const mesh = activeModelMeshesRef.current.get(selectedModelId);
      if (mesh) {
        transform.setMode(
          activeTool === 'move' ? 'translate' : activeTool === 'rotate' ? 'rotate' : 'scale'
        );
        transform.attach(mesh);
      }
    }
  }, [
    plates,
    activePlateId,
    printer,
    viewMode,
    activeTool,
    selectedModelId,
    selectedModelIds,
    selectedSupportIds,
    selectedPaintRegions,
    paintVersion,
    showOverhangHeatmap,
    showBuildVolume,
    xrayMode,
    clippingPercent,
    overhangAngleDeg,
  ]);

  // Adjust camera nicely when toggling overview vs single
  useEffect(() => {
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    if (!cam || !orbit) return;
    if (viewMode === 'overview') {
      const span = Math.max(180, plates.length * (printer.widthMm + 24));
      cam.position.set(0, span * 0.65, span * 0.85);
      orbit.target.set(0, 18, 0);
      orbit.update();
    } else {
      cam.position.set(105, 88, 125);
      orbit.target.set(0, 22, 0);
      orbit.update();
    }
  }, [viewMode, plates.length, printer.widthMm]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await useSlicerStore.getState().importFiles(e.dataTransfer.files);
    }
  };

  const activePlate = plates.find((p) => p.id === activePlateId);
  const selectedModel =
    activePlate?.models.find((m) => m.id === selectedModelId) ??
    plates.flatMap((p) => p.models).find((m) => m.id === selectedModelId) ??
    null;

  return (
    <div
      className="relative flex-1 h-full overflow-hidden bg-[#0c0f16]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDrop}
    >
      <div
        ref={containerRef}
        className={`w-full h-full ${
          activeTool === 'add-support' ||
          activeTool === 'delete-support' ||
          activeTool === 'add-hole' ||
          activeTool === 'paint-split'
            ? 'cursor-crosshair'
            : ''
        }`}
      />

      {/* Selection Status & Single/Multi Toggle (Top-Left) */}
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        <div className="flex rounded-lg bg-[#121622]/90 border border-slate-700/80 p-0.5 text-[11px] font-semibold backdrop-blur">
          <button
            onClick={() => useSlicerStore.getState().setSelectionMode('single')}
            className={`px-2 py-1 rounded-md transition cursor-pointer ${
              selectionMode === 'single'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Single
          </button>
          <button
            onClick={() => useSlicerStore.getState().setSelectionMode('multi')}
            className={`px-2 py-1 rounded-md transition cursor-pointer ${
              selectionMode === 'multi'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Multi-seleção através de várias placas (muda escala de todas as peças juntas)"
          >
            Multi
          </button>
        </div>

        {selectedModelIds.length > 1 ? (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-100 text-xs font-medium backdrop-blur shadow-sm shadow-amber-500/20">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            <span>
              <strong className="text-white">{selectedModelIds.length} peças</strong> selecionadas
              (Multi-Placas)
            </span>
            <button
              onClick={() => useSlicerStore.getState().selectModel(null)}
              title="Limpar seleção"
              className="ml-1 px-1.5 py-0.5 rounded bg-amber-950/60 hover:bg-amber-900 text-[10px] text-amber-200 cursor-pointer"
            >
              ×
            </button>
          </div>
        ) : selectedModel ? (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/60 text-sky-100 text-xs font-medium backdrop-blur shadow-sm shadow-sky-500/20">
            <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
            <span>
              Selecionado: <strong className="text-white">{selectedModel.name}</strong>
            </span>
            <button
              onClick={() => useSlicerStore.getState().selectModel(null)}
              title="Desselecionar modelo"
              className="ml-1 px-1.5 py-0.5 rounded bg-sky-950/60 hover:bg-sky-900 text-[10px] text-sky-300 cursor-pointer"
            >
              ×
            </button>
          </div>
        ) : (
          <div className="pointer-events-none flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#121622]/85 border border-slate-700/80 text-slate-400 text-xs backdrop-blur">
            <span className="w-2 h-2 rounded-full bg-slate-600" />
            <span>Nenhum modelo selecionado</span>
          </div>
        )}
      </div>

      {/* Mode Banner */}
      {activeTool === 'paint-split' && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-fuchsia-500/25 border border-fuchsia-400/60 text-fuchsia-100 text-xs font-medium backdrop-blur">
          Arraste sobre a peça para pintar • Shift+Clique em regiões para selecionar e unificar
        </div>
      )}
      {activeTool === 'add-hole' && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-violet-500/20 border border-violet-400/50 text-violet-200 text-xs font-medium backdrop-blur">
          Clique na superfície da peça para perfurar um furo de drenagem
        </div>
      )}
      {activeTool === 'add-support' && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-medium backdrop-blur">
          Clique na superfície do modelo para adicionar suporte manual
        </div>
      )}
      {activeTool === 'delete-support' && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-medium backdrop-blur">
          Clique em um suporte para removê-lo
        </div>
      )}
      {viewMode === 'overview' && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-200 text-xs font-medium backdrop-blur">
          Visão Geral Multi-Placas ({plates.length} mesas) • Clique em qualquer placa para editar
        </div>
      )}

      {/* Legend bottom-left */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 px-2.5 py-1.5 rounded-lg bg-[#121622]/85 border border-slate-800 text-[11px] text-slate-400 backdrop-blur">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-orange-500 inline-block" /> Ilha (Mínimo Local)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Tronco/Galho
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block" /> Conexão Cruzada
        </span>
        <span className="text-slate-500">• Shift+Clique em suportes para Fundir/Conectar</span>
      </div>

      {/* Drag & drop overlay */}
      {isDraggingFile && (
        <div className="absolute inset-0 bg-sky-500/15 border-2 border-dashed border-sky-400 flex items-center justify-center z-30 backdrop-blur-[2px]">
          <div className="px-6 py-4 rounded-xl bg-[#121622] border border-sky-500/40 text-sky-200 font-medium">
            Solte arquivos .STL ou .OBJ aqui para importar na placa atual
          </div>
        </div>
      )}
    </div>
  );
};
