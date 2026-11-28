import React from 'react';

interface ChartDataGridOverlayProps {
  crosshairData: {
    open: string;
    high: string;
    low: string;
    close: string;
    range: string;
    pips: string;
    point: { x: number; y: number };
  } | null;
  containerWidth?: number;
}

export const ChartDataGridOverlay: React.FC<ChartDataGridOverlayProps> = ({
  crosshairData,
  containerWidth = 400,
}) => {
  if (!crosshairData) return null;

  const { open, high, low, close, range, pips, point } = crosshairData;

  return (
    <div
      data-chart-datagrid="true"
      className="pointer-events-none absolute z-[45] rounded-lg border border-[var(--vp-border)] bg-[var(--vp-surface)]/95 px-2.5 py-1.5 font-mono-tabular text-[9.5px] font-extrabold text-[var(--vp-text)] shadow-2xl backdrop-blur-md whitespace-nowrap"
      style={{
        left: Math.min(Math.max(12, point.x + 14), Math.max(100, containerWidth - 190)),
        top: Math.max(12, point.y - 40),
      }}
    >
      <div className="grid grid-cols-4 gap-2 border-b border-[var(--vp-border)] pb-1 mb-1 text-[8.5px]">
        <div>
          <span className="text-[var(--vp-muted)] block text-[7.5px]">OPEN</span>
          <span className="text-[var(--vp-text)]">{open}</span>
        </div>
        <div>
          <span className="text-[var(--vp-muted)] block text-[7.5px]">HIGH</span>
          <span className="text-[#10B981]">{high}</span>
        </div>
        <div>
          <span className="text-[var(--vp-muted)] block text-[7.5px]">LOW</span>
          <span className="text-[#F43F5E]">{low}</span>
        </div>
        <div>
          <span className="text-[var(--vp-muted)] block text-[7.5px]">CLOSE</span>
          <span className="text-[var(--vp-text)]">{close}</span>
        </div>
      </div>
      <div className="flex items-center justify-between text-[9px] gap-3">
        <span className="text-[var(--vp-muted)] uppercase tracking-wider">Candle Range:</span>
        <span className="text-[#F59E0B] font-extrabold">{range} pts ({pips}p)</span>
      </div>
    </div>
  );
};
