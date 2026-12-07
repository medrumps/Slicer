import React, { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { LeftToolbar } from './components/LeftToolbar';
import { Viewport3D } from './components/Viewport3D';
import { RightPanel } from './components/RightPanel';
import { SlicePreviewModal } from './components/SlicePreviewModal';
import { useSlicerStore } from './store/useSlicerStore';

export const App: React.FC = () => {
  const [sliceOpen, setSliceOpen] = useState(false);
  const statusMessage = useSlicerStore((s) => s.statusMessage);
  const loadingBanner = useSlicerStore((s) => s.loadingBanner);
  const activePlate = useSlicerStore((s) => s.plates.find((p) => p.id === s.activePlateId));

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('project') === 'fallen-angel') {
      useSlicerStore.getState().loadFallenAngelChallenge();
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const state = useSlicerStore.getState();
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) state.redo();
        else state.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        state.redo();
        return;
      }
      if (k === 'q' || e.key === 'Escape') state.setActiveTool('select');
      else if (k === 'w') state.setActiveTool('move');
      else if (k === 'e') state.setActiveTool('rotate');
      else if (k === 'r') state.setActiveTool('scale');
      else if (k === 'a')
        state.setActiveTool(state.activeTool === 'add-support' ? 'select' : 'add-support');
      else if (k === 'x')
        state.setActiveTool(state.activeTool === 'delete-support' ? 'select' : 'delete-support');
      else if (k === 'p')
        state.setActiveTool(state.activeTool === 'paint-split' ? 'select' : 'paint-split');
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.selectedSupportIds.length > 0) {
          state.selectedSupportIds.forEach((id) => state.deleteSupportById(id));
        } else if (state.selectedModelId) {
          state.deleteSelectedModel();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0f1117] text-slate-100 overflow-hidden">
      <TopBar onOpenSlice={() => setSliceOpen(true)} />
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftToolbar />
        <Viewport3D />
        <RightPanel />
      </div>
      <SlicePreviewModal open={sliceOpen} onClose={() => setSliceOpen(false)} />
      {loadingBanner && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center">
          <div className="px-6 py-5 rounded-2xl bg-[#141824] border border-sky-500/40 shadow-2xl max-w-md w-full text-center space-y-3">
            <div className="w-8 h-8 mx-auto rounded-full border-2 border-sky-400 border-t-transparent animate-spin" />
            <div className="text-sm font-bold text-white">Preparando Fallen Angel (LD-002H)</div>
            <div className="text-xs text-sky-300">{loadingBanner}</div>
          </div>
        </div>
      )}
      <footer className="h-6 bg-[#10131d] border-t border-slate-800/90 px-3 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
        <span className="truncate">{statusMessage ?? 'Pronto'}</span>
        <span className="text-slate-500">
          {activePlate?.name} • {activePlate?.models.length ?? 0} modelos •{' '}
          {activePlate?.supports.length ?? 0} suportes • Arraste .STL/.OBJ para importar
        </span>
      </footer>
    </div>
  );
};

export default App;
