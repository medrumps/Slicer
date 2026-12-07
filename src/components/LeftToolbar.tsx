import React from 'react';
import {
  MousePointer2,
  Move,
  RotateCw,
  Maximize2,
  ArrowDownToLine,
  ArrowUpFromLine,
  LayoutGrid,
  Flame,
  Box,
  PlusCircle,
  MinusCircle,
  CircleDot,
  Eye,
  Compass,
  Paintbrush,
} from 'lucide-react';
import { useSlicerStore } from '../store/useSlicerStore';
import { ActiveTool } from '../types/slicer';

interface ToolBtnProps {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  accent?: 'sky' | 'emerald' | 'rose' | 'amber';
  onClick: () => void;
}

const ToolBtn: React.FC<ToolBtnProps> = ({ icon, label, active, accent = 'sky', onClick }) => {
  const activeStyles = {
    sky: 'bg-sky-500/20 text-sky-300 border-sky-500/50',
    emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
    rose: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
    amber: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
  }[accent];

  return (
    <button
      onClick={onClick}
      title={label}
      className={`w-10 h-10 rounded-lg flex flex-col items-center justify-center border transition cursor-pointer ${
        active
          ? activeStyles
          : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
      }`}
    >
      {icon}
    </button>
  );
};

export const LeftToolbar: React.FC = () => {
  const activeTool = useSlicerStore((s) => s.activeTool);
  const showOverhangHeatmap = useSlicerStore((s) => s.showOverhangHeatmap);
  const showBuildVolume = useSlicerStore((s) => s.showBuildVolume);
  const xrayMode = useSlicerStore((s) => s.xrayMode);
  const zLiftMm = useSlicerStore((s) => s.supportSettings.zLiftMm);

  const setActiveTool = useSlicerStore((s) => s.setActiveTool);
  const dropSelectedModelToBed = useSlicerStore((s) => s.dropSelectedModelToBed);
  const autoOrientSelectedModel = useSlicerStore((s) => s.autoOrientSelectedModel);
  const autoArrangeActivePlate = useSlicerStore((s) => s.autoArrangeActivePlate);
  const toggleOverhangHeatmap = useSlicerStore((s) => s.toggleOverhangHeatmap);
  const toggleBuildVolume = useSlicerStore((s) => s.toggleBuildVolume);
  const toggleXrayMode = useSlicerStore((s) => s.toggleXrayMode);

  const setTool = (t: ActiveTool) => setActiveTool(t);

  return (
    <aside className="w-14 bg-[#141824] border-r border-slate-800/90 flex flex-col items-center py-2.5 gap-1.5 shrink-0 z-10">
      <ToolBtn
        icon={<MousePointer2 className="w-4 h-4" />}
        label="Selecionar (Q)"
        active={activeTool === 'select'}
        onClick={() => setTool('select')}
      />
      <ToolBtn
        icon={<Move className="w-4 h-4" />}
        label="Mover (W)"
        active={activeTool === 'move'}
        onClick={() => setTool('move')}
      />
      <ToolBtn
        icon={<RotateCw className="w-4 h-4" />}
        label="Rotacionar (E)"
        active={activeTool === 'rotate'}
        onClick={() => setTool('rotate')}
      />
      <ToolBtn
        icon={<Maximize2 className="w-4 h-4" />}
        label="Escalar (R)"
        active={activeTool === 'scale'}
        onClick={() => setTool('scale')}
      />

      <div className="w-7 h-px bg-slate-800 my-1" />

      <ToolBtn
        icon={<Compass className="w-4 h-4" />}
        label="Rotação Ideal Automática (estilo Lychee)"
        accent="amber"
        onClick={() => autoOrientSelectedModel(false)}
      />
      <ToolBtn
        icon={<ArrowDownToLine className="w-4 h-4" />}
        label="Apoiar na Mesa (Z = 0)"
        onClick={() => dropSelectedModelToBed(0)}
      />
      <ToolBtn
        icon={<ArrowUpFromLine className="w-4 h-4" />}
        label={`Elevar +${zLiftMm}mm para Suportes`}
        onClick={() => dropSelectedModelToBed(zLiftMm)}
      />
      <ToolBtn
        icon={<LayoutGrid className="w-4 h-4" />}
        label="Auto-organizar Placa"
        onClick={autoArrangeActivePlate}
      />

      <div className="w-7 h-px bg-slate-800 my-1" />

      <ToolBtn
        icon={<PlusCircle className="w-4 h-4" />}
        label="Adicionar Suporte Manual (Clique no modelo)"
        active={activeTool === 'add-support'}
        accent="emerald"
        onClick={() => setTool(activeTool === 'add-support' ? 'select' : 'add-support')}
      />
      <ToolBtn
        icon={<MinusCircle className="w-4 h-4" />}
        label="Remover Suporte (Clique no suporte)"
        active={activeTool === 'delete-support'}
        accent="rose"
        onClick={() => setTool(activeTool === 'delete-support' ? 'select' : 'delete-support')}
      />

      <ToolBtn
        icon={<CircleDot className="w-4 h-4" />}
        label="Perfurar Furo de Drenagem (Clique na peça)"
        active={activeTool === 'add-hole'}
        accent="amber"
        onClick={() => setTool(activeTool === 'add-hole' ? 'select' : 'add-hole')}
      />
      <ToolBtn
        icon={<Paintbrush className="w-4 h-4" />}
        label="Pincel de Divisão / Paint-to-Split (P)"
        active={activeTool === 'paint-split'}
        accent="rose"
        onClick={() => setTool(activeTool === 'paint-split' ? 'select' : 'paint-split')}
      />

      <div className="w-7 h-px bg-slate-800 my-1" />

      <ToolBtn
        icon={<Eye className="w-4 h-4" />}
        label="Modo Raio-X (Ver Cavidade Interna)"
        active={xrayMode}
        accent="sky"
        onClick={toggleXrayMode}
      />
      <ToolBtn
        icon={<Flame className="w-4 h-4" />}
        label="Mapa de Calor de Overhangs"
        active={showOverhangHeatmap}
        accent="amber"
        onClick={toggleOverhangHeatmap}
      />
      <ToolBtn
        icon={<Box className="w-4 h-4" />}
        label="Mostrar/Ocultar Volume da Impressora"
        active={showBuildVolume}
        onClick={toggleBuildVolume}
      />
    </aside>
  );
};
