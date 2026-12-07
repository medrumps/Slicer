import React from 'react';
import { Sliders } from 'lucide-react';
import { useSlicerStore } from '../../store/useSlicerStore';
import { PlateMetrics, PRINTER_PRESETS } from '../../types/slicer';

interface PrinterTabProps {
  activeMetrics: PlateMetrics | undefined;
}

export const PrinterTab: React.FC<PrinterTabProps> = ({ activeMetrics }) => {
  const printer = useSlicerStore((s) => s.printer);
  const printSettings = useSlicerStore((s) => s.printSettings);
  const setPrinter = useSlicerStore((s) => s.setPrinter);
  const updatePrintSettings = useSlicerStore((s) => s.updatePrintSettings);

  return (
    <div className="space-y-4">
      <div>
        <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1.5">
          Perfil da Impressora
        </label>
        <select
          value={printer.id}
          onChange={(e) => setPrinter(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
        >
          {PRINTER_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.widthMm}×{p.depthMm}×{p.heightMm}mm)
            </option>
          ))}
        </select>
        <div className="mt-2 p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400 space-y-1">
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

      <div className="space-y-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5" /> Parâmetros de Resina & Tempo
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Camada (mm)</label>
            <input
              type="number"
              step={0.01}
              min={0.01}
              max={0.2}
              value={printSettings.layerHeightMm}
              onChange={(e) => updatePrintSettings({ layerHeightMm: Number(e.target.value) })}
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
            <label className="text-[11px] text-slate-400 block mb-1">Exp. Normal (s)</label>
            <input
              type="number"
              step={0.1}
              min={0.5}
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
              value={printSettings.bottomExposureSec}
              onChange={(e) => updatePrintSettings({ bottomExposureSec: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
            />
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
                    : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {aa === 1 ? 'OFF (1x)' : `${aa}x AA`}
              </button>
            ))}
          </div>
        </div>

        {activeMetrics && (
          <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400 space-y-1">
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
      </div>
    </div>
  );
};
