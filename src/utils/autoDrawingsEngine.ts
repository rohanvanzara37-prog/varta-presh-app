import type { UTCTimestamp } from 'lightweight-charts';
import type {
  ChartStructureOverlayData,
  TerminalCandle,
} from './chartAnalysis';
import type {
  FibConfluenceData,
  LiquidityPool,
  ZoneMitigationItem,
} from './institutionalEngine';

export type AutoDrawingCategory =
  | 'patterns'
  | 'trendlines'
  | 'channels'
  | 'sr'
  | 'fib'
  | 'order_blocks'
  | 'fvg'
  | 'structure'
  | 'liquidity';

export type AutoDrawingKind =
  | 'pattern'
  | 'trendline'
  | 'channel'
  | 'sr'
  | 'fib'
  | 'zone'
  | 'structure_break'
  | 'liquidity_line'
  | 'liquidity_sweep';

export interface AutoDrawingPolyline {
  points: Array<{ time: UTCTimestamp; price: number }>;
  color: string;
  dashed?: boolean;
  width?: number;
}

export interface AutoDrawingItem {
  id: string;
  category: AutoDrawingCategory;
  kind: AutoDrawingKind;
  label: string;
  subLabel?: string;
  bias?: 'Bullish' | 'Bearish' | 'Neutral' | 'Breakout';
  color: string;
  dashed?: boolean;
  locked: boolean;
  edited: boolean;
  t1: UTCTimestamp;
  p1: number;
  t2: UTCTimestamp;
  p2: number;
  p3?: number; // channel lower start price
  direction?: 'UP' | 'DOWN' | 'bull' | 'bear';
  mitigated?: boolean;
  fillPct?: number;
  touches?: number;
  polylines?: AutoDrawingPolyline[];
  badgePoint?: { time: UTCTimestamp; price: number; position: 'above' | 'below' };
  fibLevels?: Array<{ ratio: number; label: string; price: number; isEquilibrium?: boolean }>;
}

export interface AutoDrawingOverride {
  t1?: UTCTimestamp;
  p1?: number;
  t2?: UTCTimestamp;
  p2?: number;
  p3?: number;
  priceDelta?: number; // used for shifting multi-point patterns vertically
  color?: string;
  dashed?: boolean;
  locked?: boolean;
  hidden?: boolean;
}

export type AutoDrawingOverridesMap = Record<string, AutoDrawingOverride>;
export type ScopedAutoDrawingOverrides = Record<string, AutoDrawingOverridesMap>;

export interface AutoDrawingConfig {
  enabled: boolean;
  categories: Record<AutoDrawingCategory, boolean>;
}

export const AUTO_DRAW_CATEGORIES_META: Array<{
  id: AutoDrawingCategory;
  label: string;
  sub: string;
  accent: string;
}> = [
  { id: 'order_blocks', label: 'Order Blocks', sub: 'Bullish / Bearish Supply & Demand OB', accent: '#10B981' },
  { id: 'fvg', label: 'Fair Value Gaps', sub: 'Imbalance / FVG Mitigation Zones', accent: '#089981' },
  { id: 'structure', label: 'BOS & CHoCH', sub: 'Market Structure Shifts', accent: '#0284C7' },
  { id: 'liquidity', label: 'Liquidity Sweeps', sub: 'EQH/EQL Pools & Stop Sweeps', accent: '#F43F5E' },
  { id: 'patterns', label: 'Chart Patterns', sub: 'Triangles, Wedges, H&S, Flags', accent: '#F59E0B' },
  { id: 'trendlines', label: 'Trendlines', sub: 'Dynamic Swing Trendlines', accent: '#10B981' },
  { id: 'channels', label: 'Price Channels', sub: 'Ascending / Descending / Range', accent: '#0284C7' },
  { id: 'sr', label: 'Support & Resistance', sub: 'Clustered Pivot R1/R2 & S1/S2', accent: '#00E5FF' },
  { id: 'fib', label: 'Fibonacci Retrace', sub: 'Dynamic Swing 38.2%–78.6%', accent: '#C084FC' },
];

export const DEFAULT_AUTO_DRAW_CONFIG: AutoDrawingConfig = {
  enabled: false,
  categories: {
    patterns: false,
    trendlines: false,
    channels: false,
    sr: false,
    fib: false,
    order_blocks: false,
    fvg: false,
    structure: false,
    liquidity: false,
  },
};

