import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, Time, UTCTimestamp } from 'lightweight-charts';
import type { ChartStructureOverlayData, TerminalCandle } from '../utils/chartAnalysis';
import type {
  FibConfluenceData,
  LiquidityPool,
  ZoneMitigationItem,
} from '../utils/institutionalEngine';
import {
  buildEditableAutoDrawings,
  getAutoDrawScopeKey,
  hitTestAutoDrawings,
  loadAutoDrawConfig,
  loadAutoDrawOverrides,
  saveAutoDrawConfig,
  saveAutoDrawOverrides,
  type AutoDrawingCategory,
  type AutoDrawingConfig,
  type AutoDrawingItem,
  type AutoDrawingOverride,
  type AutoDrawingOverridesMap,
  type ScopedAutoDrawingOverrides,
} from '../utils/autoDrawingsEngine';

const SYNC_EVENT_NAME = 'tredaura-autodraw-storage-sync';

const RESTORE_SCROLL_OPTIONS = {
  handleScroll: {
    horzTouchDrag: true,
    vertTouchDrag: false,
    mouseWheel: true,
    pressedMouseMove: true,
  },
  handleScale: {
    mouseWheel: true,
    pinch: true,
    axisPressedMouseMove: {
      time: true,
      price: false,
    },
    axisDoubleClickReset: {
      time: true,
      price: true,
    },
  },
};

interface UseAutoChartDrawingEditorParams {
  symbol: string;
  timeframe: string;
  tfSeconds: number;
  precision: number;
  candles: TerminalCandle[];
  structure: ChartStructureOverlayData | null;
  fibData: FibConfluenceData | null;
  liquidityPools: LiquidityPool[];
  zoneMitigations: ZoneMitigationItem[];
  chartApiRef: React.MutableRefObject<IChartApi | null>;
  candleSeriesRef: React.MutableRefObject<ISeriesApi<'Candlestick', Time> | null>;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  candlesRef: React.MutableRefObject<TerminalCandle[]>;
  disabled?: boolean;
  onRedrawOverlay?: () => void;
}

