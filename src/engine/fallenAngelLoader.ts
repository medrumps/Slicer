import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  ModelInstance,
  Plate,
  PRINTER_PRESETS,
  SupportSettings,
  Vec3,
} from '../types/slicer';
import {
  computeCenterYForBottom,
  normalizeGeometry,
  registerGeometry,
} from './geometryUtils';
import { hollowAndDrillGeometry } from './hollowEngine';
import { generateSmartSupportsForPlate } from './supportEngine';
import { findOptimalOrientation } from './orientEngine';
import { packModelsAcrossPlates } from './nestingEngine';

interface FallenAngelPartSpec {
  file: string;
  label: string;
  plateIndex: number; // 0..4
  posX: number;
  posZ: number;
  rotation: Vec3; // radians (Three.js Y-up)
  lockRotation?: boolean; // when true, preserves exact sculpted face-up / back-down tilt
  color: string;
  wallMm: number;
}

const PLATE_NAMES = [
  'Placa 1 — Base Saia',
  'Placa 2 — Corpo & Torso',
  'Placa 3 — Asa Esq + Braço',
  'Placa 4 — Asa Dir + Braço',
  'Placa 5 — Asas Inferiores',
];

/**
 * Optimal 5-plate packing for all 9 Creality LD-002H split parts of Fallen Angel (250mm).
 * Every single part is positioned and oriented strictly inside 130 × 82 × 160 mm!
 */
const FALLEN_ANGEL_PARTS: FallenAngelPartSpec[] = [
  {
    file: '01b_Body_Lower_Skirt_Base.stl',
    label: '01b Saia Base',
    plateIndex: 0,
    posX: 0,
    posZ: 0,
    // Rotate +90° X so 100.5mm depth becomes height (100.5mm) and 55mm height becomes depth (55mm <= 82mm!)
    rotation: [Math.PI / 2, 0, 0],
    color: '#60a5fa',
    wallMm: 2.0,
  },
  {
    file: '01a_Body_Lower_Skirt_Top.stl',
    label: '01a Saia Topo',
    plateIndex: 1,
    posX: -30,
    posZ: 0,
    rotation: [0, 0, 0],
    color: '#38bdf8',
    wallMm: 2.0,
  },
  {
    file: '02a_Body_Upper_Torso_Core.stl',
    label: '02a Torso Core',
    plateIndex: 1,
    posX: 29,
    posZ: 0,
    // Sculpted head looks downward inside the hood, so tilt backward -62° to point face, chin & hood brow cleanly UPWARD!
    // packModelsAcrossPlates automatically yaws 90° so the ~122mm tilted length fits along the 130mm X-axis (width 47mm <= 82mm)!
    rotation: [(-62 * Math.PI) / 180, 0, 0],
    lockRotation: true,
    color: '#818cf8',
    wallMm: 2.0,
  },
  {
    file: '04a_Wing_Left_Upper_LD002H.stl',
    label: '04a Asa Esq Sup',
    plateIndex: 2,
    posX: -18,
    posZ: 0,
    rotation: [0, 0, 0],
    color: '#34d399',
    wallMm: 1.8,
  },
  {
    file: '02b_Arm_Left.stl',
    label: '02b Braço Esq',
    plateIndex: 2,
    posX: 43,
    posZ: 0,
    rotation: [0, Math.PI / 2, 0], // 26.8mm wide x 58mm deep -> fits beside upper wing!
    color: '#a78bfa',
    wallMm: 1.4,
  },
  {
    file: '04c_Wing_Right_Upper_LD002H.stl',
    label: '04c Asa Dir Sup',
    plateIndex: 3,
    posX: -18,
    posZ: 0,
    rotation: [0, 0, 0],
    color: '#2dd4bf',
    wallMm: 1.8,
  },
  {
    file: '02c_Arm_Right.stl',
    label: '02c Braço Dir',
    plateIndex: 3,
    posX: 43,
    posZ: 0,
    rotation: [0, Math.PI / 2, 0],
    color: '#f472b6',
    wallMm: 1.4,
  },
  {
    file: '04b_Wing_Left_Lower_LD002H.stl',
    label: '04b Asa Esq Inf',
    plateIndex: 4,
    posX: -30,
    posZ: 0,
    rotation: [0, 0, 0],
    color: '#38bdf8',
    wallMm: 1.6,
  },
  {
    file: '04d_Wing_Right_Lower_LD002H.stl',
    label: '04d Asa Dir Inf',
    plateIndex: 4,
    posX: 30,
    posZ: 0,
    rotation: [0, 0, 0],
    color: '#60a5fa',
    wallMm: 1.6,
  },
];

let faUid = 1;
const nextFaId = (p: string) => `${p}_fa_${Date.now().toString(36)}_${faUid++}`;