const AUTO_DRAW_CFG_KEY = 'tredaura_auto_drawings_cfg_v5';
const AUTO_DRAW_EDITS_KEY = 'tredaura_auto_drawings_edits_v1';

export function loadAutoDrawConfig(): AutoDrawingConfig {
  try {
    const raw = localStorage.getItem(AUTO_DRAW_CFG_KEY);
    if (!raw) return DEFAULT_AUTO_DRAW_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AutoDrawingConfig> & {
      categories?: Record<string, boolean>;
    };
    const legacyZones = parsed.categories?.zones;
    return {
      enabled: Boolean(parsed.enabled),
      categories: {
        ...DEFAULT_AUTO_DRAW_CONFIG.categories,
        ...(typeof legacyZones === 'boolean'
          ? { order_blocks: legacyZones, fvg: legacyZones }
          : {}),
        ...(parsed.categories ?? {}),
      },
    };
  } catch {
    return DEFAULT_AUTO_DRAW_CONFIG;
  }
}

export function saveAutoDrawConfig(cfg: AutoDrawingConfig): void {
  try {
    localStorage.setItem(AUTO_DRAW_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function loadAutoDrawOverrides(): ScopedAutoDrawingOverrides {
  try {
    const raw = localStorage.getItem(AUTO_DRAW_EDITS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ScopedAutoDrawingOverrides) : {};
  } catch {
    return {};
  }
}

export function saveAutoDrawOverrides(map: ScopedAutoDrawingOverrides): void {
  try {
    localStorage.setItem(AUTO_DRAW_EDITS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getAutoDrawScopeKey(symbol: string, timeframe: string): string {
  return `${symbol}:${timeframe}`;
}

export function buildEditableAutoDrawings(params: {
  candles: TerminalCandle[];
  structure: ChartStructureOverlayData | null;
  fibData: FibConfluenceData | null;
  liquidityPools: LiquidityPool[];
  zoneMitigations: ZoneMitigationItem[];
  precision: number;
  config: AutoDrawingConfig;
  overrides: AutoDrawingOverridesMap;
}): AutoDrawingItem[] {
  const {
    candles,
    structure,
    fibData,
    liquidityPools,
    zoneMitigations,
    precision,
    config,
    overrides,
  } = params;

  if (!config.enabled || !candles || candles.length < 20) return [];

  const validTail = candles.filter(
    (c) =>
      c &&
      Number.isFinite(Number(c.time)) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close)
  );
  if (validTail.length < 20) return [];

  const items: AutoDrawingItem[] = [];
  const latestBar = validTail[validTail.length - 1];
  const firstVisibleTime = validTail[Math.max(0, validTail.length - 80)].time;

  const applyOverride = (base: AutoDrawingItem): AutoDrawingItem | null => {
    const ov = overrides[base.id];
    if (ov?.hidden) return null;
    if (!ov) return base;

    const isEdited =
      ov.t1 !== undefined ||
      ov.p1 !== undefined ||
      ov.t2 !== undefined ||
      ov.p2 !== undefined ||
      ov.p3 !== undefined ||
      ov.priceDelta !== undefined ||
      ov.color !== undefined ||
      ov.dashed !== undefined;

    const next: AutoDrawingItem = {
      ...base,
      t1: ov.t1 ?? base.t1,
      p1: ov.p1 ?? base.p1,
      t2: ov.t2 ?? base.t2,
      p2: ov.p2 ?? base.p2,
      p3: ov.p3 ?? base.p3,
      color: ov.color ?? base.color,
      dashed: ov.dashed ?? base.dashed,
      locked: Boolean(ov.locked),
      edited: isEdited,
    };

    if (next.kind === 'pattern' && typeof ov.priceDelta === 'number' && ov.priceDelta !== 0 && next.polylines) {
      const dp = ov.priceDelta;
      next.polylines = next.polylines.map((pl) => ({
        ...pl,
        color: ov.color ?? pl.color,
        dashed: ov.dashed ?? pl.dashed,
        points: pl.points.map((pt) => ({ time: pt.time, price: Math.max(0.0001, pt.price + dp) })),
      }));
      if (next.badgePoint) {
        next.badgePoint = {
          ...next.badgePoint,
          price: Math.max(0.0001, next.badgePoint.price + dp),
        };
      }
      next.p1 = Math.max(0.0001, base.p1 + dp);
      next.p2 = Math.max(0.0001, base.p2 + dp);
    } else if (next.kind === 'pattern' && (ov.color !== undefined || ov.dashed !== undefined) && next.polylines) {
      next.polylines = next.polylines.map((pl) => ({
        ...pl,
        color: ov.color ?? pl.color,
        dashed: ov.dashed ?? pl.dashed,
      }));
    }

    if (next.kind === 'fib') {
      const hi = Math.max(next.p1, next.p2);
      const lo = Math.min(next.p1, next.p2);
      const rng = Math.max(1e-6, hi - lo);
      const isUp = next.p1 <= next.p2;
      next.direction = isUp ? 'UP' : 'DOWN';
      const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
      next.fibLevels = ratios.map((r) => {
        const px = isUp ? hi - rng * r : lo + rng * r;
        return {
          ratio: r,
          label: r === 0.5 ? '50% EQ' : `${(r * 100).toFixed(1)}%`,
          price: Number(px.toFixed(precision)),
          isEquilibrium: r === 0.5,
        };
      });
    }

    return next;
  };

  // 1. Price Channels (Ascending / Descending / Range)
  if (config.categories.channels && structure?.channels?.length) {
    structure.channels.slice(0, 1).forEach((ch, idx) => {
      const u1 = ch.upperPoints[0];
      const u2 = ch.upperPoints[ch.upperPoints.length - 1];
      const l1 = ch.lowerPoints[0];
      if (!u1 || !u2 || !l1) return;
      const item = applyOverride({
        id: `channel:${idx}`,
        category: 'channels',
        kind: 'channel',
        label: ch.label,
        bias: ch.bias,
        color: ch.color,
        dashed: false,
        locked: false,
        edited: false,
        t1: u1.time,
        p1: u1.price,
        t2: u2.time,
        p2: u2.price,
        p3: l1.price,
      });
      if (item) items.push(item);
    });
  }

  // 2. Order Blocks & Fair Value Gaps (Independently Toggled)
  if ((config.categories.order_blocks || config.categories.fvg) && structure) {
    const mitMap = new Map<number, ZoneMitigationItem>();
    for (const zm of zoneMitigations) {
      mitMap.set(zm.tStart, zm);
    }

    if (config.categories.order_blocks) {
      for (const ob of structure.orderBlocks) {
        const mit = mitMap.get(ob.startTime);
        const isBull = ob.type === 'Bullish';
        const fillPct = mit?.fillPct ?? (ob.mitigated ? 100 : 0);
        const mitigated = ob.mitigated || Boolean(mit?.mitigated);
        const item = applyOverride({
          id: `zone:ob:${ob.type}`,
          category: 'order_blocks',
          kind: 'zone',
          label: isBull ? 'Bullish OB' : 'Bearish OB',
          subLabel: fillPct > 0 ? `${fillPct}%` : undefined,
          bias: isBull ? 'Bullish' : 'Bearish',
          color: isBull ? '#059669' : '#DC2626',
          dashed: false,
          locked: false,
          edited: false,
          t1: ob.startTime,
          p1: ob.high,
          t2: ob.endTime,
          p2: ob.low,
          mitigated,
          fillPct,
        });
        if (item) items.push(item);
      }
    }

    if (config.categories.fvg) {
      for (const fvg of structure.fvgs) {
        const mit = mitMap.get(fvg.startTime);
        const isBull = fvg.type === 'Bullish';
        const fillPct = mit?.fillPct ?? (fvg.mitigated ? 100 : 0);
        const mitigated = fvg.mitigated || Boolean(mit?.mitigated);
        const item = applyOverride({
          id: `zone:fvg:${fvg.type}`,
          category: 'fvg',
          kind: 'zone',
          label: isBull ? 'Bullish FVG' : 'Bearish FVG',
          subLabel: fillPct > 0 ? `${fillPct}%` : undefined,
          bias: isBull ? 'Bullish' : 'Bearish',
          color: isBull ? '#089981' : '#F23645',
          dashed: true,
          locked: false,
          edited: false,
          t1: fvg.startTime,
          p1: fvg.high,
          t2: fvg.endTime,
          p2: fvg.low,
          mitigated,
          fillPct,
        });
        if (item) items.push(item);
      }
    }
  }

  // 3. Support & Resistance Levels
  if (config.categories.sr && structure?.srLevels?.length) {
    for (const sr of structure.srLevels) {
      const item = applyOverride({
        id: `sr:${sr.label}`,
        category: 'sr',
        kind: 'sr',
        label: sr.label,
        bias: sr.kind === 'support' ? 'Bullish' : 'Bearish',
        color: sr.kind === 'support' ? '#00E5FF' : '#FF4D6D',
        dashed: false,
        locked: false,
        edited: false,
        t1: sr.startTime,
        p1: sr.price,
        t2: sr.endTime,
        p2: sr.price,
        touches: sr.touches,
      });
      if (item) items.push(item);
    }
  }

  // 4. Diagonal Trendlines
  if (config.categories.trendlines && structure?.diagonalTrendlines?.length) {
    structure.diagonalTrendlines.forEach((dt) => {
      if (dt.points.length < 2) return;
      const pStart = dt.points[0];
      const pEnd = dt.points[dt.points.length - 1];
      const item = applyOverride({
        id: `trend:${dt.kind}`,
        category: 'trendlines',
        kind: 'trendline',
        label: dt.kind === 'resistance' ? 'Res. Trendline' : 'Sup. Trendline',
        bias: dt.kind === 'support' ? 'Bullish' : 'Bearish',
        color: dt.kind === 'resistance' ? '#F43F5E' : '#10B981',
        dashed: true,
        locked: false,
        edited: false,
        t1: pStart.time,
        p1: pStart.price,
        t2: pEnd.time,
        p2: pEnd.price,
      });
      if (item) items.push(item);
    });
  }

  // 5. Fibonacci Retracement (swing-anchored & directly editable)
  if (config.categories.fib && fibData) {
    const isUp = fibData.direction === 'UP';
    const startP = isUp ? fibData.swingLow : fibData.swingHigh;
    const endP = isUp ? fibData.swingHigh : fibData.swingLow;
    const item = applyOverride({
      id: 'fib:main',
      category: 'fib',
      kind: 'fib',
      label: `Fib ${fibData.direction}`,
      bias: isUp ? 'Bullish' : 'Bearish',
      color: '#C084FC',
      dashed: true,
      locked: false,
      edited: false,
      t1: fibData.tStart,
      p1: startP,
      t2: fibData.tEnd,
      p2: endP,
      direction: fibData.direction,
      fibLevels: fibData.levels,
    });
    if (item) items.push(item);
  }

  // 6. Chart Patterns
  if (config.categories.patterns && structure?.pattern) {
    const pat = structure.pattern;
    const bp = pat.badgePoint;
    const lastPolyLine = pat.lines[pat.lines.length - 1];
    const boundedEndTime =
      lastPolyLine?.points?.[lastPolyLine.points.length - 1]?.time ?? bp.time;
    const item = applyOverride({
      id: 'pattern:main',
      category: 'patterns',
      kind: 'pattern',
      label: pat.info.name,
      bias: pat.info.bias,
      color:
        pat.info.bias === 'Bullish'
          ? '#10B981'
          : pat.info.bias === 'Bearish'
            ? '#F43F5E'
            : '#F59E0B',
      dashed: false,
      locked: false,
      edited: false,
      t1: bp.time,
      p1: bp.price,
      t2: boundedEndTime,
      p2: bp.price,
      polylines: pat.lines,
      badgePoint: bp,
    });
    if (item) items.push(item);
  }

  // 7. Market Structure BOS / CHoCH
  if (config.categories.structure && structure?.breaks?.length) {
    const recentBreaks = structure.breaks.slice(-4);
    recentBreaks.forEach((seg, idx) => {
      const item = applyOverride({
        id: `struct:${seg.kind}:${seg.direction}:${idx}`,
        category: 'structure',
        kind: 'structure_break',
        label: seg.kind,
        bias: seg.direction === 'bull' ? 'Bullish' : 'Bearish',
        color: seg.color,
        dashed: seg.kind !== 'CHoCH',
        locked: false,
        edited: false,
        t1: seg.t1,
        p1: seg.price,
        t2: seg.t2,
        p2: seg.price,
        direction: seg.direction,
      });
      if (item) items.push(item);
    });
  }

  // 8. Liquidity Levels (BSL/SSL Equal Highs & Lows + Liquidity Sweeps)
  if (config.categories.liquidity) {
    for (const pool of liquidityPools) {
      const item = applyOverride({
        id: `liq:pool:${pool.kind}`,
        category: 'liquidity',
        kind: 'liquidity_line',
        label: pool.swept
          ? `${pool.kind} Swept`
          : `${pool.kind} • ${pool.kind === 'BSL' ? 'EQH' : 'EQL'} (${pool.touches}x)`,
        bias: pool.kind === 'BSL' ? 'Bearish' : 'Bullish',
        color: pool.kind === 'BSL' ? '#F43F5E' : '#10B981',
        dashed: true,
        locked: false,
        edited: false,
        t1: pool.tStart ?? firstVisibleTime,
        p1: pool.price,
        t2: latestBar.time,
        p2: pool.price,
        touches: pool.touches,
      });
      if (item) items.push(item);
    }

    if (structure?.liquiditySweeps?.length) {
      structure.liquiditySweeps.slice(-2).forEach((lq, idx) => {
        const item = applyOverride({
          id: `liq:sweep:${lq.direction}:${idx}`,
          category: 'liquidity',
          kind: 'liquidity_sweep',
          label: 'LIQ SWEEP',
          bias: lq.direction === 'bull' ? 'Bullish' : 'Bearish',
          color: lq.color,
          dashed: true,
          locked: false,
          edited: false,
          t1: lq.time,
          p1: lq.wickPrice,
          t2: lq.time,
          p2: lq.sweptLevel,
          direction: lq.direction,
        });
        if (item) items.push(item);
      });
    }
  }

  return items;
}

export interface AutoDrawingHandleCoord {
  handleId: 'a1' | 'a2' | 'a3';
  x: number;
  y: number;
}

export function getAutoDrawingHandles(
  item: AutoDrawingItem,
  toX: (time: UTCTimestamp) => number | null,
  toY: (price: number) => number | null,
  plotRight: number
): AutoDrawingHandleCoord[] {
  const handles: AutoDrawingHandleCoord[] = [];
  if (item.kind === 'sr' || item.kind === 'liquidity_line') {
    const y = toY(item.p1);
    if (y !== null) {
      handles.push({ handleId: 'a1', x: Math.max(36, plotRight * 0.25), y });
      handles.push({ handleId: 'a2', x: Math.max(60, plotRight * 0.72), y });
    }
    return handles;
  }

  if (item.kind === 'structure_break') {
    const x1 = toX(item.t1);
    const x2 = toX(item.t2);
    const y = toY(item.p1);
    if (x1 !== null && y !== null) handles.push({ handleId: 'a1', x: x1, y });
    if (x2 !== null && y !== null) handles.push({ handleId: 'a2', x: x2, y });
    return handles;
  }

  if (item.kind === 'pattern') {
    const bp = item.badgePoint;
    if (bp) {
      const bx = toX(bp.time);
      const by = toY(bp.price);
      if (bx !== null && by !== null) handles.push({ handleId: 'a1', x: bx, y: by });
    }
    return handles;
  }

  if (item.kind === 'channel') {
    const x1 = toX(item.t1);
    const y1 = toY(item.p1);
    const x2 = toX(item.t2);
    const y2 = toY(item.p2);
    const y3 = item.p3 !== undefined ? toY(item.p3) : null;
    if (x1 !== null && y1 !== null) handles.push({ handleId: 'a1', x: x1, y: y1 });
    if (x2 !== null && y2 !== null) handles.push({ handleId: 'a2', x: x2, y: y2 });
    if (x1 !== null && y3 !== null) handles.push({ handleId: 'a3', x: x1, y: y3 });
    return handles;
  }

  if (item.kind === 'zone' || item.kind === 'fib' || item.kind === 'trendline') {
    const x1 = toX(item.t1);
    const y1 = toY(item.p1);
    const x2 = toX(item.t2);
    const y2 = toY(item.p2);
    if (x1 !== null && y1 !== null) handles.push({ handleId: 'a1', x: x1, y: y1 });
    if (x2 !== null && y2 !== null) handles.push({ handleId: 'a2', x: x2, y: y2 });
    return handles;
  }

  return handles;
}

function distPointToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export interface AutoDrawingHit {
  item: AutoDrawingItem;
  handleId: 'a1' | 'a2' | 'a3' | 'body';
}

export function hitTestAutoDrawings(
  px: number,
  py: number,
  items: AutoDrawingItem[],
  toX: (time: UTCTimestamp) => number | null,
  toY: (price: number) => number | null,
  plotRight: number,
  selectedId: string | null
): AutoDrawingHit | null {
  const handleRadius = 16;
  const lineHitThreshold = 11;

  // 1. Highest priority: handles of the currently selected drawing
  if (selectedId) {
    const sel = items.find((i) => i.id === selectedId);
    if (sel) {
      const handles = getAutoDrawingHandles(sel, toX, toY, plotRight);
      for (const h of handles) {
        if (Math.hypot(px - h.x, py - h.y) <= handleRadius) {
          return { item: sel, handleId: h.handleId };
        }
      }
    }
  }

  // 2. Check handles & geometry across active items (reverse order = topmost painted first)
  let bestHit: { hit: AutoDrawingHit; dist: number } | null = null;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    const handles = getAutoDrawingHandles(item, toX, toY, plotRight);
    for (const h of handles) {
      const d = Math.hypot(px - h.x, py - h.y);
      if (d <= handleRadius - 2) {
        return { item, handleId: h.handleId };
      }
    }

    if (item.kind === 'sr' || item.kind === 'liquidity_line') {
      const y = toY(item.p1);
      if (y !== null) {
        const d = Math.abs(py - y);
        if (d <= lineHitThreshold && (!bestHit || d < bestHit.dist)) {
          bestHit = { hit: { item, handleId: 'body' }, dist: d };
        }
      }
    } else if (item.kind === 'structure_break') {
      const x1 = toX(item.t1);
      const x2 = toX(item.t2);
      const y = toY(item.p1);
      if (x1 !== null && x2 !== null && y !== null) {
        const d = distPointToSegment(px, py, Math.max(0, x1), y, Math.min(plotRight, x2), y);
        if (d <= lineHitThreshold && (!bestHit || d < bestHit.dist)) {
          bestHit = { hit: { item, handleId: 'body' }, dist: d };
        }
      }
    } else if (item.kind === 'trendline') {
      const x1 = toX(item.t1);
      const y1 = toY(item.p1);
      const x2 = toX(item.t2);
      const y2 = toY(item.p2);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const d = distPointToSegment(px, py, x1, y1, x2, y2);
        if (d <= lineHitThreshold && (!bestHit || d < bestHit.dist)) {
          bestHit = { hit: { item, handleId: 'body' }, dist: d };
        }
      }
    } else if (item.kind === 'channel') {
      const x1 = toX(item.t1);
      const y1 = toY(item.p1);
      const x2 = toX(item.t2);
      const y2 = toY(item.p2);
      const l1 = item.p3 ?? item.p1;
      const l2 = item.p2 - (item.p1 - l1);
      const yl1 = toY(l1);
      const yl2 = toY(l2);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const dTop = distPointToSegment(px, py, x1, y1, x2, y2);
        const dBot = yl1 !== null && yl2 !== null ? distPointToSegment(px, py, x1, yl1, x2, yl2) : Infinity;
        const d = Math.min(dTop, dBot);
        if (d <= lineHitThreshold && (!bestHit || d < bestHit.dist)) {
          bestHit = { hit: { item, handleId: 'body' }, dist: d };
        }
      }
    } else if (item.kind === 'zone') {
      const x1 = toX(item.t1) ?? 0;
      const x2 = Math.min(plotRight, (toX(item.t2) ?? plotRight) + 24);
      const y1 = toY(item.p1);
      const y2 = toY(item.p2);
      if (y1 !== null && y2 !== null) {
        const minX = Math.max(0, Math.min(x1, x2));
        const maxX = Math.max(minX + 12, Math.max(x1, x2));
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        if (px >= minX - 4 && px <= maxX + 4 && py >= minY - 6 && py <= maxY + 6) {
          const edgeDist = Math.min(Math.abs(py - minY), Math.abs(py - maxY));
          if (!bestHit || edgeDist < bestHit.dist) {
            bestHit = { hit: { item, handleId: 'body' }, dist: Math.max(2, edgeDist) };
          }
        }
      }
    } else if (item.kind === 'fib' && item.fibLevels) {
      for (const lvl of item.fibLevels) {
        const y = toY(lvl.price);
        if (y !== null) {
          const d = Math.abs(py - y);
          if (d <= 8 && (!bestHit || d < bestHit.dist)) {
            bestHit = { hit: { item, handleId: 'body' }, dist: d };
          }
        }
      }
    } else if (item.kind === 'pattern' && item.polylines) {
      for (const pl of item.polylines) {
        for (let k = 0; k < pl.points.length - 1; k += 1) {
          const ax = toX(pl.points[k].time);
          const ay = toY(pl.points[k].price);
          const bx = toX(pl.points[k + 1].time);
          const by = toY(pl.points[k + 1].price);
          if (ax !== null && ay !== null && bx !== null && by !== null) {
            const d = distPointToSegment(px, py, ax, ay, bx, by);
            if (d <= lineHitThreshold && (!bestHit || d < bestHit.dist)) {
              bestHit = { hit: { item, handleId: 'body' }, dist: d };
            }
          }
        }
      }
    }
  }

  return bestHit?.hit ?? null;
}
