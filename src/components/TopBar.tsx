import React, { useRef, useState } from 'react';
import {
  Box,
  Download,
  FolderOpen,
  LayoutGrid,
  Plus,
  Printer,
  Trash2,
  Copy,
  ChevronDown,
  Cpu,
  Undo2,
  Redo2,
  Save,
  FolderInput,
  HelpCircle,
} from 'lucide-react';
import { useSlicerStore } from '../store/useSlicerStore';
import { exportPlateToSTL } from '../engine/geometryUtils';

interface TopBarProps {
  onOpenSlice: () => void;
  onOpenTutorial: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenSlice, onOpenTutorial }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const [demoMenuOpen, setDemoMenuOpen] = useState(false);

  const printer = useSlicerStore((s) => s.printer);
  const plates = useSlicerStore((s) => s.plates);
  const activePlateId = useSlicerStore((s) => s.activePlateId);
  const viewMode = useSlicerStore((s) => s.viewMode);
  const canUndo = useSlicerStore((s) => s.historyPast.length > 0);
  const canRedo = useSlicerStore((s) => s.historyFuture.length > 0);

  const setActivePlate = useSlicerStore((s) => s.setActivePlate);
  const setViewMode = useSlicerStore((s) => s.setViewMode);
  const addPlate = useSlicerStore((s) => s.addPlate);
  const duplicatePlate = useSlicerStore((s) => s.duplicatePlate);
  const removePlate = useSlicerStore((s) => s.removePlate);
  const importFiles = useSlicerStore((s) => s.importFiles);
  const addDemoModel = useSlicerStore((s) => s.addDemoModel);
  const loadFallenAngelChallenge = useSlicerStore((s) => s.loadFallenAngelChallenge);
  const undo = useSlicerStore((s) => s.undo);
  const redo = useSlicerStore((s) => s.redo);
  const saveProject = useSlicerStore((s) => s.saveProject);
  const loadProject = useSlicerStore((s) => s.loadProject);

  const activePlate = plates.find((p) => p.id === activePlateId);

  return (
    <header className="h-12 bg-[#141824] border-b border-slate-800/90 flex items-center justify-between px-3 gap-3 shrink-0 z-20">
      {/* Brand + Printer Badge */}
      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-2 pr-3 border-r border-slate-800">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-500 to-emerald-500 flex items-center justify-center shadow-sm shadow-sky-500/20">
            <Box className="w-4 h-4 text-slate-950 stroke-[2.5]" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-bold tracking-tight text-white">ResinFlow</div>
            <div className="text-[10px] text-slate-400">Multi-Plate SLA</div>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900/80 border border-slate-800 text-xs text-slate-300">
          <Printer className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-medium">{printer.name}</span>
          <span className="text-slate-500 text-[11px]">
            {printer.widthMm}×{printer.depthMm}×{printer.heightMm}mm
          </span>
        </div>
      </div>

      {/* Multi-Plate Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto flex-1 min-w-0 justify-center py-1">
        <button
          onClick={() => setViewMode(viewMode === 'overview' ? 'single' : 'overview')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer shrink-0 ${
            viewMode === 'overview'
              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
              : 'bg-slate-800/60 text-slate-300 hover:bg-slate-800 border border-transparent'
          }`}
          title="Ver todas as placas lado a lado em 3D"
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Todas ({plates.length})</span>
        </button>

        <div className="w-px h-5 bg-slate-800 mx-1" />

        {plates.map((plate) => {
          const active = viewMode === 'single' && plate.id === activePlateId;
          return (
            <div
              key={plate.id}
              className={`group flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-md text-xs font-medium transition shrink-0 border ${
                active
                  ? 'bg-slate-800 text-white border-sky-500/50'
                  : 'bg-slate-900/50 text-slate-400 border-slate-800/80 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <button
                onClick={() => setActivePlate(plate.id)}
                className="flex items-center gap-1.5 cursor-pointer"
              >
                <span>{plate.name}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-950/70 text-slate-400">
                  {plate.models.length}
                </span>
              </button>
              <button
                onClick={() => duplicatePlate(plate.id)}
                title="Duplicar placa"
                className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-sky-300 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
              </button>
              {plates.length > 1 && (
                <button
                  onClick={() => removePlate(plate.id)}
                  title="Remover placa"
                  className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          onClick={addPlate}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-300 hover:text-white bg-slate-800/60 hover:bg-slate-700/70 transition cursor-pointer shrink-0"
          title="Adicionar nova placa ao projeto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Nova Placa</span>
        </button>
      </div>

      {/* Right Actions: Undo/Redo, Project Save/Load, Import, Demos, Export */}
      <div className="flex items-center gap-1.5">
        <div className="hidden lg:flex items-center gap-0.5 pr-1.5 border-r border-slate-800">
          <button
            onClick={undo}
            disabled={!canUndo}
            title="Desfazer (Ctrl+Z)"
            className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            title="Refazer (Ctrl+Y)"
            className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={saveProject}
            title="Salvar projeto completo (.resinflow)"
            className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 text-emerald-400" />
          </button>
          <button
            onClick={() => projectInputRef.current?.click()}
            title="Abrir projeto salvo (.resinflow)"
            className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <FolderInput className="w-3.5 h-3.5 text-amber-400" />
          </button>
        </div>

        <input
          ref={projectInputRef}
          type="file"
          accept=".resinflow,application/json"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.[0]) loadProject(e.target.files[0]);
            e.target.value = '';
          }}
        />

        <input
          ref={fileInputRef}
          type="file"
          accept=".stl,.obj,.chitubox,.lys,.lyt,.ctp"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) importFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <button
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition cursor-pointer"
          title="Importar modelos .STL, .OBJ ou projetos .CHITUBOX / .LYS (Lychee) / .CTP"
        >
          <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
          <span>Importar 3D / .lys</span>
        </button>

        {/* Built-in demo models dropdown */}
        <div className="relative">
          <button
            onClick={() => setDemoMenuOpen((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800/70 hover:bg-slate-700 text-xs font-medium text-slate-300 transition cursor-pointer"
          >
            <span>+ Demo</span>
            <ChevronDown className="w-3 h-3" />
          </button>
          {demoMenuOpen && (
            <div className="absolute right-0 mt-1 w-60 rounded-lg bg-[#181d2c] border border-slate-700 shadow-xl py-1 z-50">
              {import.meta.env.DEV && (
                <button
                  onClick={() => {
                    setDemoMenuOpen(false);
                    loadFallenAngelChallenge();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-slate-700/70 border-b border-slate-700/70 cursor-pointer"
                >
                  ★ Fallen Angel 250mm (9 peças / 5 placas)
                </button>
              )}
              <button
                onClick={() => {
                  addDemoModel('miniature-bust');
                  setDemoMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700/70 cursor-pointer"
              >
                Busto Miniatura (Overhangs)
              </button>
              <button
                onClick={() => {
                  addDemoModel('overhang-arch');
                  setDemoMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700/70 cursor-pointer"
              >
                Arco Teste (Ilha Central)
              </button>
              <button
                onClick={() => {
                  addDemoModel('calibration-cube');
                  setDemoMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700/70 cursor-pointer"
              >
                Cubo Calibração 10mm (1 mL)
              </button>
              <button
                onClick={() => {
                  addDemoModel('resin-calibration');
                  setDemoMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-xs text-emerald-300 hover:bg-slate-700/70 cursor-pointer border-t border-slate-700/60"
              >
                Placa Calibração de Resina (40×24mm)
              </button>
            </div>
          )}
        </div>

        <button
          onClick={() => activePlate && exportPlateToSTL(activePlate)}
          disabled={!activePlate || activePlate.models.length === 0}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 transition cursor-pointer"
          title="Exporta a placa atual (modelos + suportes) em .STL"
        >
          <Download className="w-3.5 h-3.5 text-slate-300" />
          <span className="hidden lg:inline">STL</span>
        </button>

        <button
          onClick={onOpenSlice}
          disabled={!activePlate || activePlate.models.length === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-gradient-to-r from-sky-500 to-emerald-500 hover:brightness-110 disabled:opacity-40 text-xs font-bold text-slate-950 shadow-sm shadow-sky-500/20 transition cursor-pointer"
          title="Fatiar na GPU, inspecionar camadas/ilhas e exportar .ctb para a impressora"
        >
          <Cpu className="w-3.5 h-3.5" />
          <span>Fatiar (.ctb)</span>
        </button>

        <button
          onClick={onOpenTutorial}
          className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-xs font-medium text-sky-300 hover:text-white transition cursor-pointer"
          title="Rever tutorial de como usar o ResinFlow"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Tutorial</span>
        </button>
      </div>
    </header>
  );
};
