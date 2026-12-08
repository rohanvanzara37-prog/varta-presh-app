import React from 'react';
import { EyeOff, Lock, RotateCcw, Unlock, X } from 'lucide-react';
import type { AutoDrawingItem, AutoDrawingOverride } from '../utils/autoDrawingsEngine';

const EDIT_SWATCHES = ['#F59E0B', '#10B981', '#F43F5E', '#0284C7', '#C084FC'];

interface AutoDrawingEditBarProps {
  drawing: AutoDrawingItem;
  onUpdate: (id: string, patch: Partial<AutoDrawingOverride>) => void;
  onReset: (id: string) => void;
  onDone: () => void;
  className?: string;
}

export const AutoDrawingEditBar: React.FC<AutoDrawingEditBarProps> = ({
  drawing,
  onUpdate,
  onReset,
  onDone,
  className = 'top-10 left-1/2 -translate-x-1/2',
}) => {
  return (
    <div
      data-autodraw-ui="true"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={`absolute ${className} z-[36] max-w-[calc(100%-16px)] overflow-x-auto no-scrollbar inline-flex items-center gap-1 rounded-full border border-[var(--vp-border)] bg-[var(--vp-surface)]/95 px-2 py-1 shadow-lg backdrop-blur-md`}
    >
      <span
        className="inline-flex items-center gap-1 text-[9.5px] font-extrabold text-[var(--vp-text)] whitespace-nowrap pr-0.5"
        title={`${drawing.label}${drawing.edited ? ' (Edited)' : ''}`}
      >
        <span
          className="h-2 w-2 rounded-full shrink-0"
          style={{ backgroundColor: drawing.color }}
        />
        <span className="max-w-[92px] truncate">{drawing.label}</span>
        {drawing.edited && (
          <span className="text-[8px] font-bold text-[#F59E0B]">*</span>
        )}
      </span>

      <span className="h-3.5 w-[1px] bg-[var(--vp-border)] shrink-0" />

      {/* Color Swatches */}
      <div className="inline-flex items-center gap-1 shrink-0">
        {EDIT_SWATCHES.map((hex) => {
          const active = drawing.color.toUpperCase() === hex;
          return (
            <button
              key={hex}
              type="button"
              aria-label={`Set color ${hex}`}
              onClick={() => onUpdate(drawing.id, { color: hex })}
              className={`h-3.5 w-3.5 rounded-full border cursor-pointer transition-transform active:scale-90 ${
                active
                  ? 'border-[var(--vp-text)] scale-110'
                  : 'border-transparent opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: hex }}
            />
          );
        })}
      </div>

      <span className="h-3.5 w-[1px] bg-[var(--vp-border)] shrink-0" />

      {/* Solid / Dashed Toggle */}
      <button
        type="button"
        onClick={() => onUpdate(drawing.id, { dashed: !drawing.dashed })}
        title={drawing.dashed ? 'Switch to Solid Line' : 'Switch to Dashed Line'}
        className="rounded-md border border-[var(--vp-border)] bg-[var(--vp-elevated)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--vp-text)] hover:border-[var(--vp-accent)] cursor-pointer whitespace-nowrap"
      >
        {drawing.dashed ? 'Dashed' : 'Solid'}
      </button>

      {/* Lock / Unlock */}
      <button
        type="button"
        onClick={() => onUpdate(drawing.id, { locked: !drawing.locked })}
        title={drawing.locked ? 'Unlock Position' : 'Lock Position'}
        aria-label={drawing.locked ? 'Unlock Drawing' : 'Lock Drawing'}
        className={`inline-flex h-5 w-5 items-center justify-center rounded-md border cursor-pointer ${
          drawing.locked
            ? 'border-[var(--vp-primary)] bg-[var(--vp-primary)] text-[var(--vp-primary-fg)]'
            : 'border-[var(--vp-border)] bg-[var(--vp-elevated)] text-[var(--vp-text)] hover:border-[var(--vp-accent)]'
        }`}
      >
        {drawing.locked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
      </button>

      {/* Reset Single Drawing */}
      {(drawing.edited || drawing.locked) && (
        <button
          type="button"
          onClick={() => onReset(drawing.id)}
          title="Reset to Auto-Detected Geometry"
          aria-label="Reset Drawing"
          className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-[var(--vp-border)] bg-[var(--vp-elevated)] text-[#0284C7] hover:border-[#0284C7] cursor-pointer"
        >
          <RotateCcw className="h-2.5 w-2.5" />
        </button>
      )}

      {/* Hide Drawing */}
      <button
        type="button"
        onClick={() => {
          onUpdate(drawing.id, { hidden: true });
          onDone();
        }}
        title="Hide This Auto-Drawing"
        aria-label="Hide Drawing"
        className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-[var(--vp-border)] bg-[var(--vp-elevated)] text-[#F43F5E] hover:border-[#F43F5E] cursor-pointer"
      >
        <EyeOff className="h-2.5 w-2.5" />
      </button>

      {/* Deselect */}
      <button
        type="button"
        onClick={onDone}
        title="Done Editing"
        aria-label="Close Edit Toolbar"
        className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-[var(--vp-border)] bg-[var(--vp-elevated)] text-[var(--vp-text)] hover:text-[#F59E0B] cursor-pointer"
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </div>
  );
};
