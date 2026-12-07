import React from 'react';
import { ActiveTool, ModelInstance, ViewMode } from '../../types/slicer';
import { useSlicerStore } from '../../store/useSlicerStore';

interface ViewportOverlaysProps {
  selectionMode: 'single' | 'multi';
  selectedModel: ModelInstance | null;
  selectedModelIds: string[];
  activeTool: ActiveTool;
  viewMode: ViewMode;
  platesCount: number;
  isDraggingFile: boolean;
}

export const ViewportOverlays: React.FC<ViewportOverlaysProps> = ({
  selectionMode,
  selectedModel,
  selectedModelIds,
  activeTool,
  viewMode,
  platesCount,
  isDraggingFile,
}) => {
  return (
    <>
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
          Visão Geral Multi-Placas ({platesCount} mesas) • Clique em qualquer placa para editar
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
    </>
  );
};
