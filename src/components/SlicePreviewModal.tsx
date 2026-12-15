import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  X,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Download,
  Cpu,
  Layers,
  Clock,
  Droplets,
  Sparkles,
  Eraser,
  Package,
  CircleDot,
} from 'lucide-react';
import { useSlicerStore } from '../store/useSlicerStore';
import { calculatePlateMetrics, formatDuration } from '../engine/metrics';
import {
  PreviewSliceResult,
  slicePlateForPreview,
  slicePlateToCTB,
  slicePlateToGOO,
} from '../engine/gpuSlicer';
import { downloadCTBFile, shouldSwapCtbPortraitLcd } from '../engine/ctbExporter';
import {
  computeModelWorldBounds,
  getPlateOutOfBoundsViolations,
} from '../engine/nestingEngine';
import { getGeometry } from '../engine/geometryUtils';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const SlicePreviewModal: React.FC<Props> = ({ open, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const plates = useSlicerStore((s) => s.plates);
  const activePlateId = useSlicerStore((s) => s.activePlateId);
  const printer = useSlicerStore((s) => s.printer);
  const printSettings = useSlicerStore((s) => s.printSettings);
  const updatePrintSettings = useSlicerStore((s) => s.updatePrintSettings);
  const addSupportsAtWorldPoints = useSlicerStore((s) => s.addSupportsAtWorldPoints);
  const addDrainHoleAt = useSlicerStore((s) => s.addDrainHoleAt);
  const autoArrangeActivePlate = useSlicerStore((s) => s.autoArrangeActivePlate);
  const setStatusMessage = useSlicerStore((s) => s.setStatusMessage);

  const activePlate = plates.find((p) => p.id === activePlateId) ?? plates[0];
  const metrics = useMemo(
    () => (activePlate ? calculatePlateMetrics(activePlate, printSettings, printer) : null),
    [activePlate, printSettings, printer]
  );

  const activeViolations = useMemo(
    () => (activePlate ? getPlateOutOfBoundsViolations(activePlate, printer) : []),
    [activePlate, printer]
  );
  const batchViolationsCount = useMemo(
    () =>
      plates.reduce(
        (acc, p) => acc + (getPlateOutOfBoundsViolations(p, printer).length > 0 ? 1 : 0),
        0
      ),
    [plates, printer]
  );
  const [ignoreBoundsWarning, setIgnoreBoundsWarning] = useState(false);

  const [slicingPreview, setSlicingPreview] = useState(false);
  const [previewProgress, setPreviewProgress] = useState({ pct: 0, cur: 0, total: 0 });
  const [result, setResult] = useState<PreviewSliceResult | null>(null);
  const [currentLayer, setCurrentLayer] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [highlightIslands, setHighlightIslands] = useState(true);
  const [highlightSuction, setHighlightSuction] = useState(true);

  const [exportingCtb, setExportingCtb] = useState(false);
  const [exportProgress, setExportProgress] = useState({ pct: 0, cur: 0, total: 0 });
  const [exportLabel, setExportLabel] = useState('');
  const [lastExportInfo, setLastExportInfo] = useState<string | null>(null);
  const [sliceRevision, setSliceRevision] = useState(0);
  const [drillingVents, setDrillingVents] = useState(false);

  const isPortraitLcd = shouldSwapCtbPortraitLcd(printer);
  const exportResX = isPortraitLcd
    ? Math.min(printer.resX, printer.resY)
    : printer.resX;
  const exportResY = isPortraitLcd
    ? Math.max(printer.resX, printer.resY)
    : printer.resY;

  // Trigger GPU preview slicing when modal opens
  useEffect(() => {
    if (!open || !activePlate || activePlate.models.length === 0) return;

    let cancelled = false;
    setSlicingPreview(true);
    setResult(null);
    setLastExportInfo(null);
    setPlaying(false);
    setIgnoreBoundsWarning(false);

    slicePlateForPreview(activePlate, printer, printSettings, (pct, cur, total) => {
      if (!cancelled) setPreviewProgress({ pct, cur, total });
    }).then((res) => {
      if (cancelled) return;
      setResult(res);
      setCurrentLayer(Math.min(res.layerCount - 1, Math.floor(res.layerCount * 0.35)));
      setSlicingPreview(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open, activePlate, printer, printSettings, sliceRevision]);

  // Playback loop
  useEffect(() => {
    if (!playing || !result) return;
    const id = window.setInterval(() => {
      setCurrentLayer((prev) => (prev + 1 >= result.layerCount ? 0 : prev + 1));
    }, 55);
    return () => window.clearInterval(id);
  }, [playing, result]);

  // Draw current slice mask onto 2D canvas
  useEffect(() => {
    if (!result || !canvasRef.current) return;
    const layer = result.layers[currentLayer];
    if (!layer) return;

    const canvas = canvasRef.current;
    canvas.width = result.width;
    canvas.height = result.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(result.width, result.height);
    const dst = img.data;
    const src = layer.mask;

    for (let i = 0, p = 0; i < src.length; i++, p += 4) {
      const v = src[i];
      if (v === 255) {
        // Exposed UV resin (bright cyan-white)
        dst[p] = 226;
        dst[p + 1] = 246;
        dst[p + 2] = 255;
        dst[p + 3] = 255;
      } else if (v === 128) {
        // Post-slicing island pixel
        if (highlightIslands) {
          dst[p] = 244;
          dst[p + 1] = 63;
          dst[p + 2] = 94;
          dst[p + 3] = 255;
        } else {
          dst[p] = 226;
          dst[p + 1] = 246;
          dst[p + 2] = 255;
          dst[p + 3] = 255;
        }
      } else if (v === 64) {
        // Suction cup enclosed cavity (vivid purple when highlighted)
        if (highlightSuction) {
          dst[p] = 192;
          dst[p + 1] = 86;
          dst[p + 2] = 255;
          dst[p + 3] = 255;
        } else {
          dst[p] = 10;
          dst[p + 1] = 13;
          dst[p + 2] = 22;
          dst[p + 3] = 255;
        }
      } else {
        // Dark LCD masked area
        dst[p] = 10;
        dst[p + 1] = 13;
        dst[p + 2] = 22;
        dst[p + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [result, currentLayer, highlightIslands, highlightSuction]);

  if (!open || !activePlate) return null;

  const layerObj = result?.layers[currentLayer];

  const handleExportCTB = async () => {
    if (!activePlate || !metrics || exportingCtb) return;
    setExportingCtb(true);
    setExportLabel(`${activePlate.name} (${printSettings.antiAliasingLevel}x AA)`);
    setExportProgress({ pct: 0, cur: 0, total: metrics.layerCount });
    setLastExportInfo(null);

    try {
      const res = await slicePlateToCTB(
        activePlate,
        printer,
        printSettings,
        metrics.estimatedTimeSec,
        metrics.estimatedCost,
        (pct, cur, total) => setExportProgress({ pct, cur, total })
      );

      downloadCTBFile(activePlate.name, res.buffer);
      const mb = (res.sizeBytes / (1024 * 1024)).toFixed(2);
      const msg = `${activePlate.name}.ctb exportado (${exportResX}×${exportResY} • ${res.layerCount} camadas • ${mb} MB • CTB v3)`;
      setLastExportInfo(msg);
      setStatusMessage(msg);
    } catch (err) {
      setLastExportInfo(err instanceof Error ? err.message : 'Erro ao gerar .ctb');
    } finally {
      setExportingCtb(false);
    }
  };

  const handleExportGOO = async () => {
    if (!activePlate || !metrics || exportingCtb) return;
    setExportingCtb(true);
    setExportLabel(`${activePlate.name} (.goo Elegoo)`);
    setExportProgress({ pct: 0, cur: 0, total: metrics.layerCount });
    setLastExportInfo(null);

    try {
      const res = await slicePlateToGOO(
        activePlate,
        printer,
        printSettings,
        metrics.estimatedTimeSec,
        metrics.estimatedCost,
        (pct, cur, total) => setExportProgress({ pct, cur, total })
      );

      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activePlate.name.replace(/\s+/g, '_').toLowerCase()}.goo`;
      a.click();
      URL.revokeObjectURL(url);

      const mb = (res.sizeBytes / (1024 * 1024)).toFixed(2);
      const msg = `${activePlate.name}.goo exportado (${printer.resX}×${printer.resY} • ${res.layerCount} camadas • ${mb} MB • Elegoo GOO v3)`;
      setLastExportInfo(msg);
      setStatusMessage(msg);
    } catch (err) {
      setLastExportInfo(err instanceof Error ? err.message : 'Erro ao gerar .goo');
    } finally {
      setExportingCtb(false);
    }
  };

  const handleBatchExportAllPlates = async () => {
    const nonEmpty = plates.filter((p) => p.models.length > 0);
    if (nonEmpty.length === 0 || exportingCtb) return;
    setExportingCtb(true);
    setLastExportInfo(null);

    try {
      for (let idx = 0; idx < nonEmpty.length; idx++) {
        const pl = nonEmpty[idx];
        const pm = calculatePlateMetrics(pl, printSettings, printer);
        setExportLabel(`Placa ${idx + 1}/${nonEmpty.length}: ${pl.name}`);
        const res = await slicePlateToCTB(
          pl,
          printer,
          printSettings,
          pm.estimatedTimeSec,
          pm.estimatedCost,
          (pct, cur, total) => setExportProgress({ pct, cur, total })
        );
        downloadCTBFile(pl.name, res.buffer);
        await new Promise((r) => setTimeout(r, 250));
      }
      const msg = `Exportação em lote concluída: ${nonEmpty.length} arquivos .ctb gerados!`;
      setLastExportInfo(msg);
      setStatusMessage(msg);
    } catch (err) {
      setLastExportInfo(err instanceof Error ? err.message : 'Erro na exportação em lote');
    } finally {
      setExportingCtb(false);
    }
  };

  const handleAutoDrillSuctionVents = async () => {
    if (!result || !activePlate || result.suctionClusters3D.length === 0 || drillingVents) return;
    setDrillingVents(true);
    try {
      const clusters = result.suctionClusters3D.slice(0, 6);
      const raycaster = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      let drilled = 0;

      for (const c of clusters) {
        const [wx, wy, wz] = c.worldPoint;
        // Find model containing (wx, wz), preferring hollowed models
        const candidates = activePlate.models
          .map((m) => ({ m, b: computeModelWorldBounds(m) }))
          .filter(
            ({ b }) =>
              wx >= b.minX - 2 && wx <= b.maxX + 2 && wz >= b.minZ - 2 && wz <= b.maxZ + 2
          )
          .sort((a, b) => Number(b.m.hollow.enabled) - Number(a.m.hollow.enabled));

        const target = candidates[0] ?? (activePlate.models[0] ? { m: activePlate.models[0], b: computeModelWorldBounds(activePlate.models[0]) } : null);
        if (!target) continue;

        const geo = getGeometry(target.m.geometryId);
        let holePt: [number, number, number] = [wx, Math.max(0.5, target.b.minY + 1.2), wz];
        let holeNorm: [number, number, number] = [0, -1, 0];

        if (geo) {
          const tmpMesh = new THREE.Mesh(geo);
          tmpMesh.position.set(...target.m.position);
          tmpMesh.rotation.set(...target.m.rotation);
          tmpMesh.scale.set(...target.m.scale);
          tmpMesh.updateMatrixWorld(true);

          // Raycast straight down from pocket center to pierce the lowest outer wall below it
          raycaster.set(new THREE.Vector3(wx, wy + 0.5, wz), down);
          const hits = raycaster.intersectObject(tmpMesh, false);
          if (hits.length > 0) {
            const bottomHit = hits[hits.length - 1]; // outermost bottom wall
            holePt = [bottomHit.point.x, bottomHit.point.y, bottomHit.point.z];
            if (bottomHit.face) {
              const n = bottomHit.face.normal
                .clone()
                .transformDirection(tmpMesh.matrixWorld)
                .normalize();
              holeNorm = [n.x, n.y, n.z];
            }
          }
        }

        addDrainHoleAt(target.m.id, holePt, holeNorm);
        drilled++;
        await new Promise((r) => setTimeout(r, 40));
      }

      if (drilled > 0) {
        setStatusMessage(
          `Auto-Furo: ${drilled} furo(s) de drenagem perfurados nos bolsões de ventosa — re-fatiando...`
        );
        setSliceRevision((r) => r + 1);
      }
    } finally {
      setDrillingVents(false);
    }
  };

  const handleCleanIslandPixels = () => {
    if (!result) return;
    const cleanedLayers = result.layers.map((l) => {
      if (l.islandPixels === 0) return l;
      const copy = new Uint8Array(l.mask);
      for (let i = 0; i < copy.length; i++) {
        if (copy[i] === 128) copy[i] = 0;
      }
      return { ...l, islandPixels: 0, mask: copy };
    });
    setResult({
      ...result,
      layers: cleanedLayers,
      islandLayerIndices: [],
      islandClusters3D: [],
      totalIslandPixels: 0,
    });
    setStatusMessage('Pixels soltos de ilhas limpos na pré-visualização!');
  };

  const handleSupportIslandsOneClick = () => {
    if (!result || result.islandClusters3D.length === 0) return;
    addSupportsAtWorldPoints(result.islandClusters3D.map((c) => c.worldPoint));
    setSliceRevision((r) => r + 1);
  };

  const jumpToNextSuction = () => {
    if (!result || result.suctionLayerIndices.length === 0) return;
    const next =
      result.suctionLayerIndices.find((idx) => idx > currentLayer) ??
      result.suctionLayerIndices[0];
    setCurrentLayer(next);
  };

  const jumpToNextIsland = () => {
    if (!result || result.islandLayerIndices.length === 0) return;
    const next =
      result.islandLayerIndices.find((idx) => idx > currentLayer) ??
      result.islandLayerIndices[0];
    setCurrentLayer(next);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-5xl h-[86vh] bg-[#121622] border border-slate-700/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#161b2a] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Fatiador GPU & Exportação {printer.outputFormat} — {activePlate.name}
              </h2>
              <p className="text-[11px] text-slate-400">
                {printer.name} • {printer.resX} × {printer.resY} px ({printer.pixelSizeMm} mm) •
                Camada {printSettings.layerHeightMm} mm
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Out-of-Bounds Pre-Slice Safety Alert Banner */}
        {activeViolations.length > 0 && (
          <div className="px-5 py-3 bg-rose-500/15 border-b border-rose-500/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-rose-100">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-rose-200">
                  Alerta: {activeViolations.length} peça(s) fora da área de impressão (
                  {printer.widthMm}×{printer.depthMm}×{printer.heightMm} mm)!
                </div>
                <div className="text-[11px] text-rose-200/85 mt-0.5">
                  {activeViolations
                    .map((v) => {
                      const axes: string[] = [];
                      if (v.overflowXMm > 0.3) axes.push(`X +${v.overflowXMm.toFixed(1)}mm`);
                      if (v.overflowYMm > 0.3) axes.push(`Y +${v.overflowYMm.toFixed(1)}mm`);
                      if (v.overflowZMm > 0.3) axes.push(`Z +${v.overflowZMm.toFixed(1)}mm`);
                      return `${v.modelName} (${axes.join(', ')})`;
                    })
                    .join(' • ')}{' '}
                  — partes fora da mesa serão cortadas no .ctb.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  autoArrangeActivePlate();
                  setSliceRevision((r) => r + 1);
                }}
                className="px-3 py-1.5 rounded-md bg-rose-500 hover:bg-rose-400 text-slate-950 font-bold text-[11px] cursor-pointer"
              >
                Auto-Centralizar na Mesa
              </button>
              <label className="flex items-center gap-1.5 text-[11px] text-rose-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ignoreBoundsWarning}
                  onChange={(e) => setIgnoreBoundsWarning(e.target.checked)}
                  className="accent-rose-500"
                />
                Exportar mesmo assim
              </label>
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left: LCD Layer Mask Viewer */}
          <div className="flex-1 flex flex-col bg-[#0a0d16] p-4 min-w-0">
            <div className="flex-1 relative flex items-center justify-center rounded-xl border border-slate-800/90 bg-[#070910] overflow-hidden">
              {slicingPreview ? (
                <div className="text-center space-y-3 w-72">
                  <div className="text-xs font-semibold text-sky-300">
                    Fatiando camadas na GPU... {previewProgress.pct}%
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-100"
                      style={{ width: `${previewProgress.pct}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Camada {previewProgress.cur} / {previewProgress.total}
                  </div>
                </div>
              ) : (
                <>
                  <canvas
                    ref={canvasRef}
                    className="max-w-full max-h-full object-contain border border-sky-500/30 shadow-lg shadow-sky-500/10"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  {layerObj && (
                    <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-slate-950/85 border border-slate-800 text-[11px] text-slate-200 font-mono">
                      Camada {layerObj.index + 1} / {result?.layerCount} • Z ={' '}
                      {layerObj.zHeightMm.toFixed(2)} mm
                    </div>
                  )}
                  <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5">
                    {layerObj && layerObj.islandPixels >= 4 && (
                      <div className="px-2.5 py-1 rounded-md bg-rose-500/25 border border-rose-500/60 text-[11px] text-rose-100 flex items-center gap-1.5 backdrop-blur">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                        Ilha detectada ({layerObj.islandPixels} px em vermelho)
                      </div>
                    )}
                    {layerObj && layerObj.suctionPixels >= 28 && (
                      <div className="px-2.5 py-1 rounded-md bg-purple-500/25 border border-purple-400/60 text-[11px] text-purple-100 flex items-center gap-1.5 backdrop-blur">
                        <AlertTriangle className="w-3.5 h-3.5 text-purple-300" />
                        Ventosa nesta camada ({layerObj.suctionPixels} px em roxo)
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Playback & Layer Scrubber */}
            {result && (
              <div className="mt-3 p-3 rounded-xl bg-[#131826] border border-slate-800 space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPlaying((p) => !p)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
                    title={playing ? 'Pausar' : 'Reproduzir camadas'}
                  >
                    {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>
                  <button
                    onClick={() => setCurrentLayer((c) => Math.max(0, c - 1))}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, result.layerCount - 1)}
                    value={currentLayer}
                    onChange={(e) => {
                      setPlaying(false);
                      setCurrentLayer(Number(e.target.value));
                    }}
                    className="flex-1 accent-sky-500"
                  />
                  <button
                    onClick={() =>
                      setCurrentLayer((c) => Math.min(result.layerCount - 1, c + 1))
                    }
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1.5 text-slate-300">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#e2f6ff] inline-block" /> Resina
                    </span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={highlightIslands}
                        onChange={(e) => setHighlightIslands(e.target.checked)}
                        className="accent-rose-500"
                      />
                      <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> Ilhas
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={highlightSuction}
                        onChange={(e) => setHighlightSuction(e.target.checked)}
                        className="accent-purple-500"
                      />
                      <span className="w-2.5 h-2.5 rounded-sm bg-purple-400 inline-block" /> Ventosas
                    </label>
                  </div>
                  <span>Preview GPU: {result.durationMs} ms</span>
                </div>
              </div>
            )}
          </div>

          {/* Right: Diagnostics & Native CTB Export */}
          <div className="w-80 bg-[#141824] border-l border-slate-800 p-4 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-4">
              {/* Summary Metrics */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Resumo do Fatiamento
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Layers className="w-3 h-3 text-sky-400" /> Camadas
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {result?.layerCount ?? metrics?.layerCount ?? 0}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Droplets className="w-3 h-3 text-emerald-400" /> Vol. Real
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {(result?.sliceVolumeMl ?? metrics?.totalVolumeMl ?? 0).toFixed(2)} mL
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 col-span-2 flex items-center justify-between">
                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-amber-400" /> Tempo Estimado
                    </span>
                    <span className="text-sm font-bold text-white">
                      {formatDuration(metrics?.estimatedTimeSec ?? 0)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Post-Slicing Island Check */}
              {result && (
                <div
                  className={`p-3 rounded-xl border space-y-2 ${
                    result.islandLayerIndices.length === 0
                      ? 'bg-emerald-500/10 border-emerald-500/30'
                      : 'bg-rose-500/10 border-rose-500/30'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold flex items-center gap-1.5 ${
                        result.islandLayerIndices.length === 0
                          ? 'text-emerald-300'
                          : 'text-rose-300'
                      }`}
                    >
                      {result.islandLayerIndices.length === 0 ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" /> Nenhuma Ilha Detectada
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-4 h-4" />{' '}
                          {result.islandLayerIndices.length} Camadas com Ilhas
                        </>
                      )}
                    </span>
                  </div>

                  {result.islandLayerIndices.length > 0 ? (
                    <>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Foram detectados pixels soltos sem apoio na camada anterior. Clique abaixo
                        para inspecionar:
                      </p>
                      <button
                        onClick={handleSupportIslandsOneClick}
                        className="w-full py-2 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm shadow-emerald-500/20 cursor-pointer transition"
                        title="Adiciona suportes 3D anti-colisão em TODAS as ilhas de TODAS as camadas de uma vez e re-fatia automaticamente"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Suportar Todas ({result.islandClusters3D.length} ilhas /{' '}
                        {result.islandLayerIndices.length} cam.)
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          onClick={jumpToNextIsland}
                          className="py-1.5 px-2 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-[11px] font-medium cursor-pointer"
                        >
                          Próxima Ilha
                        </button>
                        <button
                          onClick={handleCleanIslandPixels}
                          className="py-1.5 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                          title="Remove pixels soltos da máscara (estilo UVtools)"
                        >
                          <Eraser className="w-3 h-3" /> Limpar Px
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pt-1">
                        {result.islandLayerIndices.slice(0, 18).map((idx) => (
                          <button
                            key={idx}
                            onClick={() => setCurrentLayer(idx)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                              currentLayer === idx
                                ? 'bg-rose-500 text-white'
                                : 'bg-slate-900 text-rose-300 hover:bg-slate-800'
                            }`}
                          >
                            L{idx + 1}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-emerald-200/80">
                      Todas as camadas estão bem apoiadas e prontas para impressão na{' '}
                      {printer.name}.
                    </p>
                  )}
                </div>
              )}
              {/* Suction Cup Detection Report */}
              {result && (
                <div
                  className={`p-3 rounded-xl border space-y-2 ${
                    result.suctionLayerIndices.length === 0
                      ? 'bg-slate-900/70 border-slate-800'
                      : 'bg-purple-500/10 border-purple-500/35'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold flex items-center gap-1.5 ${
                        result.suctionLayerIndices.length === 0
                          ? 'text-slate-300'
                          : 'text-purple-300'
                      }`}
                    >
                      {result.suctionLayerIndices.length === 0 ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Sem Ventosas
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-4 h-4" />{' '}
                          {result.suctionLayerIndices.length} Camadas com Ventosa
                        </>
                      )}
                    </span>
                  </div>
                  {result.suctionLayerIndices.length > 0 ? (
                    <>
                      <p className="text-[11px] text-purple-200/80 leading-relaxed">
                        Bolsões fechados em <strong>roxo</strong> criam sucção no FEP. Recomenda-se
                        perfurar um furo de drenagem na aba Vazar.
                      </p>
                      <div className="space-y-1.5">
                        <button
                          onClick={handleAutoDrillSuctionVents}
                          disabled={drillingVents || result.suctionClusters3D.length === 0}
                          className="w-full py-1.5 px-2.5 rounded-md bg-gradient-to-r from-purple-500 to-fuchsia-500 hover:brightness-110 disabled:opacity-45 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                        >
                          <CircleDot className="w-3.5 h-3.5" />
                          {drillingVents
                            ? 'Perfurando ventosas...'
                            : `Furar Ventosas Automaticamente (${result.suctionClusters3D.length})`}
                        </button>
                        <button
                          onClick={jumpToNextSuction}
                          className="w-full py-1.5 px-2.5 rounded-md bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 text-xs font-medium cursor-pointer"
                        >
                          Inspecionar Ventosa
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Nenhum bolsão fechado de sucção detectado nesta placa.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Export Native .CTB CTA */}
            <div className="space-y-2.5 pt-4 border-t border-slate-800">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Anti-Aliasing GPU:</span>
                <div className="flex gap-1">
                  {([1, 2, 4] as const).map((aa) => (
                    <button
                      key={aa}
                      onClick={() => updatePrintSettings({ antiAliasingLevel: aa })}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        printSettings.antiAliasingLevel === aa
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {aa === 1 ? '1x' : `${aa}x`}
                    </button>
                  ))}
                </div>
              </div>

              {exportingCtb && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-sky-300">
                    <span className="truncate max-w-[200px]">{exportLabel || 'Gerando .ctb...'}</span>
                    <span className="font-mono">{exportProgress.pct}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-100"
                      style={{ width: `${exportProgress.pct}%` }}
                    />
                  </div>
                </div>
              )}

              {lastExportInfo && (
                <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-[11px] text-emerald-200">
                  {lastExportInfo}
                </div>
              )}

              <button
                onClick={handleExportCTB}
                disabled={
                  slicingPreview ||
                  exportingCtb ||
                  (activeViolations.length > 0 && !ignoreBoundsWarning)
                }
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-emerald-500 hover:brightness-110 disabled:opacity-40 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {activeViolations.length > 0 && !ignoreBoundsWarning
                  ? 'Bloqueado: Peça fora da mesa'
                  : exportingCtb
                  ? 'Exportando .ctb...'
                  : `Exportar .ctb (${activePlate.name})`}
              </button>

              <button
                onClick={handleExportGOO}
                disabled={
                  slicingPreview ||
                  exportingCtb ||
                  (activeViolations.length > 0 && !ignoreBoundsWarning)
                }
                title="Exporta no formato aberto oficial Elegoo .goo v3.0 (Saturn 3/4, Mars 4/5, Jupiter SE)"
                className="w-full py-2 px-4 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/50 disabled:opacity-40 text-violet-100 font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingCtb ? 'Exportando...' : `Exportar .goo — Elegoo (${activePlate.name})`}
              </button>

              {plates.filter((p) => p.models.length > 0).length > 1 && (
                <button
                  onClick={handleBatchExportAllPlates}
                  disabled={
                    slicingPreview ||
                    exportingCtb ||
                    (batchViolationsCount > 0 && !ignoreBoundsWarning)
                  }
                  className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-sky-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5" />
                  {batchViolationsCount > 0 && !ignoreBoundsWarning
                    ? `Lote bloqueado (${batchViolationsCount} placa(s) fora da mesa)`
                    : `Exportar Todas as Placas em Lote (${plates.filter((p) => p.models.length > 0).length} .ctb)`}
                </button>
              )}
              <p className="text-[10px] text-slate-500 text-center">
                Formato CTB v3 ({exportResX}×{exportResY}) com RLE7, criptografia Chitu e miniatura
                3D — pronto para o pendrive ou inspeção no UVtools.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