export function useAutoChartDrawingEditor({
  symbol,
  timeframe,
  tfSeconds,
  precision,
  candles,
  structure,
  fibData,
  liquidityPools,
  zoneMitigations,
  chartApiRef,
  candleSeriesRef,
  containerRef,
  candlesRef,
  disabled = false,
  onRedrawOverlay,
}: UseAutoChartDrawingEditorParams) {
  const [autoDrawConfig, setAutoDrawConfig] = useState<AutoDrawingConfig>(() => loadAutoDrawConfig());
  const [scopedOverrides, setScopedOverrides] = useState<ScopedAutoDrawingOverrides>(() =>
    loadAutoDrawOverrides()
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const instanceIdRef = useRef<string>(
    `ad_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`
  );
  const autoDrawConfigRef = useRef<AutoDrawingConfig>(autoDrawConfig);
  autoDrawConfigRef.current = autoDrawConfig;
  const scopedOverridesRef = useRef<ScopedAutoDrawingOverrides>(scopedOverrides);
  scopedOverridesRef.current = scopedOverrides;

  const scopeKey = getAutoDrawScopeKey(symbol, timeframe);
  const currentOverrides: AutoDrawingOverridesMap = scopedOverrides[scopeKey] ?? {};

  // Clear selection when symbol/timeframe/disabled changes
  useEffect(() => {
    setSelectedId(null);
  }, [symbol, timeframe, disabled]);

  // Keep Chart and AI Analysis in sync when config/edits are updated in another hook instance
  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<{ sourceId?: string }>).detail;
      if (detail?.sourceId === instanceIdRef.current) return;
      const nextCfg = loadAutoDrawConfig();
      const nextOv = loadAutoDrawOverrides();
      autoDrawConfigRef.current = nextCfg;
      scopedOverridesRef.current = nextOv;
      setAutoDrawConfig(nextCfg);
      setScopedOverrides(nextOv);
    };
    window.addEventListener(SYNC_EVENT_NAME, onSync);
    return () => window.removeEventListener(SYNC_EVENT_NAME, onSync);
  }, []);

  const persistConfig = useCallback((updater: (prev: AutoDrawingConfig) => AutoDrawingConfig) => {
    const next = updater(autoDrawConfigRef.current);
    autoDrawConfigRef.current = next;
    saveAutoDrawConfig(next);
    setAutoDrawConfig(next);
    window.dispatchEvent(
      new CustomEvent(SYNC_EVENT_NAME, { detail: { sourceId: instanceIdRef.current } })
    );
  }, []);

  const persistOverrides = useCallback(
    (updater: (prev: ScopedAutoDrawingOverrides) => ScopedAutoDrawingOverrides) => {
      const next = updater(scopedOverridesRef.current);
      scopedOverridesRef.current = next;
      saveAutoDrawOverrides(next);
      setScopedOverrides(next);
      window.dispatchEvent(
        new CustomEvent(SYNC_EVENT_NAME, { detail: { sourceId: instanceIdRef.current } })
      );
    },
    []
  );

  const autoDrawings = useMemo<AutoDrawingItem[]>(() => {
    if (disabled) return [];
    return buildEditableAutoDrawings({
      candles,
      structure,
      fibData,
      liquidityPools,
      zoneMitigations,
      precision,
      config: autoDrawConfig,
      overrides: currentOverrides,
    });
  }, [
    disabled,
    candles,
    structure,
    fibData,
    liquidityPools,
    zoneMitigations,
    precision,
    autoDrawConfig,
    currentOverrides,
  ]);

  // Deselect automatically if the selected drawing disappears or gets hidden
  useEffect(() => {
    if (selectedId && !autoDrawings.some((d) => d.id === selectedId)) {
      setSelectedId(null);
    }
  }, [selectedId, autoDrawings]);

  const selectedDrawing = useMemo(
    () => (selectedId ? autoDrawings.find((d) => d.id === selectedId) ?? null : null),
    [selectedId, autoDrawings]
  );

  const toggleMaster = useCallback(
    (force?: boolean) => {
      persistConfig((prev) => {
        const nextEnabled = typeof force === 'boolean' ? force : !prev.enabled;
        if (nextEnabled) {
          const anyEnabled = Object.values(prev.categories).some(Boolean);
          if (!anyEnabled) {
            const allOn = Object.keys(prev.categories).reduce(
              (acc, key) => ({ ...acc, [key]: true }),
              {} as Record<AutoDrawingCategory, boolean>
            );
            return { enabled: true, categories: allOn };
          }
        }
        return {
          ...prev,
          enabled: nextEnabled,
        };
      });
    },
    [persistConfig]
  );

  const toggleCategory = useCallback(
    (category: AutoDrawingCategory, force?: boolean) => {
      persistConfig((prev) => {
        if (!prev.enabled && force !== false) {
          const nextCategories = Object.keys(prev.categories).reduce(
            (acc, key) => ({ ...acc, [key]: key === category }),
            {} as Record<AutoDrawingCategory, boolean>
          );
          return {
            enabled: true,
            categories: nextCategories,
          };
        }
        const nextVal = typeof force === 'boolean' ? force : !prev.categories[category];
        const nextCategories = {
          ...prev.categories,
          [category]: nextVal,
        };
        const anyRemaining = Object.values(nextCategories).some(Boolean);
        return {
          enabled: nextVal ? true : anyRemaining && prev.enabled,
          categories: nextCategories,
        };
      });
    },
    [persistConfig]
  );

  const toggleCategories = useCallback(
    (categories: AutoDrawingCategory[], force?: boolean) => {
      persistConfig((prev) => {
        const anyGroupActive = prev.enabled && categories.some((cat) => prev.categories[cat]);
        const nextVal = typeof force === 'boolean' ? force : !anyGroupActive;
        const nextCategories =
          !prev.enabled && nextVal
            ? (Object.keys(prev.categories).reduce(
                (acc, key) => ({
                  ...acc,
                  [key]: categories.includes(key as AutoDrawingCategory),
                }),
                {} as Record<AutoDrawingCategory, boolean>
              ))
            : {
                ...prev.categories,
                ...categories.reduce(
                  (acc, cat) => ({ ...acc, [cat]: nextVal }),
                  {} as Partial<Record<AutoDrawingCategory, boolean>>
                ),
              };
        const anyRemaining = Object.values(nextCategories).some(Boolean);
        return {
          enabled: nextVal ? true : anyRemaining && prev.enabled,
          categories: nextCategories,
        };
      });
    },
    [persistConfig]
  );

  const updateItemOverride = useCallback(
    (id: string, patch: Partial<AutoDrawingOverride>) => {
      persistOverrides((prev) => {
        const scopeMap = prev[scopeKey] ?? {};
        const existing = scopeMap[id] ?? {};
        return {
          ...prev,
          [scopeKey]: {
            ...scopeMap,
            [id]: {
              ...existing,
              ...patch,
            },
          },
        };
      });
    },
    [persistOverrides, scopeKey]
  );

  const resetItemOverride = useCallback(
    (id: string) => {
      persistOverrides((prev) => {
        const scopeMap = { ...(prev[scopeKey] ?? {}) };
        delete scopeMap[id];
        return {
          ...prev,
          [scopeKey]: scopeMap,
        };
      });
    },
    [persistOverrides, scopeKey]
  );

  const resetAllScopeOverrides = useCallback(() => {
    persistOverrides((prev) => {
      const next = { ...prev };
      delete next[scopeKey];
      return next;
    });
    setSelectedId(null);
  }, [persistOverrides, scopeKey]);

  const enabledCategoryCount = useMemo(() => {
    if (!autoDrawConfig.enabled) return 0;
    return Object.values(autoDrawConfig.categories).filter(Boolean).length;
  }, [autoDrawConfig]);

  const editedCountInScope = useMemo(
    () => Object.keys(currentOverrides).length,
    [currentOverrides]
  );

  // Refs for smooth pointer interaction without stale closures
  const latestRef = useRef({
    autoDrawings,
    selectedId,
    disabled,
    autoDrawConfig,
    currentOverrides,
    precision,
    tfSeconds,
    onRedrawOverlay,
    updateItemOverride,
  });
  latestRef.current = {
    autoDrawings,
    selectedId,
    disabled,
    autoDrawConfig,
    currentOverrides,
    precision,
    tfSeconds,
    onRedrawOverlay,
    updateItemOverride,
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    type DragSession = {
      item: AutoDrawingItem;
      handleId: 'a1' | 'a2' | 'a3' | 'body';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startPrice: number;
      startTime: UTCTimestamp;
      origPriceDelta: number;
      activeDragging: boolean;
    };

    type PendingTap = {
      pointerId: number;
      itemId: string;
      startX: number;
      startY: number;
    };

    let dragSession: DragSession | null = null;
    let pendingTap: PendingTap | null = null;
    const activePointerIds = new Set<number>();

    const coordToPriceRounded = (localY: number): number | null => {
      const series = candleSeriesRef.current;
      if (!series) return null;
      const raw = series.coordinateToPrice(localY);
      if (raw === null || !Number.isFinite(Number(raw))) return null;
      const clamped = Math.max(0.0001, Number(raw));
      return Number(clamped.toFixed(latestRef.current.precision));
    };

    const coordToTimeSnapped = (localX: number): UTCTimestamp | null => {
      const chart = chartApiRef.current;
      const bars = candlesRef.current;
      if (!chart || bars.length === 0) return null;
      const ts = chart.timeScale();
      const logical = ts.coordinateToLogical(localX);
      const step =
        bars.length >= 2
          ? Math.max(1, Number(bars[bars.length - 1].time) - Number(bars[bars.length - 2].time))
          : latestRef.current.tfSeconds;
      if (logical !== null && Number.isFinite(Number(logical))) {
        const idx = Math.round(Number(logical));
        if (idx >= 0 && idx < bars.length) return bars[idx].time;
        if (idx >= bars.length) {
          return (Number(bars[bars.length - 1].time) + (idx - (bars.length - 1)) * step) as UTCTimestamp;
        }
        return (Number(bars[0].time) + idx * step) as UTCTimestamp;
      }
      const direct = ts.coordinateToTime(localX);
      return direct !== null ? (Number(direct) as UTCTimestamp) : null;
    };

    const buildToXToY = () => {
      const chart = chartApiRef.current;
      const series = candleSeriesRef.current;
      const bars = candlesRef.current;
      if (!chart || !series) return null;
      const ts = chart.timeScale();
      const pane = chart.paneSize(0);
      const plotRight = Math.max(40, Math.floor(pane.width || el.clientWidth - 64) - 2);
      const step =
        bars.length >= 2
          ? Math.max(1, Number(bars[bars.length - 1].time) - Number(bars[bars.length - 2].time))
          : latestRef.current.tfSeconds;

      const toX = (time: UTCTimestamp): number | null => {
        const x = ts.timeToCoordinate(time);
        if (x !== null && Number.isFinite(Number(x))) return Number(x);
        if (bars.length > 0) {
          const lastBar = bars[bars.length - 1];
          const logical = bars.length - 1 + (Number(time) - Number(lastBar.time)) / step;
          const lx = ts.logicalToCoordinate(logical as never);
          if (lx !== null && Number.isFinite(Number(lx))) return Number(lx);
        }
        return null;
      };

      const toY = (price: number): number | null => {
        const y = series.priceToCoordinate(price);
        if (y === null || !Number.isFinite(Number(y))) return null;
        return Number(y);
      };

      return { toX, toY, plotRight };
    };

    const lockChartPan = () => {
      chartApiRef.current?.applyOptions({
        handleScroll: false,
        handleScale: false,
      });
    };

    const unlockChartPan = () => {
      chartApiRef.current?.applyOptions(RESTORE_SCROLL_OPTIONS);
    };

    const cancelActiveDrag = () => {
      if (dragSession?.activeDragging) {
        unlockChartPan();
      }
      dragSession = null;
      pendingTap = null;
    };

    const onTouchStartMultiGuard = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        cancelActiveDrag();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      activePointerIds.add(e.pointerId);
      if (activePointerIds.size > 1 || !e.isPrimary) {
        cancelActiveDrag();
        return;
      }

      const st = latestRef.current;
      if (st.disabled || !st.autoDrawConfig.enabled || st.autoDrawings.length === 0) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      // Ignore clicks originating inside UI overlays (Quick Bid/Ask, Edit Bar, Popovers, Zoom)
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button, select, input, a, [role="menu"], [data-autodraw-ui="true"]')) {
        return;
      }

      const conv = buildToXToY();
      if (!conv) return;
      const rect = el.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      if (localX < 0 || localY < 0 || localX > conv.plotRight) return;

      const hit = hitTestAutoDrawings(
        localX,
        localY,
        st.autoDrawings,
        conv.toX,
        conv.toY,
        conv.plotRight,
        st.selectedId
      );

      if (!hit) {
        if (st.selectedId !== null) {
          setSelectedId(null);
        }
        return;
      }

      const startPrice = coordToPriceRounded(localY);
      const startTime = coordToTimeSnapped(localX);

      // Only allow dragging explicit anchor handles (a1/a2/a3) on an already-selected drawing;
      // body touches always allow chart horizontal panning to proceed unhindered.
      if (hit.handleId === 'body' || hit.item.id !== st.selectedId) {
        pendingTap = {
          pointerId: e.pointerId,
          itemId: hit.item.id,
          startX: e.clientX,
          startY: e.clientY,
        };
        return;
      }

      if (hit.item.locked || startPrice === null || startTime === null) {
        return;
      }

      dragSession = {
        item: hit.item,
        handleId: hit.handleId,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPrice,
        startTime,
        origPriceDelta: st.currentOverrides[hit.item.id]?.priceDelta ?? 0,
        activeDragging: false,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePointerIds.size > 1) {
        cancelActiveDrag();
        return;
      }

      if (pendingTap && e.pointerId === pendingTap.pointerId) {
        if (Math.hypot(e.clientX - pendingTap.startX, e.clientY - pendingTap.startY) > 9) {
          pendingTap = null;
        }
      }

      if (!dragSession || e.pointerId !== dragSession.pointerId) return;

      const dist = Math.hypot(e.clientX - dragSession.startClientX, e.clientY - dragSession.startClientY);
      if (!dragSession.activeDragging) {
        if (dist < 6) return;
        dragSession.activeDragging = true;
        lockChartPan();
      }

      const rect = el.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const nextPrice = coordToPriceRounded(localY);
      const nextTime = coordToTimeSnapped(localX);
      if (nextPrice === null || nextTime === null) return;

      const { item, handleId, startPrice, startTime, origPriceDelta } = dragSession;
      const st = latestRef.current;
      const roundPx = (v: number) => Number(Math.max(0.0001, v).toFixed(st.precision));

      if (handleId === 'a1') {
        if (item.kind === 'sr' || item.kind === 'liquidity_line') {
          st.updateItemOverride(item.id, { p1: nextPrice, p2: nextPrice });
        } else if (item.kind === 'structure_break') {
          st.updateItemOverride(item.id, { t1: nextTime, p1: nextPrice, p2: nextPrice });
        } else if (item.kind === 'pattern') {
          st.updateItemOverride(item.id, { priceDelta: origPriceDelta + (nextPrice - startPrice) });
        } else {
          st.updateItemOverride(item.id, { t1: nextTime, p1: nextPrice });
        }
      } else if (handleId === 'a2') {
        if (item.kind === 'sr' || item.kind === 'liquidity_line') {
          st.updateItemOverride(item.id, { p1: nextPrice, p2: nextPrice });
        } else if (item.kind === 'structure_break') {
          st.updateItemOverride(item.id, { t2: nextTime, p1: nextPrice, p2: nextPrice });
        } else {
          st.updateItemOverride(item.id, { t2: nextTime, p2: nextPrice });
        }
      } else if (handleId === 'a3') {
        st.updateItemOverride(item.id, { p3: nextPrice });
      } else {
        const dp = nextPrice - startPrice;
        const dt = Number(nextTime) - Number(startTime);
        if (item.kind === 'sr' || item.kind === 'liquidity_line') {
          const moved = roundPx(item.p1 + dp);
          st.updateItemOverride(item.id, { p1: moved, p2: moved });
        } else if (item.kind === 'structure_break') {
          const moved = roundPx(item.p1 + dp);
          st.updateItemOverride(item.id, {
            t1: (Number(item.t1) + dt) as UTCTimestamp,
            t2: (Number(item.t2) + dt) as UTCTimestamp,
            p1: moved,
            p2: moved,
          });
        } else if (item.kind === 'pattern') {
          st.updateItemOverride(item.id, { priceDelta: origPriceDelta + dp });
        } else if (item.kind === 'channel') {
          st.updateItemOverride(item.id, {
            t1: (Number(item.t1) + dt) as UTCTimestamp,
            t2: (Number(item.t2) + dt) as UTCTimestamp,
            p1: roundPx(item.p1 + dp),
            p2: roundPx(item.p2 + dp),
            p3: item.p3 !== undefined ? roundPx(item.p3 + dp) : undefined,
          });
        } else {
          st.updateItemOverride(item.id, {
            t1: (Number(item.t1) + dt) as UTCTimestamp,
            t2: (Number(item.t2) + dt) as UTCTimestamp,
            p1: roundPx(item.p1 + dp),
            p2: roundPx(item.p2 + dp),
          });
        }
      }

      st.onRedrawOverlay?.();
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointerIds.delete(e.pointerId);
      if (pendingTap && e.pointerId === pendingTap.pointerId) {
        if (Math.hypot(e.clientX - pendingTap.startX, e.clientY - pendingTap.startY) <= 9) {
          setSelectedId(pendingTap.itemId);
        }
        pendingTap = null;
      }

      if (dragSession && e.pointerId === dragSession.pointerId) {
        if (dragSession.activeDragging) {
          unlockChartPan();
        }
        dragSession = null;
      }
    };

    const onWindowBlur = () => {
      activePointerIds.clear();
      cancelActiveDrag();
    };

    el.addEventListener('touchstart', onTouchStartMultiGuard, { passive: true });
    el.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      activePointerIds.clear();
      if (dragSession?.activeDragging) unlockChartPan();
      el.removeEventListener('touchstart', onTouchStartMultiGuard);
      el.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [containerRef, chartApiRef, candleSeriesRef, candlesRef]);

  return {
    autoDrawConfig,
    autoDrawings,
    selectedAutoDrawingId: selectedId,
    selectedDrawing,
    setSelectedAutoDrawingId: setSelectedId,
    enabledCategoryCount,
    editedCountInScope,
    toggleMaster,
    toggleCategory,
    toggleCategories,
    persistConfig,
    updateItemOverride,
    resetItemOverride,
    resetAllScopeOverrides,
  };
}
