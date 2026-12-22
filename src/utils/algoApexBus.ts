import type { AlgoApexOutput } from './algoApexEngine';
import type { CandleXrayOutput } from './candleXrayEngine';
import type { SmcSymbol } from '../components/ProSmcTerminal';

export interface SharedAlgoApexSnapshot {
  symbol: SmcSymbol;
  prec: number;
  liveSpot: number | null;
  walletBalance: number;
  dxySpot: number | null;
  hasData: boolean;
  isWeekendClosed: boolean;
  isWeekendCryptoMode: boolean;
  algoApex: AlgoApexOutput;
  xRay: CandleXrayOutput;
  updatedAt: number;
}

type ApexListener = (snap: SharedAlgoApexSnapshot) => void;

const listeners = new Set<ApexListener>();
let latestSnapshot: SharedAlgoApexSnapshot | null = null;

export function publishAlgoApexSnapshot(snap: SharedAlgoApexSnapshot): void {
  latestSnapshot = snap;
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeAlgoApexSnapshot(fn: ApexListener): () => void {
  listeners.add(fn);
  if (latestSnapshot) {
    try {
      fn(latestSnapshot);
    } catch {
      // ignore
    }
  }
  return () => {
    listeners.delete(fn);
  };
}

export function getLatestAlgoApexSnapshot(): SharedAlgoApexSnapshot | null {
  return latestSnapshot;
}
