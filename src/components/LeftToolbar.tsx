import React from 'react';
import {
  MousePointer2,
  Move,
  RotateCw,
  Maximize2,
  PlusCircle,
  MinusCircle,
  CircleDot,
  Paintbrush,
  Pin,
  Ruler,
  ArrowDownToLine,
  Ban,
} from 'lucide-react';
import { useSlicerStore } from '../store/useSlicerStore';
import { ActiveTool } from '../types/slicer';

interface ToolBtnProps {
  icon: React.ReactNode;
  shortLabel: string;
  tooltip: string;
  shortcut?: string;
  active?: boolean;
  accent?: 'sky' | 'emerald' | 'rose' | 'amber' | 'violet';
  onClick: () => void;
}

const ToolBtn: React.FC<ToolBtnProps> = ({
  icon,
  shortLabel,
  tooltip,
  shortcut,
  active,
  accent = 'sky',
  onClick,
}) => {
  const activeStyles = {
    sky: 'bg-sky-500/20 text-sky-200 border-sky-400/60 shadow-sm shadow-sky-500/15',
    emerald: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60 shadow-sm shadow-emerald-500/15',
    rose: 'bg-rose-500/20 text-rose-200 border-rose-400/60 shadow-sm shadow-rose-500/15',
    amber: 'bg-amber-500/20 text-amber-200 border-amber-400/60 shadow-sm shadow-amber-500/15',
    violet: 'bg-violet-500/20 text-violet-200 border-violet-400/60 shadow-sm shadow-violet-500/15',
  }[accent];

  return (
    <button
      onClick={onClick}
      title={shortcut ? `${tooltip} (${shortcut})` : tooltip}
      className={`w-[58px] py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-1 border transition cursor-pointer ${
        active
          ? activeStyles
          : 'border-transparent text-slate-300 hover:text-white hover:bg-slate-800/80'
      }`}
    >
      {icon}
      <span className="text-[10px] font-medium leading-none tracking-tight">{shortLabel}</span>
    </button>
  );
};

export const LeftToolbar: React.FC = () => {
  const activeTool = useSlicerStore((s) => s.activeTool);
  const setActiveTool = useSlicerStore((s) => s.setActiveTool);

  const setTool = (t: ActiveTool) => setActiveTool(t);

  return (
    <aside className="w-[74px] bg-[#141824] border-r border-slate-800/90 flex flex-col items-center py-3 gap-1.5 shrink-0 z-10 select-none">
      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">
        Transformar
      </span>

      <ToolBtn
        icon={<MousePointer2 className="w-4 h-4" />}
        shortLabel="Seleção"
        tooltip="Selecionar modelo ou suporte"
        shortcut="Q"
        active={activeTool === 'select'}
        onClick={() => setTool('select')}
      />
      <ToolBtn
        icon={<Move className="w-4 h-4" />}
        shortLabel="Mover"
        tooltip="Mover modelo (Gizmo 3D)"
        shortcut="W"
        active={activeTool === 'move'}
        onClick={() => setTool('move')}
      />
      <ToolBtn
        icon={<RotateCw className="w-4 h-4" />}
        shortLabel="Girar"
        tooltip="Rotacionar modelo (Gizmo 3D)"
        shortcut="E"
        active={activeTool === 'rotate'}
        onClick={() => setTool('rotate')}
      />
      <ToolBtn
        icon={<Maximize2 className="w-4 h-4" />}
        shortLabel="Escala"
        tooltip="Escalar modelo (Gizmo 3D)"
        shortcut="R"
        active={activeTool === 'scale'}
        onClick={() => setTool('scale')}
      />
      <ToolBtn
        icon={<ArrowDownToLine className="w-4 h-4" />}
        shortLabel="Apoiar"
        tooltip="Colocar Face na Mesa (Clique na face plana para apoiar no chão)"
        shortcut="F"
        active={activeTool === 'lay-flat'}
        accent="amber"
        onClick={() => setTool(activeTool === 'lay-flat' ? 'select' : 'lay-flat')}
      />

      <div className="w-10 h-px bg-slate-800 my-1.5" />

      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">
        Editar 3D
      </span>

      <ToolBtn
        icon={<PlusCircle className="w-4 h-4" />}
        shortLabel="+ Sup."
        tooltip="Adicionar Suporte Manual (Clique no modelo)"
        shortcut="A"
        active={activeTool === 'add-support'}
        accent="emerald"
        onClick={() => setTool(activeTool === 'add-support' ? 'select' : 'add-support')}
      />
      <ToolBtn
        icon={<Pin className="w-4 h-4" />}
        shortLabel="Micro"
        tooltip="Adicionar Micro-Suporte Ultra-Fino Peça-para-Peça (Ø 0.20mm)"
        shortcut="M"
        active={activeTool === 'add-micro-support'}
        accent="emerald"
        onClick={() =>
          setTool(activeTool === 'add-micro-support' ? 'select' : 'add-micro-support')
        }
      />
      <ToolBtn
        icon={<MinusCircle className="w-4 h-4" />}
        shortLabel="- Sup."
        tooltip="Remover Suporte Manual (Clique no suporte)"
        shortcut="X"
        active={activeTool === 'delete-support'}
        accent="rose"
        onClick={() => setTool(activeTool === 'delete-support' ? 'select' : 'delete-support')}
      />
      <ToolBtn
        icon={<Ban className="w-4 h-4" />}
        shortLabel="Proibir"
        tooltip="Zona Proibida p/ Suportes (Clique para proteger rosto/detalhes • Shift+Clique limpa)"
        shortcut="B"
        active={activeTool === 'block-support'}
        accent="rose"
        onClick={() => setTool(activeTool === 'block-support' ? 'select' : 'block-support')}
      />
      <ToolBtn
        icon={<CircleDot className="w-4 h-4" />}
        shortLabel="Furo"
        tooltip="Perfurar Furo de Drenagem (Clique na peça)"
        active={activeTool === 'add-hole'}
        accent="amber"
        onClick={() => setTool(activeTool === 'add-hole' ? 'select' : 'add-hole')}
      />
      <ToolBtn
        icon={<Paintbrush className="w-4 h-4" />}
        shortLabel="Pintar"
        tooltip="Pincel de Divisão / Paint-to-Split"
        shortcut="P"
        active={activeTool === 'paint-split'}
        accent="violet"
        onClick={() => setTool(activeTool === 'paint-split' ? 'select' : 'paint-split')}
      />
      <ToolBtn
        icon={<Ruler className="w-4 h-4" />}
        shortLabel="Régua"
        tooltip="Medidor de Distância 3D ponto-a-ponto (mm)"
        shortcut="L"
        active={activeTool === 'measure'}
        accent="sky"
        onClick={() => setTool(activeTool === 'measure' ? 'select' : 'measure')}
      />
    </aside>
  );
};