export async function buildFallenAngelProject(
  supportSettings: SupportSettings,
  onProgress: (msg: string) => void
): Promise<{ plates: Plate[]; hollowedCount: number; totalSupports: number }> {
  const loader = new STLLoader();
  const ld002h = PRINTER_PRESETS[0];
  const allPreparedModels: ModelInstance[] = [];
  let hollowedCount = 0;

  for (let i = 0; i < FALLEN_ANGEL_PARTS.length; i++) {
    const spec = FALLEN_ANGEL_PARTS[i];
    onProgress(`Importando e vazando (${i + 1}/${FALLEN_ANGEL_PARTS.length}): ${spec.label}...`);
    await new Promise((r) => setTimeout(r, 15));

    const resp = await fetch(`/local-fallen-angel/${encodeURIComponent(spec.file)}`);
    if (!resp.ok) {
      throw new Error(`Falha ao carregar ${spec.file} (HTTP ${resp.status})`);
    }
    const buf = await resp.arrayBuffer();
    const rawGeo = loader.parse(buf);
    // Standard ZBrush/3D-printing Z-up -> Three.js Y-up
    rawGeo.rotateX(-Math.PI / 2);

    const norm = normalizeGeometry(rawGeo);
    const origGeoId = nextFaId('geo_orig');
    registerGeometry(origGeoId, norm.geometry);

    let activeGeoId = origGeoId;
    let activeVol = norm.volumeMm3;
    let hollowState = {
      enabled: false,
      wallThicknessMm: spec.wallMm,
      quality: 'fast' as const,
      savedVolumeMm3: 0,
      savingsPercent: 0,
    };

    let hollowRes = hollowAndDrillGeometry(norm.geometry, spec.wallMm, 'fast', []);
    let usedWall = spec.wallMm;
    if (!hollowRes.hollowed && spec.wallMm > 1.1) {
      usedWall = 1.1;
      hollowRes = hollowAndDrillGeometry(norm.geometry, usedWall, 'fast', []);
    }

    if (hollowRes.hollowed) {
      hollowedCount++;
      activeGeoId = nextFaId('geo_hol');
      registerGeometry(activeGeoId, hollowRes.geometry);
      activeVol = hollowRes.volumeMm3;
      const saved = Math.max(0, norm.volumeMm3 - hollowRes.volumeMm3);
      hollowState = {
        enabled: true,
        wallThicknessMm: usedWall,
        quality: 'fast',
        savedVolumeMm3: saved,
        savingsPercent: norm.volumeMm3 > 0 ? (saved / norm.volumeMm3) * 100 : 0,
      };
    }

    const liftMm = supportSettings.zLiftMm || 5.0;

    // Build draft model and run Pro Auto-Orientation with strict LD-002H bounds & auto-yaw
    const draftModel: ModelInstance = {
      id: nextFaId('mdl'),
      name: spec.label,
      geometryId: activeGeoId,
      originalGeometryId: origGeoId,
      position: [0, 50, 0],
      rotation: spec.rotation,
      scale: [1, 1, 1],
      baseVolumeMm3: activeVol,
      originalVolumeMm3: norm.volumeMm3,
      baseSize: norm.size,
      color: spec.color,
      hollow: hollowState,
      drainHoles: [],
    };

    const optOrient = spec.lockRotation
      ? null
      : findOptimalOrientation(draftModel, supportSettings.overhangAngleDeg, ld002h);
    const finalRot: Vec3 = optOrient ? optOrient.rotation : spec.rotation;
    const centerY = computeCenterYForBottom(activeGeoId, finalRot, [1, 1, 1], liftMm);

    allPreparedModels.push({
      ...draftModel,
      rotation: finalRot,
      position: [0, centerY, 0],
    });
  }

  // Strictly pack all 9 models across as many LD-002H plates as needed so NOTHING overflows 130 × 82 mm!
  const packedPlatesModels = packModelsAcrossPlates(allPreparedModels, ld002h, 4.5);

  const plates: Plate[] = [];
  let totalSupports = 0;

  for (let pIdx = 0; pIdx < packedPlatesModels.length; pIdx++) {
    const models = packedPlatesModels[pIdx];
    const plateLabel =
      models.length === 1
        ? `Placa ${pIdx + 1} — ${models[0].name}`
        : `Placa ${pIdx + 1} (${models.length} peças)`;

    onProgress(`Gerando suportes na ${plateLabel} (${pIdx + 1}/${packedPlatesModels.length})...`);
    await new Promise((r) => setTimeout(r, 15));

    const sup = generateSmartSupportsForPlate(models, supportSettings);
    totalSupports += sup.stats.totalSupports;

    plates.push({
      id: nextFaId('plate'),
      name: plateLabel,
      models,
      supports: sup.supports,
      trunks: sup.trunks,
      braces: sup.braces,
      unifiedRaft: supportSettings.enableUnifiedRaft,
      raftThicknessMm: supportSettings.raftThicknessMm,
      supportStats: sup.stats,
    });
  }

  return { plates, hollowedCount, totalSupports };
}
