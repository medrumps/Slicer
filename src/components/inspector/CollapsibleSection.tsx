import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface CollapsibleSectionProps {
  title: string;
  icon?: React.ReactNode;
  badge?: string;
  defaultOpen?: boolean;
  accent?: 'emerald' | 'sky' | 'amber' | 'violet' | 'fuchsia' | 'slate';
  children: React.ReactNode;
}

const ACCENT_STYLES: Record<NonNullable<CollapsibleSectionProps['accent']>, string> = {
  emerald: 'text-emerald-300',
  sky: 'text-sky-300',
  amber: 'text-amber-300',
  violet: 'text-violet-300',
  fuchsia: 'text-fuchsia-300',
  slate: 'text-slate-200',
};

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  icon,
  badge,
  defaultOpen = false,
  accent = 'slate',
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-lg bg-slate-900/70 border border-slate-800/90 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-800/50 transition cursor-pointer select-none"
      >
        <span
          className={`flex items-center gap-1.5 text-[11px] font-semibold tracking-wide truncate ${ACCENT_STYLES[accent]}`}
        >
          {icon}
          <span className="truncate">{title}</span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          {badge && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-[10px] font-mono text-slate-300">
              {badge}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {open && (
        <div className="px-2.5 pb-2.5 pt-2 border-t border-slate-800/80 space-y-2.5">
          {children}
        </div>
      )}
    </div>
  );
};
