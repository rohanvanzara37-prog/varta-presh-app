import type { SmcSymbol } from '../components/ProSmcTerminal';
import type { BrokerSimMode } from './demoAccount';

export interface LiveAccountTickPayload {
  equity: number;
  floatingPnl: number;
  balance: number;
  usedMargin: number;
  marginLevelPct: number | null;
  openPositionsCount: number;
  symbol: SmcSymbol;
  price: number;
  isBull: boolean;
  simMode: BrokerSimMode;
}

type AccountTickListener = (payload: LiveAccountTickPayload) => void;
type SymbolTickListener = (sym: SmcSymbol, price: number, isBull: boolean) => void;

const accountListeners = new Set<AccountTickListener>();
const symbolListeners = new Set<SymbolTickListener>();
let lastAccountPayload: LiveAccountTickPayload | null = null;
const latestPrices: Partial<Record<SmcSymbol, number>> = {};

export function publishSymbolTickDirect(sym: SmcSymbol, price: number, isBull: boolean): void {
  latestPrices[sym] = price;
  symbolListeners.forEach((fn) => {
    try {
      fn(sym, price, isBull);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function publishAccountTickDirect(payload: LiveAccountTickPayload): void {
  lastAccountPayload = payload;
  latestPrices[payload.symbol] = payload.price;
  accountListeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeAccountTick(fn: AccountTickListener): () => void {
  accountListeners.add(fn);
  if (lastAccountPayload) {
    try {
      fn(lastAccountPayload);
    } catch {
      // ignore
    }
  }
  return () => {
    accountListeners.delete(fn);
  };
}

export function subscribeSymbolTick(fn: SymbolTickListener): () => void {
  symbolListeners.add(fn);
  return () => {
    symbolListeners.delete(fn);
  };
}

export function getLatestBusPrices(): Partial<Record<SmcSymbol, number>> {
  return latestPrices;
}

export function isWeekendGoldSession(nowMs = Date.now()): boolean {
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay();
  const utcHour = d.getUTCHours();
  // Spot Gold / FX closes Friday 22:00 UTC and reopens Sunday 22:00 UTC
  if (utcDay === 6) return true;
  if (utcDay === 5 && utcHour >= 22) return true;
  if (utcDay === 0 && utcHour < 22) return true;
  return false;
}
