import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { useSlicerStore } from '../store/useSlicerStore';
import { computeRotatedVerticalBounds } from '../engine/geometryUtils';
import { getPaintRegions, REGION_PALETTE } from '../engine/paintSplitEngine';
import { Vec3 } from '../types/slicer';
import {
  buildPlateModelsGroup,
  buildPlateSupportsGroup,
  SupportSection,
} from './viewport/buildPlateStage';
import { buildAssemblyStage } from './viewport/buildAssemblyStage';
import { ViewportOverlays } from './viewport/ViewportOverlays';
import { CameraSnapFace, ViewCubeGizmo } from './viewport/ViewCubeGizmo';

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
  const activeSupportSection = useSlicerStore((s) => s.activeSupportSection);
  const selectedPaintRegions = useSlicerStore((s) => s.selectedPaintRegions);
  const paintVersion = useSlicerStore((s) => s.paintVersion);
  const measurePoints = useSlicerStore((s) => s.measurePoints);
  const detectedIslands3D = useSlicerStore((s) => s.detectedIslands3D);
  const cameraFocusRequest = useSlicerStore((s) => s.cameraFocusRequest);
  const showOverhangHeatmap = useSlicerStore((s) => s.showOverhangHeatmap);
  const showBuildVolume = useSlicerStore((s) => s.showBuildVolume);
  const supportVisibility = useSlicerStore((s) => s.supportVisibility);
  const assemblyPreview = useSlicerStore((s) => s.assemblyPreview);
  const assemblyRotateX90 = useSlicerStore((s) => s.assemblyRotateX90);
  const xrayMode = useSlicerStore((s) => s.xrayMode);
  const clippingPercent = useSlicerStore((s) => s.clippingPercent);
  const clippingInverted = useSlicerStore((s) => s.clippingInverted);
  const overhangAngleDeg = useSlicerStore((s) => s.supportSettings.overhangAngleDeg);

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const transformRef = useRef<TransformControls | null>(null);
  const contentGroupRef = useRef<THREE.Group | null>(null);
  const modelsGroupRef = useRef<THREE.Group | null>(null);
  const supportsGroupRef = useRef<THREE.Group | null>(null);
  const supportNodeHelperRef = useRef<THREE.Object3D | null>(null);
  const clipPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const hideUnderPlateRef = useRef<THREE.Object3D[]>([]);
  const clipStencilsRef = useRef<THREE.Object3D[]>([]);
  const clipCapsRef = useRef<THREE.Object3D[]>([]);
  const viewCubeRef = useRef<HTMLDivElement | null>(null);
  const orbitTargetGoalRef = useRef<THREE.Vector3 | null>(null);
  const cameraPosGoalRef = useRef<THREE.Vector3 | null>(null);
  const pickablesRef = useRef<{
    models: THREE.Object3D[];
    supports: THREE.Object3D[];
    floors: THREE.Object3D[];
  }>({ models: [], supports: [], floors: [] });
  const activeModelMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const clipStateRef = useRef<{ y: number; inverted: boolean } | null>(null);
  const isHitVisible = (h: THREE.Intersection) => {
    const cs = clipStateRef.current;
    if (!cs) return true;
    return cs.inverted ? h.point.y >= cs.y - 0.05 : h.point.y <= cs.y + 0.05;
  };
  const dragDepthRef = useRef(0);

  // Initialize Three.js once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0f16');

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
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.localClippingEnabled = true;
    rendererRef.current = renderer;
    container.appendChild(renderer.domElement);

    // On-demand crisp 3D snapshot hook for WhatsApp PNG / PDF Quote Exporter (zero per-frame overhead!)
    (window as unknown as { __resinflowCaptureSnapshot?: () => string }).__resinflowCaptureSnapshot =
      () => {
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
      };

    // Studio lighting
    scene.add(new THREE.HemisphereLight('#cbd5e1', '#1e293b', 0.9));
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
    orbit.addEventListener('start', () => {
      // Cancel any ViewCube snap animation immediately if the user grabs the mouse
      cameraPosGoalRef.current = null;
    });
    orbitRef.current = orbit;

    const transform = new TransformControls(camera, renderer.domElement);
    transform.setSize(0.75);

    let dragStartPos: THREE.Vector3 | null = null;
    let siblingStarts: { mesh: THREE.Mesh; startPos: THREE.Vector3 }[] = [];

    transform.addEventListener('objectChange', () => {
      const obj = transform.object as THREE.Mesh | undefined;
      if (!obj) return;
      if (obj.userData?.kind === 'support-node') {
        const sid = obj.userData.supportId as string | undefined;
        const part = obj.userData.part as SupportSection | undefined;
        const isMini = Boolean(obj.userData.isMini);
        if (sid && part) {
          if (part === 'base' && !isMini) obj.position.y = 0;
          else if (obj.position.y < 0.15) obj.position.y = 0.15;
          useSlicerStore
            .getState()
            .moveSupportControlPoint(sid, part, [obj.position.x, obj.position.y, obj.position.z]);
        }
        return;
      }
      if (!obj.geometry) return;
      const { minY } = computeRotatedVerticalBounds(
        obj.geometry,
        [obj.rotation.x, obj.rotation.y, obj.rotation.z],
        [obj.scale.x, obj.scale.y, obj.scale.z]
      );
      if (obj.position.y < -minY) obj.position.y = -minY;

      // Live-move all other selected meshes on the active plate together while translating
      if (transform.mode === 'translate' && dragStartPos && siblingStarts.length > 0) {
        const dx = obj.position.x - dragStartPos.x;
        const dy = obj.position.y - dragStartPos.y;
        const dz = obj.position.z - dragStartPos.z;
        for (const sib of siblingStarts) {
          sib.mesh.position.set(sib.startPos.x + dx, sib.startPos.y + dy, sib.startPos.z + dz);
          const sibBounds = computeRotatedVerticalBounds(
            sib.mesh.geometry,
            [sib.mesh.rotation.x, sib.mesh.rotation.y, sib.mesh.rotation.z],
            [sib.mesh.scale.x, sib.mesh.scale.y, sib.mesh.scale.z]
          );
          if (sib.mesh.position.y < -sibBounds.minY) sib.mesh.position.y = -sibBounds.minY;
        }
      }
    });

    transform.addEventListener('dragging-changed', (event) => {
      orbit.enabled = !event.value;
      if (event.value && transform.object) {
        const obj = transform.object;
        const primaryId = obj.userData.modelId as string | undefined;
        dragStartPos = obj.position.clone();
        siblingStarts = [];
        const selIds = useSlicerStore.getState().selectedModelIds;
        if (primaryId && selIds.length > 1 && selIds.includes(primaryId)) {
          for (const sid of selIds) {
            if (sid === primaryId) continue;
            const sibMesh = activeModelMeshesRef.current.get(sid);
            if (sibMesh) {
              siblingStarts.push({ mesh: sibMesh, startPos: sibMesh.position.clone() });
            }
          }
        }
      } else if (!event.value && transform.object) {
        dragStartPos = null;
        siblingStarts = [];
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
    const modelsGroup = new THREE.Group();
    const supportsGroup = new THREE.Group();
    const supportNodeHelper = new THREE.Object3D();
    supportNodeHelper.userData = { kind: 'support-node' };
    scene.add(supportNodeHelper);
    supportNodeHelperRef.current = supportNodeHelper;
    contentGroup.add(modelsGroup, supportsGroup);
    scene.add(contentGroup);
    contentGroupRef.current = contentGroup;
    modelsGroupRef.current = modelsGroup;
    supportsGroupRef.current = supportsGroup;

    // Interactive 3D tool cursors (Precision Ghost Support Reticle, Delete Ring, Paint Brush)
    const ghostGroup = new THREE.Group();
    ghostGroup.visible = false;
    // Tiny true-to-scale contact dot (never blocks fine details when zoomed in!)
    const ghostTip = new THREE.Mesh(
      new THREE.SphereGeometry(1, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.65 })
    );
    // Hollow surface-aligned aim ring so the exact click point remains 100% visible
    const ghostAimRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.0, 24),
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    const ghostLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -10, 0),
    ]);
    const ghostLine = new THREE.Line(
      ghostLineGeo,
      new THREE.LineBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.55 })
    );
    const ghostBaseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.4, 20),
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
      })
    );
    ghostBaseRing.rotation.x = -Math.PI / 2;
    ghostGroup.add(ghostTip, ghostAimRing, ghostLine, ghostBaseRing);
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

    let downX = 0;
    let downY = 0;
    let isPaintingStroke = false;

    const getRaycaster = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const rc = new THREE.Raycaster();
      rc.setFromCamera(mouse, camera);
      return rc;
    };

    const onPointerMove = (e: PointerEvent) => {
      // NEVER run hover raycasting while orbiting/panning the camera (eliminates rotation stutter!)
      if (e.buttons !== 0 && !isPaintingStroke) {
        ghostGroup.visible = false;
        deleteRing.visible = false;
        paintBrushSphere.visible = false;
        return;
      }
      const state = useSlicerStore.getState();
      if (
        state.viewMode !== 'single' ||
        (state.activeTool !== 'add-support' &&
          state.activeTool !== 'add-micro-support' &&
          state.activeTool !== 'add-branch' &&
          state.activeTool !== 'delete-support' &&
          state.activeTool !== 'paint-split')
      ) {
        ghostGroup.visible = false;
        deleteRing.visible = false;
        paintBrushSphere.visible = false;
        return;
      }

      const raycaster = getRaycaster(e);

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
            if (mid) state.paintAtWorldPoint(mid, [hit.point.x, hit.point.y, hit.point.z]);
          }
        } else {
          paintBrushSphere.visible = false;
        }
        return;
      }

      paintBrushSphere.visible = false;

      if (
        state.activeTool === 'add-support' ||
        state.activeTool === 'add-micro-support' ||
        state.activeTool === 'add-branch'
      ) {
        deleteRing.visible = false;
        const hits = raycaster
          .intersectObjects(pickablesRef.current.models, false)
          .filter(isHitVisible);
        if (hits.length > 0) {
          const hit = hits[0];
          const pt = hit.point;
          const isMicro = state.activeTool === 'add-micro-support';
          const isBranch = state.activeTool === 'add-branch';
          const ghostColor = isBranch ? '#38bdf8' : isMicro ? '#a3e635' : '#34d399';
          const dotRadius = isMicro
            ? 0.08
            : Math.max(0.1, Math.min(0.2, (state.supportSettings.tipDiameterMm || 0.35) * 0.45));
          const ringRadius = isMicro ? 0.32 : Math.max(0.45, dotRadius * 2.8);

          (ghostTip.material as THREE.MeshBasicMaterial).color.set(ghostColor);
          (ghostAimRing.material as THREE.MeshBasicMaterial).color.set(ghostColor);
          (ghostLine.material as THREE.LineBasicMaterial).color.set(ghostColor);
          ghostGroup.visible = true;
          ghostTip.position.copy(pt);
          ghostTip.scale.setScalar(dotRadius);

          // Align hollow aim ring flat against the surface normal
          const normVec = hit.face
            ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
            : new THREE.Vector3(0, 1, 0);
          ghostAimRing.position.copy(pt).addScaledVector(normVec, 0.03);
          ghostAimRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normVec);
          ghostAimRing.scale.setScalar(ringRadius);

          if (isBranch) {
            const activePl = state.plates.find((p) => p.id === state.activePlateId);
            const hostSup = activePl?.supports.find((s) => s.id === state.selectedSupportIds[0]);
            const hostTrk = hostSup
              ? activePl?.trunks.find((t) => t.id === hostSup.trunkId)
              : undefined;
            const anchor = hostTrk
              ? new THREE.Vector3(...hostTrk.topPoint)
              : hostSup
              ? new THREE.Vector3(...hostSup.tipEndPoint)
              : new THREE.Vector3(pt.x, 0.1, pt.z);
            ghostLineGeo.setFromPoints([pt, anchor]);
            ghostBaseRing.visible = false;
          } else {
            ghostLineGeo.setFromPoints([
              pt,
              new THREE.Vector3(
                pt.x,
                isMicro ? Math.max(0.1, pt.y - 6) : 0.1,
                pt.z
              ),
            ]);
            ghostBaseRing.visible = !isMicro;
            ghostBaseRing.position.set(pt.x, 0.15, pt.z);
          }
        } else {
          ghostGroup.visible = false;
        }
      } else if (state.activeTool === 'delete-support') {
        ghostGroup.visible = false;
        const hits = raycaster
          .intersectObjects(pickablesRef.current.supports, false)
          .filter(isHitVisible);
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
        const hits = getRaycaster(e).intersectObjects(pickablesRef.current.models, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const mid = hit.object.userData.modelId as string;
          if (e.shiftKey && hit.faceIndex != null) {
            const arr = getPaintRegions(mid);
            if (arr && hit.faceIndex < arr.length) {
              state.toggleSelectPaintRegion(arr[hit.faceIndex]);
            }
            return;
          }
          isPaintingStroke = true;
          orbit.enabled = false;
          if (mid) state.paintAtWorldPoint(mid, [hit.point.x, hit.point.y, hit.point.z]);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isPaintingStroke) {
        isPaintingStroke = false;
        orbit.enabled = true;
        return;
      }
      if (e.button !== 0 || Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;

      const raycaster = getRaycaster(e);
      const state = useSlicerStore.getState();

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

      // ZBrush-style Local Orbit Pivot: every left-click on a model or support sets the mouse orbit pivot
      // smoothly to that exact 3D point so you can inspect tiny details without losing focus!
      if (!state.assemblyPreview) {
        const pivotHits = raycaster
          .intersectObjects(
            [...pickablesRef.current.models, ...pickablesRef.current.supports],
            false
          )
          .filter(isHitVisible);
        if (pivotHits.length > 0) {
          cameraPosGoalRef.current = null;
          orbitTargetGoalRef.current = pivotHits[0].point.clone();
        }
      }

      if (state.activeTool === 'block-support') {
        const hits = raycaster
          .intersectObjects(pickablesRef.current.models, false)
          .filter(isHitVisible);
        if (hits.length > 0) {
          const hit = hits[0];
          const modelId = hit.object.userData.modelId as string;
          if (e.shiftKey) {
            state.clearSupportBlockerZones(modelId);
          } else {
            const localPt = hit.object.worldToLocal(hit.point.clone());
            state.addSupportBlockerZone(modelId, [localPt.x, localPt.y, localPt.z], 5.5);
          }
        }
        return;
      }

      if (state.activeTool === 'lay-flat') {
        const hits = raycaster
          .intersectObjects(pickablesRef.current.models, false)
          .filter(isHitVisible);
        if (hits.length > 0 && hits[0].face) {
          const hit = hits[0];
          const face = hit.face!;
          const modelId = hit.object.userData.modelId as string;
          const normVec = face.normal
            .clone()
            .transformDirection(hit.object.matrixWorld)
            .normalize();
          state.layModelFlatOnFace(modelId, [normVec.x, normVec.y, normVec.z]);
        }
        return;
      }

      if (state.activeTool === 'measure') {
        const hits = raycaster
          .intersectObjects(pickablesRef.current.models, false)
          .filter(isHitVisible);
        if (hits.length > 0) {
          const p = hits[0].point;
          state.addMeasurePoint([p.x, p.y, p.z]);
        }
        return;
      }

      if (
        state.activeTool === 'add-hole' ||
        state.activeTool === 'add-support' ||
        state.activeTool === 'add-micro-support' ||
        state.activeTool === 'add-branch'
      ) {
        const hits = raycaster
          .intersectObjects(pickablesRef.current.models, false)
          .filter(isHitVisible);
        if (hits.length > 0) {
          const hit = hits[0];
          const modelId = hit.object.userData.modelId as string;
          const pt: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
          const normVec = hit.face
            ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
            : new THREE.Vector3(0, -1, 0);
          if (state.activeTool === 'add-hole') {
            state.addDrainHoleAt(modelId, pt, [normVec.x, normVec.y, normVec.z]);
          } else if (state.activeTool === 'add-branch') {
            state.addBranchToSelectedSupport(modelId, pt, [normVec.x, normVec.y, normVec.z]);
          } else if (state.activeTool === 'add-micro-support') {
            state.addManualMicroSupportAt(modelId, pt, [normVec.x, normVec.y, normVec.z]);
          } else {
            state.addManualSupportAt(modelId, pt, [normVec.x, normVec.y, normVec.z]);
          }
        }
        return;
      }

      const resolveSupportHit = (
        hit: THREE.Intersection
      ): { supportId: string; part?: SupportSection } | null => {
        const ud = hit.object.userData;
        if (ud?.kind === 'support-instanced' && hit.instanceId !== undefined) {
          const sid = (ud.instanceSupportIds as string[] | undefined)?.[hit.instanceId];
          const part = (ud.instanceSupportParts as SupportSection[] | undefined)?.[hit.instanceId];
          return sid ? { supportId: sid, part } : null;
        }
        const sid = ud?.supportId as string | undefined;
        return sid ? { supportId: sid } : null;
      };

      if (state.activeTool === 'delete-support') {
        const hits = raycaster
          .intersectObjects(pickablesRef.current.supports, false)
          .filter(isHitVisible);
        for (const h of hits) {
          const resolved = resolveSupportHit(h);
          if (resolved) {
            state.deleteSupportById(resolved.supportId);
            break;
          }
        }
        return;
      }

      const supHits = raycaster
        .intersectObjects(pickablesRef.current.supports, false)
        .filter(isHitVisible);
      for (const h of supHits) {
        const resolved = resolveSupportHit(h);
        if (resolved) {
          state.toggleSelectSupport(resolved.supportId, e.shiftKey || e.ctrlKey, resolved.part);
          return;
        }
      }

      const modHits = raycaster.intersectObjects(pickablesRef.current.models, false);
      if (modHits.length > 0) {
        const mid = modHits[0].object.userData.modelId as string | undefined;
        if (mid) {
          state.selectModel(mid, e.shiftKey || e.ctrlKey);
          state.clearSupportSelection();
          return;
        }
      }

      state.selectModel(null);
      state.clearSupportSelection();
    };

    // Mouse-wheel live thickness editing for the active section (Ponta / Ramo / Tronco / Base)
    // whenever 1+ supports are selected — intercepts before OrbitControls zoom!
    const onWheel = (e: WheelEvent) => {
      const state = useSlicerStore.getState();
      if (state.selectedSupportIds.length > 0 && state.viewMode === 'single' && !state.assemblyPreview) {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY < 0 ? 1 : -1;
        state.adjustSelectedSupportSectionRadius(delta);
      }
    };

    renderer.domElement.addEventListener('wheel', onWheel, { capture: true, passive: false });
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
    let lastShowPlate: boolean | null = null;
    const animate = () => {
      animId = requestAnimationFrame(animate);

      // Smoothly interpolate orbit target (ZBrush click-pivot or ViewCube center-lock)
      if (orbitTargetGoalRef.current) {
        orbit.target.lerp(orbitTargetGoalRef.current, 0.22);
        if (orbit.target.distanceToSquared(orbitTargetGoalRef.current) < 0.0025) {
          orbit.target.copy(orbitTargetGoalRef.current);
          orbitTargetGoalRef.current = null;
        }
      }
      if (cameraPosGoalRef.current) {
        camera.position.lerp(cameraPosGoalRef.current, 0.22);
        if (camera.position.distanceToSquared(cameraPosGoalRef.current) < 0.01) {
          camera.position.copy(cameraPosGoalRef.current);
          cameraPosGoalRef.current = null;
        }
      }

      orbit.update();

      // Sync ChiTuBox-style 3D ViewCube CSS matrix directly in RAF (0.005ms, zero React re-renders!)
      const cubeEl = viewCubeRef.current;
      if (cubeEl) {
        const e = camera.matrixWorldInverse.elements;
        cubeEl.style.transform = `matrix3d(${e[0]},${-e[1]},${e[2]},0,${-e[4]},${e[5]},${-e[6]},0,${e[8]},${-e[9]},${e[10]},0,0,0,0,1)`;
      }

      // Auto-hide build plate floor, grid & raft when looking from below (cached flat array, zero traverse!)
      const showPlateFromAbove = camera.position.y >= 1.0;
      if (showPlateFromAbove !== lastShowPlate) {
        lastShowPlate = showPlateFromAbove;
        for (const obj of hideUnderPlateRef.current) {
          obj.visible = showPlateFromAbove;
        }
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      delete (window as unknown as { __resinflowCaptureSnapshot?: () => string })
        .__resinflowCaptureSnapshot;
      cancelAnimationFrame(animId);
      ro.disconnect();
      renderer.domElement.removeEventListener('wheel', onWheel, { capture: true });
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

  // Helper to cleanly dispose a Three.js sub-group without leaking VRAM
  const clearSubGroup = (grp: THREE.Group) => {
    const disposedMats = new Set<THREE.Material>();
    grp.traverse((obj) => {
      const m = obj as THREE.Mesh | THREE.Line | THREE.LineSegments;
      if (m.geometry && !m.userData?.sharedGeometry) {
        m.geometry.dispose();
      }
      if (m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (!disposedMats.has(mat)) {
            disposedMats.add(mat);
            mat.dispose();
          }
        }
      }
    });
    while (grp.children.length > 0) {
      grp.remove(grp.children[0]);
    }
  };

  // Memoized signature for models ONLY — prevents 500k-tri model rebuilds when selecting/resizing supports!
  const modelsSignature = useMemo(() => {
    const targetPlates =
      viewMode === 'overview' ? plates : plates.filter((p) => p.id === activePlateId);
    return targetPlates
      .map((p) =>
        `${p.id}:${p.models
          .map(
            (m) =>
              `${m.id}|${m.geometryId}|${m.position.join(',')}|${m.rotation.join(',')}|${m.scale.join(
                ','
              )}|${m.hollow.enabled}|${m.blockedZones?.length ?? 0}`
          )
          .join(';')}`
      )
      .join('||');
  }, [plates, activePlateId, viewMode]);

  // 1. Rebuild MODELS & BUILD PLATE only when models/printer/heatmap/paint/xray change (NEVER on slider drag or support wheel edit!)
  useEffect(() => {
    const modelsGrp = modelsGroupRef.current;
    const transform = transformRef.current;
    if (!modelsGrp || !transform) return;

    transform.detach();
    clearSubGroup(modelsGrp);

    const allModels: THREE.Object3D[] = [];
    const allFloors: THREE.Object3D[] = [];
    activeModelMeshesRef.current.clear();

    if (assemblyPreview) {
      modelsGrp.add(buildAssemblyStage(plates, assemblyRotateX90));
      pickablesRef.current = { models: [], supports: [], floors: [] };
      clipStencilsRef.current = [];
      clipCapsRef.current = [];
      return;
    }

    const platesToRender =
      viewMode === 'overview' ? plates : plates.filter((p) => p.id === activePlateId);
    const gap = printer.widthMm + 28;
    const totalW = (platesToRender.length - 1) * gap;

    platesToRender.forEach((plate, idx) => {
      const offsetX = viewMode === 'overview' ? idx * gap - totalW / 2 : 0;
      const isActive = plate.id === activePlateId;
      const built = buildPlateModelsGroup(
        plate,
        printer,
        offsetX,
        isActive,
        showBuildVolume,
        showOverhangHeatmap,
        overhangAngleDeg,
        selectedModelIds,
        selectedPaintRegions,
        xrayMode,
        clipPlaneRef.current
      );
      modelsGrp.add(built.group);
      allModels.push(...built.pickableModels);
      allFloors.push(built.pickablePlateFloor);
      if (isActive) activeModelMeshesRef.current = built.modelMeshes;
    });

    pickablesRef.current.models = allModels;
    pickablesRef.current.floors = allFloors;

    // Cache stencil/cap/under-plate references once per model rebuild
    const stencils: THREE.Object3D[] = [];
    const caps: THREE.Object3D[] = [];
    const underHideList: THREE.Object3D[] = [];
    const camAbove = (cameraRef.current?.position.y ?? 10) >= 1.0;
    modelsGrp.traverse((obj) => {
      const k = obj.userData?.kind;
      if (k === 'clip-stencil') stencils.push(obj);
      else if (k === 'clip-cap') caps.push(obj);
      else if (k === 'plate-floor' || k === 'plate-grid') {
        obj.visible = camAbove;
        underHideList.push(obj);
      }
    });
    // Also preserve any existing support-raft objects in hideUnderPlateRef
    supportsGroupRef.current?.traverse((obj) => {
      if (obj.userData?.kind === 'support-raft') {
        obj.visible = camAbove;
        underHideList.push(obj);
      }
    });
    clipStencilsRef.current = stencils;
    clipCapsRef.current = caps;
    hideUnderPlateRef.current = underHideList;

    // Re-apply current clipping visibility immediately after model rebuild
    const isClipActive = clippingInverted ? clippingPercent > 0 : clippingPercent < 100;
    const cutY = clipStateRef.current?.y ?? 0;
    for (const sObj of stencils) sObj.visible = isClipActive;
    for (const cObj of caps) {
      cObj.position.y = cutY;
      cObj.visible = isClipActive && !xrayMode;
    }

    // 3D Distance Ruler visual markers (A / B spheres + glowing cyan line)
    if (measurePoints.length > 0) {
      const mGroup = new THREE.Group();
      const sphereMat = new THREE.MeshBasicMaterial({ color: '#facc15', depthTest: false });
      for (const pt of measurePoints) {
        const marker = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 10), sphereMat);
        marker.position.set(pt[0], pt[1], pt[2]);
        marker.renderOrder = 20;
        mGroup.add(marker);
      }
      if (measurePoints.length === 2) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(...measurePoints[0]),
          new THREE.Vector3(...measurePoints[1]),
        ]);
        const lineMat = new THREE.LineBasicMaterial({ color: '#38bdf8', depthTest: false });
        const line = new THREE.Line(lineGeo, lineMat);
        line.renderOrder = 19;
        mGroup.add(line);
      }
      modelsGrp.add(mGroup);
    }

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

    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    modelsSignature,
    activePlateId,
    printer,
    viewMode,
    activeTool,
    selectedModelId,
    selectedModelIds,
    selectedPaintRegions,
    paintVersion,
    measurePoints,
    showOverhangHeatmap,
    showBuildVolume,
    assemblyPreview,
    assemblyRotateX90,
    xrayMode,
    overhangAngleDeg,
  ]);

  // 2. Rebuild SUPPORTS ONLY (< 1ms via 3 GPU InstancedMeshes — NEVER touches 500k-tri models!)
  useEffect(() => {
    const supportsGrp = supportsGroupRef.current;
    if (!supportsGrp) return;
    clearSubGroup(supportsGrp);

    if (assemblyPreview) {
      pickablesRef.current.supports = [];
      return;
    }

    const platesToRender =
      viewMode === 'overview' ? plates : plates.filter((p) => p.id === activePlateId);
    const gap = printer.widthMm + 28;
    const totalW = (platesToRender.length - 1) * gap;
    const allSupports: THREE.Object3D[] = [];

    platesToRender.forEach((plate, idx) => {
      const offsetX = viewMode === 'overview' ? idx * gap - totalW / 2 : 0;
      const isActive = plate.id === activePlateId;
      const built = buildPlateSupportsGroup(
        plate,
        offsetX,
        isActive ? selectedSupportIds : [],
        activeSupportSection,
        clipPlaneRef.current,
        supportVisibility
      );
      supportsGrp.add(built.group);
      allSupports.push(...built.pickableSupports);
    });

    pickablesRef.current.supports = allSupports;

    // Render glowing 3D Island Scanner beacons (ORA IslandScan style) for any unsupported islands
    if (detectedIslands3D.length > 0 && viewMode === 'single') {
      const islGroup = new THREE.Group();
      const pinMat = new THREE.MeshBasicMaterial({
        color: '#ff2a85',
        depthTest: false,
        transparent: true,
        opacity: 0.92,
      });
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#facc15',
        depthTest: false,
        wireframe: true,
      });
      const pinGeo = new THREE.SphereGeometry(0.42, 10, 8);
      const ringGeo = new THREE.SphereGeometry(0.85, 10, 8);
      for (const isl of detectedIslands3D) {
        const dot = new THREE.Mesh(pinGeo, pinMat);
        dot.position.set(isl.point[0], isl.point[1], isl.point[2]);
        dot.renderOrder = 22;
        dot.userData = { sharedGeometry: true };
        const halo = new THREE.Mesh(ringGeo, ringMat);
        halo.position.set(isl.point[0], isl.point[1], isl.point[2]);
        halo.renderOrder = 21;
        halo.userData = { sharedGeometry: true };
        islGroup.add(dot, halo);
      }
      supportsGrp.add(islGroup);
    }

    // Sync support-raft into hideUnderPlateRef cleanly
    const camAbove = (cameraRef.current?.position.y ?? 10) >= 1.0;
    const nextUnder = hideUnderPlateRef.current.filter((o) => o.userData?.kind !== 'support-raft');
    supportsGrp.traverse((obj) => {
      if (obj.userData?.kind === 'support-raft') {
        obj.visible = camAbove;
        nextUnder.push(obj);
      }
    });
    hideUnderPlateRef.current = nextUnder;
  }, [
    plates,
    activePlateId,
    printer.widthMm,
    viewMode,
    selectedSupportIds,
    activeSupportSection,
    supportVisibility,
    detectedIslands3D,
    assemblyPreview,
  ]);

  // Smoothly fly camera + ZBrush pivot to a requested 3D island point!
  useEffect(() => {
    if (!cameraFocusRequest) return;
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    if (!cam || !orbit) return;
    const pt = new THREE.Vector3(...cameraFocusRequest.point);
    const curDir = cam.position.clone().sub(orbit.target);
    if (curDir.lengthSq() < 1) curDir.set(0.6, -0.4, 0.8);
    curDir.normalize();
    // Approach close (~26mm) slightly from below so the floating island is immediately visible!
    if (curDir.y > 0.15) curDir.y = -0.35;
    curDir.normalize();
    orbitTargetGoalRef.current = pt;
    cameraPosGoalRef.current = pt.clone().addScaledVector(curDir, 26);
  }, [cameraFocusRequest]);

  // 2b. Attach 3D Move Gizmo directly to the selected support's active node (Ponta / Ramo / Tronco / Base)!
  useEffect(() => {
    const transform = transformRef.current;
    const nodeHelper = supportNodeHelperRef.current;
    if (!transform || !nodeHelper) return;

    if (
      viewMode === 'single' &&
      !assemblyPreview &&
      selectedSupportIds.length === 1 &&
      activeTool === 'move'
    ) {
      const activePl = plates.find((p) => p.id === activePlateId);
      const sup = activePl?.supports.find((s) => s.id === selectedSupportIds[0]);
      if (sup) {
        const trk = activePl?.trunks.find((t) => t.id === sup.trunkId);
        const isMini = Boolean(sup.isMiniSupport || sup.trunkId === 'mini');
        let targetPos: Vec3 = sup.tipEndPoint;
        if (activeSupportSection === 'tip') targetPos = sup.contactPoint;
        else if (activeSupportSection === 'branch') targetPos = sup.tipEndPoint;
        else if ((activeSupportSection === 'base' || activeSupportSection === 'trunk') && isMini && sup.miniAnchorPoint)
          targetPos = sup.miniAnchorPoint;
        else if (activeSupportSection === 'trunk' && trk) targetPos = trk.topPoint;
        else if (activeSupportSection === 'base' && trk) targetPos = trk.basePoint;

        nodeHelper.userData = {
          kind: 'support-node',
          supportId: sup.id,
          part: activeSupportSection,
          isMini,
        };
        if (!transform.dragging) {
          nodeHelper.position.set(targetPos[0], targetPos[1], targetPos[2]);
        }
        transform.setMode('translate');
        transform.attach(nodeHelper);
        return;
      }
    }

    if (transform.object === nodeHelper) {
      transform.detach();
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
    }
  }, [
    plates,
    activePlateId,
    viewMode,
    assemblyPreview,
    selectedSupportIds,
    activeSupportSection,
    activeTool,
    selectedModelId,
  ]);

  // 3. ZERO-REBUILD 120 FPS Clipping Plane Update when dragging CAMADA slider!
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    const isClipActive =
      !assemblyPreview && (clippingInverted ? clippingPercent > 0 : clippingPercent < 100);
    renderer.localClippingEnabled = isClipActive;

    if (!isClipActive) {
      clipStateRef.current = null;
      for (const sObj of clipStencilsRef.current) sObj.visible = false;
      for (const cObj of clipCapsRef.current) cObj.visible = false;
      return;
    }

    const platesToRender =
      viewMode === 'overview' ? plates : plates.filter((p) => p.id === activePlateId);
    let maxModelY = 40;
    for (const pl of platesToRender) {
      for (const m of pl.models) {
        const topY = m.position[1] + (m.baseSize[1] * Math.abs(m.scale[1])) / 2;
        if (topY > maxModelY) maxModelY = topY;
      }
    }
    const cutY = (clippingPercent / 100) * (maxModelY + 2);
    const plane = clipPlaneRef.current;
    if (clippingInverted) {
      plane.normal.set(0, 1, 0);
      plane.constant = -cutY;
    } else {
      plane.normal.set(0, -1, 0);
      plane.constant = cutY;
    }
    clipStateRef.current = { y: cutY, inverted: clippingInverted };

    for (const sObj of clipStencilsRef.current) sObj.visible = true;
    for (const cObj of clipCapsRef.current) {
      cObj.position.y = cutY;
      cObj.visible = !xrayMode;
    }
  }, [clippingPercent, clippingInverted, xrayMode, assemblyPreview, modelsSignature, activePlateId, viewMode]);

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

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types || []).includes('Files');

  const handleDragEnter = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const droppedFiles = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (droppedFiles.length > 0) {
      await useSlicerStore.getState().importFiles(droppedFiles);
    }
  };

  const activePlate = plates.find((p) => p.id === activePlateId);
  const selectedModel =
    activePlate?.models.find((m) => m.id === selectedModelId) ??
    plates.flatMap((p) => p.models).find((m) => m.id === selectedModelId) ??
    null;

  // Computes the 3D center & comfortable framing distance of the selected piece (or active plate area)
  // so the ViewCube Gizmo ALWAYS stays locked to the center of the piece!
  const getPieceCenterAndDist = (): { center: THREE.Vector3; dist: number } => {
    const box = new THREE.Box3();
    const selMesh = selectedModelId ? activeModelMeshesRef.current.get(selectedModelId) : undefined;
    if (selMesh) {
      box.setFromObject(selMesh);
    } else if (activeModelMeshesRef.current.size > 0) {
      activeModelMeshesRef.current.forEach((m) => box.expandByObject(m));
    }
    if (!box.isEmpty()) {
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const radius = Math.max(12, size.length() * 0.5);
      return { center, dist: Math.max(45, radius * 2.55) };
    }
    return { center: new THREE.Vector3(0, 20, 0), dist: 140 };
  };

  const handleSnapFace = (face: CameraSnapFace) => {
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    if (!cam || !orbit) return;
    const { center, dist } = getPieceCenterAndDist();
    const dir = new THREE.Vector3();
    if (face === 'front') dir.set(0, 0, 1);
    else if (face === 'back') dir.set(0, 0, -1);
    else if (face === 'right') dir.set(1, 0, 0);
    else if (face === 'left') dir.set(-1, 0, 0);
    else if (face === 'top') dir.set(0, 1, 0.001);
    else if (face === 'bottom') dir.set(0, -1, 0.001);
    else dir.set(0.68, 0.56, 0.78); // 'iso' 3/4 view
    dir.normalize();
    orbitTargetGoalRef.current = center;
    cameraPosGoalRef.current = center.clone().addScaledVector(dir, dist);
  };

  const handleDragOrbitCenter = (dx: number, dy: number) => {
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    if (!cam || !orbit) return;
    const { center } = getPieceCenterAndDist();
    // Lock ViewCube drag strictly around the piece center!
    orbitTargetGoalRef.current = null;
    cameraPosGoalRef.current = null;
    orbit.target.copy(center);

    const offset = cam.position.clone().sub(center);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta -= dx * 0.012;
    spherical.phi = Math.max(0.05, Math.min(Math.PI - 0.05, spherical.phi - dy * 0.012));
    offset.setFromSpherical(spherical);
    cam.position.copy(center).add(offset);
    cam.lookAt(center);
    orbit.update();
  };

  return (
    <div
      className="relative flex-1 h-full overflow-hidden bg-[#0c0f16]"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div
        ref={containerRef}
        className={`w-full h-full ${
          activeTool === 'add-support' ||
          activeTool === 'add-micro-support' ||
          activeTool === 'add-branch' ||
          activeTool === 'delete-support' ||
          activeTool === 'add-hole' ||
          activeTool === 'paint-split' ||
          activeTool === 'measure'
            ? 'cursor-crosshair'
            : ''
        }`}
      />
      {!assemblyPreview && (
        <ViewCubeGizmo
          cubeRef={viewCubeRef}
          onSnapFace={handleSnapFace}
          onDragOrbitCenter={handleDragOrbitCenter}
        />
      )}
      <ViewportOverlays
        selectionMode={selectionMode}
        selectedModel={selectedModel}
        selectedModelIds={selectedModelIds}
        activeTool={activeTool}
        viewMode={viewMode}
        platesCount={plates.length}
        isDraggingFile={isDraggingFile}
      />
    </div>
  );
};
