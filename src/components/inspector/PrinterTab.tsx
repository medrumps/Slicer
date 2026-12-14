import React, { useMemo, useRef, useState } from 'react';
import {
  Sliders,
  Plus,
  Trash2,
  Droplets,
  Printer,
  ArrowUpDown,
  Save,
  X,
  Share2,
  Download,
  Upload,
} from 'lucide-react';
import { useSlicerStore } from '../../store/useSlicerStore';
import {
  BUILTIN_RESIN_PRESETS,
  PlateMetrics,
  PRINTER_PRESETS,
  PrinterProfile,
} from '../../types/slicer';
import {
  exportClassroomConfigJSON,
  importClassroomConfigJSON,
} from '../../engine/configPresetIO';
import { CollapsibleSection } from './CollapsibleSection';

interface PrinterTabProps {
  activeMetrics: PlateMetrics | undefined;
}

export const PrinterTab: React.FC<PrinterTabProps> = ({ activeMetrics }) => {
  const printer = useSlicerStore((s) => s.printer);
  const customPrinters = useSlicerStore((s) => s.customPrinters);
  const activeResinId = useSlicerStore((s) => s.activeResinId);
  const customResins = useSlicerStore((s) => s.customResins);
  const printSettings = useSlicerStore((s) => s.printSettings);

  const setPrinter = useSlicerStore((s) => s.setPrinter);
  const addCustomPrinter = useSlicerStore((s) => s.addCustomPrinter);
  const deleteCustomPrinter = useSlicerStore((s) => s.deleteCustomPrinter);
  const selectResinProfile = useSlicerStore((s) => s.selectResinProfile);
  const saveCurrentAsResinProfile = useSlicerStore((s) => s.saveCurrentAsResinProfile);
  const deleteCustomResin = useSlicerStore((s) => s.deleteCustomResin);
  const updatePrintSettings = useSlicerStore((s) => s.updatePrintSettings);
  const supportSettings = useSlicerStore((s) => s.supportSettings);
  const setStatusMessage = useSlicerStore((s) => s.setStatusMessage);
  const configFileRef = useRef<HTMLInputElement>(null);

  // Add Custom Printer inline form state
  const [showAddPrinter, setShowAddPrinter] = useState(false);
  const [newPrnName, setNewPrnName] = useState('');
  const [newPrnBrand, setNewPrnBrand] = useState('');
  const [newPrnW, setNewPrnW] = useState(143);
  const [newPrnD, setNewPrnD] = useState(89);
  const [newPrnH, setNewPrnH] = useState(165);
  const [newPrnResX, setNewPrnResX] = useState(4096);
  const [newPrnResY, setNewPrnResY] = useState(2560);
  const [newPrnFmt, setNewPrnFmt] = useState('.ctb');

  // Save Custom Resin inline form state
  const [showSaveResin, setShowSaveResin] = useState(false);
  const [newResinName, setNewResinName] = useState('');
  const [newResinDesc, setNewResinDesc] = useState('');

  // Group built-in printers by brand
  const groupedPrinters = useMemo(() => {
    const map = new Map<string, PrinterProfile[]>();
    for (const p of PRINTER_PRESETS) {
      const b = p.brand ?? 'Outras';
      const arr = map.get(b) ?? [];
      arr.push(p);
      map.set(b, arr);
    }
    return [...map.entries()];
  }, []);

  const activeResin = useMemo(
    () =>
      BUILTIN_RESIN_PRESETS.find((r) => r.id === activeResinId) ??
      customResins.find((r) => r.id === activeResinId) ??
      BUILTIN_RESIN_PRESETS[0],
    [activeResinId, customResins]
  );

  const handleSaveCustomPrinter = () => {
    if (!newPrnName.trim()) return;
    addCustomPrinter({
      name: newPrnName,
      brand: newPrnBrand || 'Customizada',
      widthMm: Math.max(40, Number(newPrnW) || 130),
      depthMm: Math.max(40, Number(newPrnD) || 82),
      heightMm: Math.max(50, Number(newPrnH) || 160),
      resX: Math.max(640, Math.round(Number(newPrnResX) || 2560)),
      resY: Math.max(480, Math.round(Number(newPrnResY) || 1620)),
      outputFormat: newPrnFmt || '.ctb',
    });
    setNewPrnName('');
    setNewPrnBrand('');
    setShowAddPrinter(false);
  };

  const handleSaveCustomResin = () => {
    if (!newResinName.trim()) return;
    saveCurrentAsResinProfile(newResinName, newResinDesc);
    setNewResinName('');
    setNewResinDesc('');
    setShowSaveResin(false);
  };

  return (
    <div className="space-y-4">
      {/* 1. Printer Selector + Custom Printer Creator */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Printer className="w-3.5 h-3.5 text-amber-400" /> Impressora ({PRINTER_PRESETS.length + customPrinters.length})
          </label>
          <button
            onClick={() => setShowAddPrinter((v) => !v)}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-[10px] font-semibold cursor-pointer transition"
          >
            {showAddPrinter ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            {showAddPrinter ? 'Fechar' : 'Nova'}
          </button>
        </div>

        <div className="flex gap-1.5">
          <select
            value={printer.id}
            onChange={(e) => setPrinter(e.target.value)}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
          >
            {customPrinters.length > 0 && (
              <optgroup label="★ Minhas Impressoras">
                {customPrinters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.widthMm}×{p.depthMm}×{p.heightMm}mm)
                  </option>
                ))}
              </optgroup>
            )}
            {groupedPrinters.map(([brand, list]) => (
              <optgroup key={brand} label={brand}>
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.widthMm}×{p.depthMm}×{p.heightMm}mm)
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {printer.isCustom && (
            <button
              onClick={() => deleteCustomPrinter(printer.id)}
              title="Excluir impressora customizada"
              className="px-2 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Inline Custom Printer Form */}
        {showAddPrinter && (
          <div className="p-2.5 rounded-lg bg-amber-500/5 border border-amber-400/35 space-y-2">
            <div className="text-[11px] font-semibold text-amber-200">
              Cadastrar Impressora Customizada
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                placeholder="Nome (ex: Elegoo Mars 5)"
                value={newPrnName}
                onChange={(e) => setNewPrnName(e.target.value)}
                className="col-span-2 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
              />
              <div>
                <span className="text-[10px] text-slate-400 block">Largura X (mm)</span>
                <input
                  type="number"
                  step={0.1}
                  value={newPrnW}
                  onChange={(e) => setNewPrnW(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Profund. Y (mm)</span>
                <input
                  type="number"
                  step={0.1}
                  value={newPrnD}
                  onChange={(e) => setNewPrnD(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Altura Z (mm)</span>
                <input
                  type="number"
                  step={1}
                  value={newPrnH}
                  onChange={(e) => setNewPrnH(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Formato</span>
                <select
                  value={newPrnFmt}
                  onChange={(e) => setNewPrnFmt(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                >
                  <option value=".ctb">.ctb</option>
                  <option value=".ctb / .goo">.ctb / .goo</option>
                  <option value=".goo">.goo</option>
                  <option value=".pm3n">.pm3n</option>
                  <option value=".prz">.prz</option>
                </select>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Resolução X (px)</span>
                <input
                  type="number"
                  step={10}
                  value={newPrnResX}
                  onChange={(e) => setNewPrnResX(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Resolução Y (px)</span>
                <input
                  type="number"
                  step={10}
                  value={newPrnResY}
                  onChange={(e) => setNewPrnResY(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
              <span>
                Pixel XY: <strong className="text-amber-200">{(newPrnW / Math.max(1, newPrnResX)).toFixed(3)} mm</strong>
              </span>
              <button
                onClick={handleSaveCustomPrinter}
                disabled={!newPrnName.trim()}
                className="px-3 py-1 rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3 h-3" /> Salvar
              </button>
            </div>
          </div>
        )}

        <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400 space-y-1">
          <div className="flex justify-between">
            <span>Área Útil:</span>
            <span className="text-slate-200 font-mono">
              {printer.widthMm} × {printer.depthMm} × {printer.heightMm} mm
            </span>
          </div>
          <div className="flex justify-between">
            <span>Resolução LCD:</span>
            <span className="text-slate-200 font-mono">
              {printer.resX} × {printer.resY} px
            </span>
          </div>
          <div className="flex justify-between">
            <span>Precisão XY:</span>
            <span className="text-slate-200 font-mono">{printer.pixelSizeMm} mm</span>
          </div>
          <div className="flex justify-between">
            <span>Formato nativo:</span>
            <span className="text-sky-300 font-mono">{printer.outputFormat}</span>
          </div>
        </div>
      </div>

      {/* 2. Resin Profile Selector + Custom Resin Saver */}
      <div className="space-y-2 pt-2 border-t border-slate-800/80">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Droplets className="w-3.5 h-3.5 text-sky-400" /> Perfil de Resina
          </label>
          <button
            onClick={() => setShowSaveResin((v) => !v)}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[10px] font-semibold cursor-pointer transition"
          >
            {showSaveResin ? <X className="w-3 h-3" /> : <Save className="w-3 h-3" />}
            {showSaveResin ? 'Fechar' : 'Salvar Perfil'}
          </button>
        </div>

        <div className="flex gap-1.5">
          <select
            value={activeResinId}
            onChange={(e) => selectResinProfile(e.target.value)}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
          >
            {customResins.length > 0 && (
              <optgroup label="★ Meus Perfis Salvos">
                {customResins.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.settings.layerHeightMm}mm • {r.settings.normalExposureSec}s)
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Perfis Padrão de Resina">
              {BUILTIN_RESIN_PRESETS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.settings.layerHeightMm}mm • {r.settings.normalExposureSec}s)
                </option>
              ))}
            </optgroup>
          </select>
          {activeResin?.isCustom && (
            <button
              onClick={() => deleteCustomResin(activeResin.id)}
              title="Excluir perfil de resina customizado"
              className="px-2 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {activeResin && (
          <p className="text-[10px] text-slate-400 leading-snug px-0.5">
            {activeResin.description}
          </p>
        )}

        {showSaveResin && (
          <div className="p-2.5 rounded-lg bg-sky-500/5 border border-sky-400/35 space-y-2">
            <div className="text-[11px] font-semibold text-sky-200">
              Salvar Configurações Atuais como Perfil
            </div>
            <input
              type="text"
              placeholder="Nome (ex: Elegoo ABS-Like 3.0 Cinza)"
              value={newResinName}
              onChange={(e) => setNewResinName(e.target.value)}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Observação opcional (ex: 25°C, calibrada)"
              value={newResinDesc}
              onChange={(e) => setNewResinDesc(e.target.value)}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <button
              onClick={handleSaveCustomResin}
              disabled={!newResinName.trim()}
              className="w-full py-1.5 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> Salvar Perfil de Resina
            </button>
          </div>
        )}
      </div>

      {/* 3. Full Exposure & Layer Parameters */}
      <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5" /> Exposição & Camadas
        </div>

        {/* Quick Layer Height Presets */}
        <div className="grid grid-cols-4 gap-1">
          {[0.02, 0.03, 0.05, 0.1].map((lh) => (
            <button
              key={lh}
              onClick={() => updatePrintSettings({ layerHeightMm: lh })}
              className={`py-1 rounded text-[10px] font-mono font-semibold border transition cursor-pointer ${
                Math.abs(printSettings.layerHeightMm - lh) < 0.002
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {lh.toFixed(2)}mm
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Camada (mm)</label>
            <input
              type="number"
              step={0.005}
              min={0.01}
              max={0.2}
              value={printSettings.layerHeightMm}
              onChange={(e) => updatePrintSettings({ layerHeightMm: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Camadas Base</label>
            <input
              type="number"
              step={1}
              min={1}
              max={20}
              value={printSettings.bottomLayers}
              onChange={(e) => updatePrintSettings({ bottomLayers: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Exp. Normal (s)</label>
            <input
              type="number"
              step={0.1}
              min={0.5}
              max={30}
              value={printSettings.normalExposureSec}
              onChange={(e) => updatePrintSettings({ normalExposureSec: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Exp. Base (s)</label>
            <input
              type="number"
              step={1}
              min={5}
              max={120}
              value={printSettings.bottomExposureSec}
              onChange={(e) => updatePrintSettings({ bottomExposureSec: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Light-Off / Desc. (s)</label>
            <input
              type="number"
              step={0.2}
              min={0}
              max={20}
              value={printSettings.lightOffDelaySec}
              onChange={(e) => updatePrintSettings({ lightOffDelaySec: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Preço Resina (R$/L)</label>
            <input
              type="number"
              step={10}
              min={0}
              value={printSettings.resinPricePerLiter}
              onChange={(e) => updatePrintSettings({ resinPricePerLiter: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label
              className="text-[11px] text-slate-400 block mb-1"
              title="Camadas com exposição gradual entre a Base e Normal (evita delaminação)"
            >
              Cam. Transição
            </label>
            <input
              type="number"
              step={1}
              min={0}
              max={15}
              value={printSettings.transitionLayers ?? 4}
              onChange={(e) =>
                updatePrintSettings({
                  transitionLayers: Math.max(0, Math.round(Number(e.target.value))),
                })
              }
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label
              className="text-[11px] text-slate-400 block mb-1"
              title="Encolhe as camadas base em mm para eliminar pé-de-elefante e folgar encaixes"
            >
              Pé-de-Elefante (mm)
            </label>
            <input
              type="number"
              step={0.05}
              min={0}
              max={0.4}
              value={printSettings.elephantFootCompMm ?? 0}
              onChange={(e) =>
                updatePrintSettings({
                  elephantFootCompMm: Math.max(0, Math.min(0.4, Number(e.target.value))),
                })
              }
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* 4. Motion (Lift & Retract) + Anti-Aliasing (Collapsible) */}
      <CollapsibleSection
        title="Movimento Z & Anti-Aliasing"
        icon={<ArrowUpDown className="w-3.5 h-3.5" />}
        badge={`${printSettings.liftDistanceMm}mm • ${printSettings.antiAliasingLevel}x AA`}
        defaultOpen={false}
        accent="sky"
      >
        <div className="grid grid-cols-3 gap-1.5">
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Elev. 1 (mm)</label>
            <input
              type="number"
              step={0.5}
              min={2}
              max={15}
              value={printSettings.liftDistanceMm}
              onChange={(e) => updatePrintSettings({ liftDistanceMm: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Sub. 1 (mm/m)</label>
            <input
              type="number"
              step={5}
              min={20}
              max={300}
              value={printSettings.liftSpeedMmMin}
              onChange={(e) => updatePrintSettings({ liftSpeedMmMin: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Desc. 1 (mm/m)</label>
            <input
              type="number"
              step={10}
              min={40}
              max={400}
              value={printSettings.retractSpeedMmMin}
              onChange={(e) => updatePrintSettings({ retractSpeedMmMin: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100"
            />
          </div>
        </div>

        {/* Two-Stage Motion Control (TSMC) */}
        <div className="pt-1 border-t border-slate-800/70">
          <div className="flex items-center justify-between text-[10px] text-sky-300 font-semibold mb-1">
            <span>2º Estágio (TSMC — Rápido após descolar)</span>
            <span className="text-slate-500 font-normal">0 = desligado</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Elev. 2 (mm)</label>
              <input
                type="number"
                step={0.5}
                min={0}
                max={10}
                value={printSettings.liftDistance2Mm ?? 0}
                onChange={(e) =>
                  updatePrintSettings({ liftDistance2Mm: Math.max(0, Number(e.target.value)) })
                }
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Sub. 2 (mm/m)</label>
              <input
                type="number"
                step={10}
                min={40}
                max={400}
                value={printSettings.liftSpeed2MmMin ?? 180}
                onChange={(e) =>
                  updatePrintSettings({ liftSpeed2MmMin: Math.max(20, Number(e.target.value)) })
                }
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Desc. 2 (mm/m)</label>
              <input
                type="number"
                step={5}
                min={20}
                max={250}
                value={printSettings.retractSpeed2MmMin ?? 65}
                onChange={(e) =>
                  updatePrintSettings({
                    retractSpeed2MmMin: Math.max(20, Number(e.target.value)),
                  })
                }
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="pt-1">
          <label className="text-[11px] text-slate-400 block mb-1.5">
            Anti-Aliasing GPU (Exportação .ctb)
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {([1, 2, 4] as const).map((aa) => (
              <button
                key={aa}
                onClick={() => updatePrintSettings({ antiAliasingLevel: aa })}
                className={`py-1.5 rounded-md text-xs font-semibold border transition cursor-pointer ${
                  printSettings.antiAliasingLevel === aa
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {aa === 1 ? 'OFF (1x)' : `${aa}x AA`}
              </button>
            ))}
          </div>
        </div>

        {activeMetrics && (
          <div className="p-2 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] text-slate-400 space-y-1">
            <div className="flex justify-between">
              <span>Camadas ({activeMetrics.plateName}):</span>
              <span className="text-slate-200 font-mono">{activeMetrics.layerCount}</span>
            </div>
            <div className="flex justify-between">
              <span>Altura Máx:</span>
              <span className="text-slate-200 font-mono">
                {activeMetrics.maxHeightMm.toFixed(1)} mm
              </span>
            </div>
          </div>
        )}
      </CollapsibleSection>

      {/* 5. Classroom / Studio Config Sharing (.json) */}
      <CollapsibleSection
        title="Perfil de Aula / Compartilhar (.json)"
        icon={<Share2 className="w-3.5 h-3.5" />}
        badge=".json"
        defaultOpen={false}
        accent="emerald"
      >
        <p className="text-[10px] text-slate-400 leading-relaxed">
          Exporte suas configurações calibradas (impressora, resina, suportes e custos) em 1
          arquivo leve para compartilhar com alunos ou colegas.
        </p>
        <input
          ref={configFileRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const bundle = await importClassroomConfigJSON(file);
              useSlicerStore.setState({
                printer: bundle.printer,
                customPrinters: bundle.customPrinters ?? customPrinters,
                activeResinId: bundle.activeResinId ?? activeResinId,
                customResins: bundle.customResins ?? customResins,
                printSettings: bundle.printSettings,
                supportSettings: bundle.supportSettings ?? supportSettings,
                statusMessage: `Perfil de aula importado: ${bundle.printer.name} (suportes, resina e custos aplicados!)`,
              });
            } catch (err) {
              setStatusMessage(
                err instanceof Error ? err.message : 'Erro ao importar arquivo .json'
              );
            }
          }}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              exportClassroomConfigJSON({
                printer,
                customPrinters,
                activeResinId,
                customResins,
                printSettings,
                supportSettings,
              });
              setStatusMessage(`Perfil exportado (.json) para compartilhar com alunos!`);
            }}
            className="py-1.5 px-2 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" /> Exportar (.json)
          </button>
          <button
            type="button"
            onClick={() => configFileRef.current?.click()}
            className="py-1.5 px-2 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition"
          >
            <Upload className="w-3.5 h-3.5" /> Importar (.json)
          </button>
        </div>
      </CollapsibleSection>
    </div>
  );
};
