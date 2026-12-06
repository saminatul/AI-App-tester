import type { ScanEvent } from '@ai-tester/shared';

type Listener = (event: ScanEvent) => void;

const history = new Map<string, ScanEvent[]>();
const listeners = new Map<string, Set<Listener>>();

export function publish(runId: string, event: ScanEvent) {
  const events = history.get(runId) ?? [];
  events.push(event);
  if (events.length > 300) events.shift();
  history.set(runId, events);
  for (const listener of listeners.get(runId) ?? []) listener(event);
}

export function subscribe(runId: string, listener: Listener): () => void {
  const set = listeners.get(runId) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(runId, set);
  return () => set.delete(listener);
}

export function replay(runId: string): ScanEvent[] {
  return history.get(runId) ?? [];
}
