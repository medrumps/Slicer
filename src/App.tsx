import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { LeftToolbar } from './components/LeftToolbar';
import { Viewport3D } from './components/Viewport3D';
import { RightPanel } from './components/RightPanel';
import { useSlicerStore } from './store/useSlicerStore';
import {
  AutoSaveSnapshot,
  clearAutoSaveSnapshot,
  hydrateAutoSaveGeometries,
  loadAutoSaveSnapshot,
  saveAutoSaveSnapshot,
} from './engine/autoSaveDB';

const SlicePreviewModal = lazy(() =>
  import('./components/SlicePreviewModal').then((m) => ({ default: m.SlicePreviewModal }))
);
const OnboardingTutorialModal = lazy(() =>
  import('./components/OnboardingTutorialModal').then((m) => ({
    default: m.OnboardingTutorialModal,
  }))
);

const TUTORIAL_STORAGE_KEY = 'resinflow_tutorial_seen_v1';

export const App: React.FC = () => {
  const [sliceOpen, setSliceOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TUTORIAL_STORAGE_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const statusMessage = useSlicerStore((s) => s.statusMessage);
  const loadingBanner = useSlicerStore((s) => s.loadingBanner);
  const loadingTitle = useSlicerStore((s) => s.loadingTitle);
  const loadingProgress = useSlicerStore((s) => s.loadingProgress);
  const activePlate = useSlicerStore((s) => s.plates.find((p) => p.id === s.activePlateId));
  const plates = useSlicerStore((s) => s.plates);
  const [recoverySnap, setRecoverySnap] = useState<AutoSaveSnapshot | null>(null);
  const didMountPlatesRef = useRef(false);

  // Check IndexedDB on startup for an unsaved session recovery
  useEffect(() => {
    let cancelled = false;
    loadAutoSaveSnapshot().then((snap) => {
      if (cancelled || !snap || snap.modelCount === 0) return;
      setRecoverySnap(snap);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced background auto-save to IndexedDB whenever plates/models/supports change after boot
  useEffect(() => {
    if (!didMountPlatesRef.current) {
      didMountPlatesRef.current = true;
      return;
    }
    const modelCount = plates.reduce((sum, p) => sum + p.models.length, 0);
    if (modelCount === 0) return;
    const timer = window.setTimeout(() => {
      const s = useSlicerStore.getState();
      void saveAutoSaveSnapshot({
        printer: s.printer,
        printSettings: s.printSettings,
        supportSettings: s.supportSettings,
        activePlateId: s.activePlateId,
        plates: s.plates,
      }).catch(() => {
        // ignore quota/private-mode errors
      });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [plates]);

  const handleRestoreAutoSave = () => {
    if (!recoverySnap) return;
    hydrateAutoSaveGeometries(recoverySnap);
    useSlicerStore.setState({
      printer: recoverySnap.printer,
      printSettings: recoverySnap.printSettings,
      supportSettings: recoverySnap.supportSettings,
      activePlateId: recoverySnap.activePlateId,
      plates: recoverySnap.plates,
      selectedModelId: recoverySnap.plates[0]?.models[0]?.id ?? null,
      selectedModelIds: recoverySnap.plates[0]?.models[0]
        ? [recoverySnap.plates[0].models[0].id]
        : [],
      selectedSupportIds: [],
      statusMessage: `Projeto recuperado automaticamente (${recoverySnap.modelCount} ${
        recoverySnap.modelCount === 1 ? 'peça' : 'peças'
      }, ${recoverySnap.plateCount} ${recoverySnap.plateCount === 1 ? 'placa' : 'placas'}).`,
    });
    setRecoverySnap(null);
  };

  const handleDiscardAutoSave = () => {
    setRecoverySnap(null);
    void clearAutoSaveSnapshot();
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('project') === 'fallen-angel') {
      useSlicerStore.getState().loadFallenAngelChallenge();
    }
  }, []);

  // Prevent browser from navigating away if a file is dropped anywhere in the window
  useEffect(() => {
    const onWinDragOver = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    };
    const onWinDrop = (e: DragEvent) => {
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        const dropped = Array.from(e.dataTransfer.files);
        void useSlicerStore.getState().importFiles(dropped);
      }
    };
    window.addEventListener('dragover', onWinDragOver);
    window.addEventListener('drop', onWinDrop);
    return () => {
      window.removeEventListener('dragover', onWinDragOver);
      window.removeEventListener('drop', onWinDrop);
    };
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
      if ((e.ctrlKey || e.metaKey) && k === 'c') {
        e.preventDefault();
        state.copySelectedModels();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'v') {
        e.preventDefault();
        state.pasteClipboardModels();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'd') {
        e.preventDefault();
        state.duplicateSelectedModel();
        return;
      }
      if (k === 'q' || e.key === 'Escape') {
        state.setActiveTool('select');
        state.clearSupportSelection();
      } else if (state.selectedSupportIds.length > 0 && k === '1') state.setActiveSupportSection('tip');
      else if (state.selectedSupportIds.length > 0 && k === '2') state.setActiveSupportSection('branch');
      else if (state.selectedSupportIds.length > 0 && k === '3') state.setActiveSupportSection('trunk');
      else if (state.selectedSupportIds.length > 0 && k === '4') state.setActiveSupportSection('base');
      else if (k === 'w') state.setActiveTool('move');
      else if (k === 'e') state.setActiveTool('rotate');
      else if (k === 'r') state.setActiveTool('scale');
      else if (k === 'a')
        state.setActiveTool(state.activeTool === 'add-support' ? 'select' : 'add-support');
      else if (k === 'm')
        state.setActiveTool(
          state.activeTool === 'add-micro-support' ? 'select' : 'add-micro-support'
        );
      else if (k === 'x')
        state.setActiveTool(state.activeTool === 'delete-support' ? 'select' : 'delete-support');
      else if (k === 'p')
        state.setActiveTool(state.activeTool === 'paint-split' ? 'select' : 'paint-split');
      else if (k === 'l')
        state.setActiveTool(state.activeTool === 'measure' ? 'select' : 'measure');
      else if (k === 'f')
        state.setActiveTool(state.activeTool === 'lay-flat' ? 'select' : 'lay-flat');
      else if (k === 'b')
        state.setActiveTool(state.activeTool === 'block-support' ? 'select' : 'block-support');
      else if (k === 'g' && state.selectedSupportIds.length > 0)
        state.setActiveTool(state.activeTool === 'add-branch' ? 'select' : 'add-branch');
      else if (k === 'h') state.cycleSupportVisibility();
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const activePl = state.plates.find((p) => p.id === state.activePlateId);
        let maxY = 40;
        for (const m of activePl?.models ?? []) {
          const topY = m.position[1] + (m.baseSize[1] * Math.abs(m.scale[1])) / 2;
          if (topY > maxY) maxY = topY;
        }
        const oneLayerPct = (Math.max(0.01, state.printSettings.layerHeightMm) / (maxY + 2)) * 100;
        const delta = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1);
        state.setClippingPercent(state.clippingPercent + delta * oneLayerPct);
      }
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
      <TopBar
        onOpenSlice={() => setSliceOpen(true)}
        onOpenTutorial={() => setTutorialOpen(true)}
      />
      {recoverySnap && (
        <div className="bg-amber-500/15 border-b border-amber-500/40 px-4 py-1.5 flex items-center justify-between gap-3 text-xs">
          <div className="text-amber-100 flex items-center gap-2 truncate">
            <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
            <span>
              <strong>Auto-Save encontrado:</strong> {recoverySnap.modelCount}{' '}
              {recoverySnap.modelCount === 1 ? 'peça' : 'peças'} em {recoverySnap.plateCount}{' '}
              {recoverySnap.plateCount === 1 ? 'placa' : 'placas'} (salvo em{' '}
              {new Date(recoverySnap.savedAt).toLocaleString('pt-BR')}).
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRestoreAutoSave}
              className="px-2.5 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] cursor-pointer transition"
            >
              Recuperar Projeto
            </button>
            <button
              type="button"
              onClick={handleDiscardAutoSave}
              className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer transition"
            >
              Descartar
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftToolbar />
        <Viewport3D />
        <RightPanel />
      </div>
      <Suspense fallback={null}>
        {sliceOpen && <SlicePreviewModal open={sliceOpen} onClose={() => setSliceOpen(false)} />}
        {tutorialOpen && (
          <OnboardingTutorialModal open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
        )}
      </Suspense>
      {loadingBanner && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center">
          <div className="px-6 py-5 rounded-2xl bg-[#141824] border border-violet-500/40 shadow-2xl max-w-md w-full text-center space-y-3">
            <div className="relative w-10 h-10 mx-auto">
              <div className="absolute inset-0 rounded-full border-2 border-violet-500/25" />
              <div className="absolute inset-0 rounded-full border-2 border-violet-400 border-t-transparent animate-spin" />
              {loadingProgress != null && (
                <span className="absolute inset-0 flex items-center justify-center text-[10px] font-mono font-bold text-violet-200">
                  {Math.round(loadingProgress)}%
                </span>
              )}
            </div>
            <div className="text-sm font-bold text-white">
              {loadingTitle ?? 'Processando...'}
            </div>
            <div className="text-xs text-violet-200/90">{loadingBanner}</div>
            {loadingProgress != null && (
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-violet-500 via-sky-400 to-emerald-400 transition-all duration-200 ease-out"
                  style={{ width: `${Math.max(4, Math.min(100, loadingProgress))}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}
      <footer className="h-6 bg-[#10131d] border-t border-slate-800/90 px-3 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
        <span className="truncate">{statusMessage ?? 'Pronto'}</span>
        <span className="text-slate-500">
          {activePlate?.name} • {activePlate?.models.length ?? 0} modelos •{' '}
          {activePlate?.supports.length ?? 0} suportes • Arraste .STL/.OBJ/.CHITUBOX para importar
        </span>
      </footer>
    </div>
  );
};

export default App;
