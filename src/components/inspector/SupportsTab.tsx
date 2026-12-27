import React from 'react';
import {
  Sparkles,
  GitMerge,
  Link2,
  Trash2,
  CheckCircle2,
  Wand2,
  PlusCircle,
  MinusCircle,
  Pin,
  SlidersHorizontal,
  RotateCcw,
  Settings2,
  Wrench,
  Gauge,
  Radar,
  Crosshair,
} from 'lucide-react';
import { useSlicerStore } from '../../store/useSlicerStore';
import {
  DEFAULT_SUPPORT_SETTINGS,
  ModelInstance,
  Plate,
  SupportStyle,
} from '../../types/slicer';
import { CollapsibleSection } from './CollapsibleSection';

interface SupportsTabProps {
  activePlate: Plate | undefined;
  selectedModel: ModelInstance | null;
}

export const SupportsTab: React.FC<SupportsTabProps> = ({ activePlate }) => {
  const plates = useSlicerStore((s) => s.plates);
  const platesCount = plates.length;
  const totalProjectModels = plates.reduce((acc, p) => acc + p.models.length, 0);
  const selectedModelIds = useSlicerStore((s) => s.selectedModelIds);
  const supportSettings = useSlicerStore((s) => s.supportSettings);
  const selectedSupportIds = useSlicerStore((s) => s.selectedSupportIds);
  const detectedIslands3D = useSlicerStore((s) => s.detectedIslands3D);
  const activeTool = useSlicerStore((s) => s.activeTool);

  const setActiveTool = useSlicerStore((s) => s.setActiveTool);
  const scanIslands3DActivePlate = useSlicerStore((s) => s.scanIslands3DActivePlate);
  const clearDetectedIslands3D = useSlicerStore((s) => s.clearDetectedIslands3D);
  const supportAllDetectedIslands3D = useSlicerStore((s) => s.supportAllDetectedIslands3D);
  const requestCameraFocusOnPoint = useSlicerStore((s) => s.requestCameraFocusOnPoint);
  const updateSupportSettings = useSlicerStore((s) => s.updateSupportSettings);
  const applySupportPreset = useSlicerStore((s) => s.applySupportPreset);
  const generateSupportsActivePlate = useSlicerStore((s) => s.generateSupportsActivePlate);
  const generateSupportsAllPlates = useSlicerStore((s) => s.generateSupportsAllPlates);
  const autoOrientSelectedModel = useSlicerStore((s) => s.autoOrientSelectedModel);
  const clearSupportsActivePlate = useSlicerStore((s) => s.clearSupportsActivePlate);
  const fuseSelectedSupports = useSlicerStore((s) => s.fuseSelectedSupports);
  const connectSelectedSupports = useSlicerStore((s) => s.connectSelectedSupports);

  const activeFeatureCount = [
    supportSettings.enableMerging,
    supportSettings.enableCrossBracing,
    supportSettings.protectIslands,
    supportSettings.enableUnifiedRaft,
    supportSettings.enableMiniSupports,
    supportSettings.enableInternalSupports,
  ].filter(Boolean).length;

  const totalSupports = activePlate?.supportStats.totalSupports ?? 0;

  return (
    <div className="space-y-2.5">
      {/* 1. Style Presets (Always visible) */}
      <div className="grid grid-cols-4 gap-1">
        {(
          [
            ['eco-tree', 'Árvore Eco'],
            ['light', 'Leve'],
            ['medium', 'Médio'],
            ['heavy', 'Pesado'],
          ] as [SupportStyle, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => applySupportPreset(id)}
            className={`py-1.5 px-1 rounded-md text-[10px] font-semibold border transition cursor-pointer ${
              supportSettings.style === id
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 2. Primary Generation CTAs (Pinned at top — zero scrolling needed!) */}
      <div className="space-y-1.5">
        <button
          onClick={() => autoOrientSelectedModel(true, false)}
          disabled={totalProjectModels === 0}
          className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-amber-400 via-emerald-400 to-teal-400 hover:brightness-110 disabled:opacity-40 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition cursor-pointer"
          title="Orienta as peças no melhor ângulo, distribui automaticamente em múltiplas placas se necessário e gera os suportes em 1 clique"
        >
          <Wand2 className="w-4 h-4" />
          {selectedModelIds.length > 1 && platesCount > 1
            ? `Mágica: Todas Selecionadas (${selectedModelIds.length})`
            : activePlate && activePlate.models.length > 1
            ? `Mágica: Orientar, Distribuir (${activePlate.models.length}) + Suportes`
            : 'Mágica: Rotação Ideal + Suportes'}
        </button>

        {platesCount > 1 && totalProjectModels > 1 && (
          <button
            onClick={() => autoOrientSelectedModel(true, true)}
            className="w-full py-1.5 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
            title="Re-orienta TODAS as peças de todas as placas, re-distribui e gera suportes em todas"
          >
            <Wand2 className="w-3.5 h-3.5" />
            Mágica em Todas as Placas ({totalProjectModels} peças)
          </button>
        )}

        <button
          onClick={generateSupportsActivePlate}
          className="w-full py-2 px-3 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Gerar na Posição Atual ({activePlate?.name})
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={generateSupportsAllPlates}
            className="py-1.5 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition cursor-pointer"
          >
            Gerar em Todas ({platesCount})
          </button>
          <button
            onClick={clearSupportsActivePlate}
            className="py-1.5 px-2 rounded-md bg-slate-900 hover:bg-rose-500/20 hover:text-rose-300 border border-slate-800 text-slate-400 text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer"
          >
            <Trash2 className="w-3 h-3" /> Limpar Placa
          </button>
        </div>

        {/* 2b. ORA-Style 3D Island Scanner directly in the Viewport */}
        <div className="p-2 rounded-lg bg-slate-900/80 border border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={scanIslands3DActivePlate}
              disabled={!activePlate || activePlate.models.length === 0}
              title="Escaneia toda a placa em 3D e marca com pinos rosa qualquer ilha sem suporte antes de fatiar"
              className="flex-1 py-1.5 px-2 rounded-md bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-400/40 disabled:opacity-40 text-fuchsia-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <Radar className="w-3.5 h-3.5" />
              Escanear Ilhas 3D
            </button>
            {detectedIslands3D.length > 0 && (
              <button
                type="button"
                onClick={clearDetectedIslands3D}
                title="Ocultar pinos de ilhas"
                className="px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
              >
                Ocultar
              </button>
            )}
          </div>
          {detectedIslands3D.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-rose-300 font-bold">
                  ⚠ {detectedIslands3D.length}{' '}
                  {detectedIslands3D.length === 1 ? 'ilha sem suporte' : 'ilhas sem suporte'}
                </span>
                <button
                  type="button"
                  onClick={supportAllDetectedIslands3D}
                  className="px-2 py-0.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[10px] cursor-pointer transition"
                >
                  Suportar Todas
                </button>
              </div>
              <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                {detectedIslands3D.slice(0, 24).map((isl, idx) => (
                  <button
                    key={isl.id}
                    type="button"
                    onClick={() => requestCameraFocusOnPoint(isl.point)}
                    title={`Focar câmera na ilha #${idx + 1} (${isl.heightMm.toFixed(1)}mm)`}
                    className="px-1.5 py-0.5 rounded bg-fuchsia-500/20 hover:bg-fuchsia-500/35 border border-fuchsia-400/40 text-[9px] font-mono text-fuchsia-100 flex items-center gap-0.5 cursor-pointer"
                  >
                    <Crosshair className="w-2.5 h-2.5" />#{idx + 1} {isl.heightMm.toFixed(1)}mm
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. Main Sliders (Open by default) */}
      <CollapsibleSection
        title="Densidade, Ângulo & Pontas"
        icon={<Gauge className="w-3.5 h-3.5" />}
        badge={`${supportSettings.overhangAngleDeg}° • ${Math.round(supportSettings.density * 100)}% • Ø${supportSettings.tipDiameterMm}`}
        defaultOpen={true}
        accent="emerald"
      >
        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span
              className="text-slate-400"
              title="Maior ângulo = suporta paredes mais inclinadas; menor ângulo = apenas regiões mais horizontais"
            >
              Ângulo de Overhang
            </span>
            <span className="text-slate-200 font-mono">{supportSettings.overhangAngleDeg}°</span>
          </div>
          <input
            type="range"
            min={25}
            max={65}
            step={1}
            value={supportSettings.overhangAngleDeg}
            onChange={(e) => updateSupportSettings({ overhangAngleDeg: Number(e.target.value) })}
            className="w-full accent-emerald-500"
          />
          <div className="flex justify-between text-[9px] text-slate-500">
            <span>25° (só plano)</span>
            <span>65° (mais paredes)</span>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-slate-400">Densidade de Pontas</span>
            <span className="text-slate-200 font-mono">
              {Math.round(supportSettings.density * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.2}
            max={1.0}
            step={0.05}
            value={supportSettings.density}
            onChange={(e) => updateSupportSettings({ density: Number(e.target.value) })}
            className="w-full accent-emerald-500"
          />
        </div>

        {supportSettings.enableMerging && (
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-400">Raio de Fusão de Troncos</span>
              <span className="text-slate-200 font-mono">{supportSettings.mergeRadiusMm} mm</span>
            </div>
            <input
              type="range"
              min={4}
              max={20}
              step={1}
              value={supportSettings.mergeRadiusMm}
              onChange={(e) => updateSupportSettings({ mergeRadiusMm: Number(e.target.value) })}
              className="w-full accent-emerald-500"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Ponta (mm)</label>
            <input
              type="number"
              step={0.05}
              min={0.15}
              max={1.2}
              value={supportSettings.tipDiameterMm}
              onChange={(e) => updateSupportSettings({ tipDiameterMm: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Tronco (mm)</label>
            <input
              type="number"
              step={0.1}
              min={0.5}
              max={3.0}
              value={supportSettings.shaftDiameterMm}
              onChange={(e) => updateSupportSettings({ shaftDiameterMm: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
        </div>
      </CollapsibleSection>

      {/* 4. Fine-Tuning Calibration (Collapsed by default with live badge!) */}
      <CollapsibleSection
        title="Ajustes Finos (Calibração)"
        icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
        badge={`Pen. ${(supportSettings.tipPenetrationMm ?? 0.2).toFixed(2)}mm • Z ${supportSettings.zLiftMm}mm`}
        defaultOpen={false}
        accent="sky"
      >
        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span
              className="text-slate-300"
              title="Quanto a ponta entra dentro da peça para fundir com as camadas (evita soltar no FEP)"
            >
              Penetração na Peça
            </span>
            <span className="text-emerald-300 font-mono font-semibold">
              {(supportSettings.tipPenetrationMm ?? 0.2).toFixed(2)} mm
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={0.6}
            step={0.05}
            value={supportSettings.tipPenetrationMm ?? 0.2}
            onChange={(e) =>
              updateSupportSettings({ tipPenetrationMm: Number(e.target.value) })
            }
            className="w-full accent-emerald-500"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span
              className="text-slate-300"
              title="Reforço automático extra nas pontas de carga para peças sólidas pesadas"
            >
              Reforço Peças Sólidas
            </span>
            <span className="text-amber-300 font-mono font-semibold">
              +{Math.round((supportSettings.solidAnchorBoost ?? 0.35) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={0.6}
            step={0.05}
            value={supportSettings.solidAnchorBoost ?? 0.35}
            onChange={(e) =>
              updateSupportSettings({ solidAnchorBoost: Number(e.target.value) })
            }
            className="w-full accent-amber-400"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Comp. Ponta (mm)</label>
            <input
              type="number"
              step={0.1}
              min={0.8}
              max={4.5}
              value={supportSettings.tipLengthMm ?? 2.2}
              onChange={(e) => updateSupportSettings({ tipLengthMm: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Elevação Z (mm)</label>
            <input
              type="number"
              step={0.5}
              min={2}
              max={15}
              value={supportSettings.zLiftMm}
              onChange={(e) =>
                updateSupportSettings({ zLiftMm: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Espess. Raft (mm)</label>
            <input
              type="number"
              step={0.1}
              min={0.4}
              max={2.0}
              value={supportSettings.raftThicknessMm}
              onChange={(e) =>
                updateSupportSettings({ raftThicknessMm: Number(e.target.value) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Base Tronco (mm)</label>
            <input
              type="number"
              step={0.2}
              min={1.5}
              max={6.0}
              value={supportSettings.baseDiameterMm}
              onChange={(e) =>
                updateSupportSettings({ baseDiameterMm: Number(e.target.value) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          {supportSettings.enableCrossBracing && (
            <div className="col-span-2">
              <label className="text-[10px] text-slate-400 block mb-0.5">
                Espessura das Travas Cruzadas (mm)
              </label>
              <input
                type="number"
                step={0.05}
                min={0.4}
                max={1.4}
                value={supportSettings.braceDiameterMm}
                onChange={(e) =>
                  updateSupportSettings({ braceDiameterMm: Number(e.target.value) })
                }
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-slate-800/70">
          <span className="text-[10px] text-slate-500">✓ Salvo como seu padrão</span>
          <button
            type="button"
            onClick={() => updateSupportSettings({ ...DEFAULT_SUPPORT_SETTINGS })}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Restaurar
          </button>
        </div>
      </CollapsibleSection>

      {/* 5. Structural Toggles (Collapsed by default) */}
      <CollapsibleSection
        title="Opções Estruturais"
        icon={<Settings2 className="w-3.5 h-3.5" />}
        badge={`${activeFeatureCount}/6 ativos`}
        defaultOpen={false}
        accent="slate"
      >
        <div className="space-y-2 text-xs">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-300">Fusão Inteligente (Árvore)</span>
            <input
              type="checkbox"
              checked={supportSettings.enableMerging}
              onChange={(e) => updateSupportSettings({ enableMerging: e.target.checked })}
              className="accent-emerald-500 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-300">Conexões Cruzadas (Rigidez)</span>
            <input
              type="checkbox"
              checked={supportSettings.enableCrossBracing}
              onChange={(e) => updateSupportSettings({ enableCrossBracing: e.target.checked })}
              className="accent-cyan-500 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-300">Proteger Ilhas (Mínimos Locais)</span>
            <input
              type="checkbox"
              checked={supportSettings.protectIslands}
              onChange={(e) => updateSupportSettings({ protectIslands: e.target.checked })}
              className="accent-orange-500 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-300">Raft Unificado Chanfrado 45°</span>
            <input
              type="checkbox"
              checked={supportSettings.enableUnifiedRaft}
              onChange={(e) => updateSupportSettings({ enableUnifiedRaft: e.target.checked })}
              className="accent-teal-500 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-300">Mini-Suportes (Peça-para-Peça)</span>
            <input
              type="checkbox"
              checked={supportSettings.enableMiniSupports}
              onChange={(e) => updateSupportSettings({ enableMiniSupports: e.target.checked })}
              className="accent-lime-500 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-300">Suportes Internos (Peça Vazada)</span>
            <input
              type="checkbox"
              checked={supportSettings.enableInternalSupports}
              onChange={(e) => updateSupportSettings({ enableInternalSupports: e.target.checked })}
              className="accent-violet-500 w-4 h-4"
            />
          </label>
        </div>
      </CollapsibleSection>

      {/* 6. Manual Edit & Stats (Collapsed by default, shows live count badge!) */}
      <CollapsibleSection
        title="Edição Manual & Estatísticas"
        icon={<Wrench className="w-3.5 h-3.5" />}
        badge={totalSupports > 0 ? `${totalSupports} pontas` : 'Manual'}
        defaultOpen={false}
        accent="amber"
      >
        {activePlate && totalSupports > 0 && (
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Eficiência
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 text-[10px] font-bold">
                -{activePlate.supportStats.savingsPercent.toFixed(0)}% resina
              </span>
            </div>
            <div className="grid grid-cols-2 gap-y-0.5 text-[11px] text-slate-300">
              <span>Pontas / Ilhas:</span>
              <span className="text-right font-mono">
                {activePlate.supportStats.totalSupports} /{' '}
                <span className="text-orange-300">{activePlate.supportStats.islandCount}</span>
              </span>
              <span>Troncos / Travas:</span>
              <span className="text-right font-mono">
                <span className="text-emerald-300">{activePlate.supportStats.trunkCount}</span> /{' '}
                <span className="text-cyan-300">{activePlate.supportStats.braceCount}</span>
              </span>
              <span>Mini / Resina:</span>
              <span className="text-right font-mono">
                <span className="text-lime-300">
                  {activePlate.supportStats.miniSupportCount ?? 0}
                </span>{' '}
                / {(activePlate.supportStats.optimizedVolumeMm3 / 1000).toFixed(2)} mL
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={() => setActiveTool(activeTool === 'add-support' ? 'select' : 'add-support')}
            className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
              activeTool === 'add-support'
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border-slate-700'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            {activeTool === 'add-support' ? 'Ativo' : 'Adicionar (A)'}
          </button>
          <button
            onClick={() =>
              setActiveTool(activeTool === 'delete-support' ? 'select' : 'delete-support')
            }
            className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
              activeTool === 'delete-support'
                ? 'bg-rose-500 text-white border-rose-400'
                : 'bg-slate-800 hover:bg-slate-700 text-rose-300 border-slate-700'
            }`}
          >
            <MinusCircle className="w-3.5 h-3.5" />
            {activeTool === 'delete-support' ? 'Ativo' : 'Deletar (X)'}
          </button>
        </div>

        <button
          onClick={() =>
            setActiveTool(activeTool === 'add-micro-support' ? 'select' : 'add-micro-support')
          }
          className={`w-full py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
            activeTool === 'add-micro-support'
              ? 'bg-lime-400 text-slate-950 border-lime-300'
              : 'bg-lime-500/15 hover:bg-lime-500/25 text-lime-200 border-lime-400/40'
          }`}
        >
          <Pin className="w-3.5 h-3.5" />
          {activeTool === 'add-micro-support'
            ? 'Clique no mini-overhang...'
            : 'Micro-Suporte Peça-p/-Peça (M)'}
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={fuseSelectedSupports}
            disabled={selectedSupportIds.length < 2}
            className="py-1.5 px-2 rounded-md bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-35 text-white text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer"
          >
            <GitMerge className="w-3.5 h-3.5" /> Fundir ({selectedSupportIds.length})
          </button>
          <button
            onClick={connectSelectedSupports}
            disabled={selectedSupportIds.length < 2}
            className="py-1.5 px-2 rounded-md bg-cyan-600/80 hover:bg-cyan-500 disabled:opacity-35 text-white text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" /> Conectar
          </button>
        </div>
      </CollapsibleSection>
    </div>
  );
};
