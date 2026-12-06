import type { RunReport, ScanEvent } from '@ai-tester/shared';

export interface RunSummary {
  id: string;
  targetUrl: string;
  status: string;
  mode: string;
  startedAt: string;
  finishedAt: string | null;
  healthScore: number | null;
  recommendation: string | null;
}

export interface RunResponse {
  id: string;
  targetUrl?: string;
  status: string;
  error: string | null;
  report: RunReport | null;
}

async function asJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: string }).error || `Request failed (${response.status})`);
  }
  return body as T;
}

export async function createRun(payload: Record<string, unknown>): Promise<{ id: string }> {
  const response = await fetch('/api/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return asJson(response);
}

export async function fetchRun(id: string): Promise<RunResponse> {
  return asJson(await fetch(`/api/runs/${id}`));
}

export async function fetchRuns(): Promise<RunSummary[]> {
  return asJson(await fetch('/api/runs'));
}

export async function setFindingStatus(runId: string, findingId: string, status: string): Promise<RunReport> {
  return asJson(
    await fetch(`/api/runs/${runId}/findings/${findingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }),
  );
}

export async function createTickets(runId: string, payload: Record<string, unknown>) {
  return asJson<{ results: PublishResult[] }>(
    await fetch(`/api/runs/${runId}/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
}

export async function fetchHealth(): Promise<{ ok: boolean; aiConfigured: boolean }> {
  return asJson(await fetch('/health'));
}

export interface PublishResult {
  id: string;
  url?: string;
  dryRun: boolean;
  detail: string;
}

export async function publishConfluence(runId: string, payload: Record<string, unknown>) {
  return asJson<{ result: PublishResult }>(
    await fetch(`/api/runs/${runId}/confluence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
}

export function listen(id: string, onEvent: (event: ScanEvent) => void): () => void {
  const source = new EventSource(`/api/runs/${id}/events`);
  source.onmessage = (message) => {
    onEvent(JSON.parse(message.data) as ScanEvent);
  };
  return () => source.close();
}
