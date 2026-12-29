import type { SmcSymbol } from '../components/ProSmcTerminal';

export interface PrimeXbtSyncEntry {
  offset: number;
  anchorPrimePrice: number;
  anchorRawPrice: number;
  updatedAt: number;
}

const STORAGE_KEY = 'tredaura_primexbt_sync_v1';
const SL_GUARD_STORAGE_KEY = 'tredaura_daily_sl_guard_v1';

type SyncListener = (map: Partial<Record<SmcSymbol, PrimeXbtSyncEntry>>) => void;

const listeners = new Set<SyncListener>();

function clearLegacyOffset(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

clearLegacyOffset();
let syncMap: Partial<Record<SmcSymbol, PrimeXbtSyncEntry>> = {};

function persistAndEmit(): void {
  clearLegacyOffset();
  const copy = { ...syncMap };
  listeners.forEach((fn) => {
    try {
      fn(copy);
    } catch {
      // ignore listener errors
    }
  });
}

export function getPrimeXbtOffset(_symbol: SmcSymbol): number {
  return 0;
}

export function getPrimeXbtSyncEntry(_symbol: SmcSymbol): PrimeXbtSyncEntry | null {
  return null;
}

export function applyPrimeXbtSync(
  symbol: SmcSymbol,
  enteredPrimePrice: number,
  currentRawPrice: number
): PrimeXbtSyncEntry | null {
  if (!Number.isFinite(enteredPrimePrice) || enteredPrimePrice <= 0) return null;
  if (!Number.isFinite(currentRawPrice) || currentRawPrice <= 0) return null;
  const entry: PrimeXbtSyncEntry = {
    offset: enteredPrimePrice - currentRawPrice,
    anchorPrimePrice: enteredPrimePrice,
    anchorRawPrice: currentRawPrice,
    updatedAt: Date.now(),
  };
  syncMap = { ...syncMap, [symbol]: entry };
  persistAndEmit();
  return entry;
}

export function clearPrimeXbtSync(symbol: SmcSymbol): void {
  if (!syncMap[symbol]) return;
  const next = { ...syncMap };
  delete next[symbol];
  syncMap = next;
  persistAndEmit();
}

export function subscribePrimeXbtSync(fn: SyncListener): () => void {
  listeners.add(fn);
  fn({ ...syncMap });
  return () => {
    listeners.delete(fn);
  };
}

export function applyOffsetToPrice(symbol: SmcSymbol, rawPrice: number): number {
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) return rawPrice;
  const offset = getPrimeXbtOffset(symbol);
  if (offset === 0) return rawPrice;
  return Math.max(0.00001, rawPrice + offset);
}

export interface DailySlGuardState {
  dateKeyUtc: string;
  slCount: number;
}

function getTodayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function loadDailySlGuard(): DailySlGuardState {
  const today = getTodayUtcKey();
  try {
    const raw = localStorage.getItem(SL_GUARD_STORAGE_KEY);
    if (!raw) return { dateKeyUtc: today, slCount: 0 };
    const parsed = JSON.parse(raw) as Partial<DailySlGuardState>;
    if (parsed.dateKeyUtc !== today) {
      return { dateKeyUtc: today, slCount: 0 };
    }
    return {
      dateKeyUtc: today,
      slCount: typeof parsed.slCount === 'number' && parsed.slCount >= 0 ? Math.floor(parsed.slCount) : 0,
    };
  } catch {
    return { dateKeyUtc: today, slCount: 0 };
  }
}

export function recordDailyStopLossHit(): DailySlGuardState {
  const cur = loadDailySlGuard();
  const next: DailySlGuardState = {
    dateKeyUtc: getTodayUtcKey(),
    slCount: cur.slCount + 1,
  };
  try {
    localStorage.setItem(SL_GUARD_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function resetDailySlGuard(): DailySlGuardState {
  const next: DailySlGuardState = {
    dateKeyUtc: getTodayUtcKey(),
    slCount: 0,
  };
  try {
    localStorage.setItem(SL_GUARD_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
