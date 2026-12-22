import type { AiProOutput } from './aiProEngine';

export interface AiProBusSnapshot {
  output: AiProOutput;
  updatedAt: number;
}

type Listener = (snap: AiProBusSnapshot) => void;

const listeners = new Set<Listener>();
let latest: AiProBusSnapshot | null = null;

export function publishAiProSnapshot(output: AiProOutput): void {
  const snap: AiProBusSnapshot = { output, updatedAt: Date.now() };
  latest = snap;
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeAiProSnapshot(fn: Listener): () => void {
  listeners.add(fn);
  if (latest) {
    try {
      fn(latest);
    } catch {
      // ignore
    }
  }
  return () => {
    listeners.delete(fn);
  };
}

export function getLatestAiProSnapshot(): AiProBusSnapshot | null {
  return latest;
}
