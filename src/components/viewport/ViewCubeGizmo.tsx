import React, { useRef } from 'react';
import { Home } from 'lucide-react';

export type CameraSnapFace = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'iso';

interface ViewCubeGizmoProps {
  cubeRef: React.RefObject<HTMLDivElement>;
  onSnapFace: (face: CameraSnapFace) => void;
  onDragOrbitCenter: (deltaX: number, deltaY: number) => void;
}

const FACES: {
  id: CameraSnapFace;
  label: string;
  transform: string;
  accent?: string;
}[] = [
  { id: 'front', label: 'FRENTE', transform: 'translateZ(26px)' },
  { id: 'back', label: 'TRÁS', transform: 'rotateY(180deg) translateZ(26px)' },
  { id: 'right', label: 'DIR', transform: 'rotateY(90deg) translateZ(26px)' },
  { id: 'left', label: 'ESQ', transform: 'rotateY(-90deg) translateZ(26px)' },
  { id: 'top', label: 'TOPO', transform: 'rotateX(90deg) translateZ(26px)', accent: 'text-sky-300' },
  {
    id: 'bottom',
    label: 'BASE',
    transform: 'rotateX(-90deg) translateZ(26px)',
    accent: 'text-amber-300',
  },
];

/**
 * ChiTuBox / Blender-style interactive 3D ViewCube Gizmo.
 * - Synced at 60-120 FPS directly via CSS 3D matrix3d (zero extra WebGL context, zero React re-renders).
 * - Clicking any face OR dragging the cube ALWAYS orbits locked to the center of the selected piece / plate!
 */
export const ViewCubeGizmo: React.FC<ViewCubeGizmoProps> = ({
  cubeRef,
  onSnapFace,
  onDragOrbitCenter,
}) => {
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    captured: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, captured: false, startX: 0, startY: 0, lastX: 0, lastY: 0 });

  const handlePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    // Do NOT capture pointer on pointerdown — capturing early steals child button `click` events!
    dragStateRef.current = {
      active: true,
      moved: false,
      captured: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    e.stopPropagation();
    const totalMove = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
    if (totalMove > 4) {
      if (!st.captured) {
        st.captured = true;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      st.moved = true;
      onDragOrbitCenter(e.clientX - st.lastX, e.clientY - st.lastY);
    }
    st.lastX = e.clientX;
    st.lastY = e.clientY;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    st.active = false;
    if (st.captured) {
      st.captured = false;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div
      className="absolute top-12 right-3 z-20 flex flex-col items-center gap-1.5 select-none"
      title="Gizmo da Câmera (travado no centro da peça): clique em uma face ou arraste para girar"
    >
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="w-[78px] h-[78px] flex items-center justify-center rounded-2xl bg-[#121622]/75 border border-slate-700/70 backdrop-blur-md shadow-xl cursor-grab active:cursor-grabbing"
        style={{ perspective: '260px' }}
      >
        <div
          ref={cubeRef}
          className="relative w-[52px] h-[52px]"
          style={{
            transformStyle: 'preserve-3d',
            willChange: 'transform',
          }}
        >
          {FACES.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (dragStateRef.current.moved) return;
                onSnapFace(f.id);
              }}
              className={`absolute inset-0 flex items-center justify-center text-[9px] font-extrabold tracking-tight border border-sky-400/50 bg-[#182235]/95 hover:bg-sky-500/35 hover:text-white hover:border-sky-300 transition-colors cursor-pointer ${
                f.accent ?? 'text-slate-200'
              }`}
              style={{
                transform: f.transform,
                backfaceVisibility: 'hidden',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onSnapFace('iso')}
        title="Centralizar câmera na peça (Visão 3/4)"
        className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#121622]/85 hover:bg-slate-800 border border-slate-700/80 text-[9px] font-semibold text-slate-300 hover:text-sky-200 cursor-pointer transition shadow"
      >
        <Home className="w-2.5 h-2.5 text-sky-400" />
        Centro
      </button>
    </div>
  );
};
