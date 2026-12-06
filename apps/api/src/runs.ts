import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { scanApp } from '@ai-tester/agent';
import { applyStatus, type ApiAuth, type FindingStatus, type PreviousRunSnapshot, type RunReport } from '@ai-tester/shared';
import { config } from './config';
import { prisma } from './db';
import { publish } from './events';

const hits = new Map<string, number[]>();

export function allowRun(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((stamp) => now - stamp < 60_000);
  if (recent.length >= 8) return false;
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

export function screenshotDir(runId: string): string {
  return path.join(config.dataDir, 'reports', runId);
}

export async function startRun(input: {
  id: string;
  baseUrl: string;
  mode: 'safe' | 'standard';
  allowlist: string[];
  accountA?: { username: string; password: string };
  accountB?: { username: string; password: string };
  openApiUrl?: string;
  openApiDocument?: string;
  apiAuth?: ApiAuth;
  anthropicApiKey?: string;
}) {
  const host = new URL(input.baseUrl).host;
  await mkdir(screenshotDir(input.id), { recursive: true });
  await prisma.run.create({
    data: {
      id: input.id,
      targetUrl: input.baseUrl,
      targetHost: host,
      status: 'running',
      mode: input.mode,
      startedAt: new Date(),
    },
  });

  void execute(input, host).catch(async (error: unknown) => {
    const message = error instanceof Error ? error.message : 'Scan failed';
    publish(input.id, { type: 'error', message });
    await prisma.run.update({ where: { id: input.id }, data: { status: 'failed', error: message, finishedAt: new Date() } });
  });
}

async function execute(
  input: {
    id: string;
    baseUrl: string;
    mode: 'safe' | 'standard';
    allowlist: string[];
    accountA?: { username: string; password: string };
    accountB?: { username: string; password: string };
    openApiUrl?: string;
    openApiDocument?: string;
    apiAuth?: ApiAuth;
    anthropicApiKey?: string;
  },
  host: string,
) {
  const previous = await prisma.run.findMany({
    where: { targetHost: host, status: 'complete', id: { not: input.id } },
    orderBy: { finishedAt: 'desc' },
    take: 5,
  });
  const dismissals = await prisma.dismissal.findMany({ where: { targetHost: host } });
  const history: PreviousRunSnapshot[] = previous.flatMap((run) => {
    if (!run.reportJson || run.healthScore === null || !run.finishedAt) return [];
    const report = JSON.parse(run.reportJson) as RunReport;
    return [
      {
        id: run.id,
        finishedAt: run.finishedAt.toISOString(),
        healthScore: run.healthScore,
        findings: report.findings.map((finding) => ({
          fingerprint: finding.fingerprint,
          title: finding.title,
          severity: finding.severity,
        })),
      },
    ];
  });

  const report = await scanApp({
    runId: input.id,
    baseUrl: input.baseUrl,
    mode: input.mode,
    allowlist: input.allowlist,
    accountA: input.accountA,
    accountB: input.accountB,
    openApiUrl: input.openApiUrl,
    openApiDocument: input.openApiDocument,
    apiAuth: input.apiAuth,
    anthropicApiKey: input.anthropicApiKey,
    model: config.model,
    maxAiCalls: config.maxAiCalls,
    maxAiTokens: config.maxAiTokens,
    maxSteps: config.maxSteps,
    maxPages: config.maxPages,
    maxRunMs: config.maxRunMs,
    screenshotDir: screenshotDir(input.id),
    dismissedFingerprints: dismissals.map((row) => row.fingerprint),
    previousRuns: history,
    onEvent: (event) => publish(input.id, event),
  });

  await prisma.run.update({
    where: { id: input.id },
    data: {
      status: 'complete',
      finishedAt: new Date(report.finishedAt),
      healthScore: report.healthScore,
      recommendation: report.recommendation,
      reportJson: JSON.stringify(report),
    },
  });
}

export async function readReport(id: string): Promise<RunReport | null> {
  const run = await prisma.run.findUnique({ where: { id } });
  if (!run?.reportJson) return null;
  return JSON.parse(run.reportJson) as RunReport;
}

export async function updateFindingStatus(id: string, findingId: string, status: FindingStatus) {
  const run = await prisma.run.findUnique({ where: { id } });
  if (!run?.reportJson) return null;
  const current = JSON.parse(run.reportJson) as RunReport;
  const next = applyStatus(current, findingId, status);
  const finding = next.findings.find((item) => item.id === findingId);
  await prisma.run.update({
    where: { id },
    data: {
      reportJson: JSON.stringify(next),
      healthScore: next.healthScore,
      recommendation: next.recommendation,
    },
  });
  if (finding && (status === 'dismissed' || status === 'not_a_bug' || status === 'confirmed')) {
    await prisma.dismissal.upsert({
      where: { targetHost_fingerprint: { targetHost: run.targetHost, fingerprint: finding.fingerprint } },
      update: { status, updatedAt: new Date() },
      create: {
        id: `${run.targetHost}:${finding.fingerprint}`,
        targetHost: run.targetHost,
        fingerprint: finding.fingerprint,
        status,
      },
    });
  }
  if (finding && status === 'new') {
    await prisma.dismissal.deleteMany({ where: { targetHost: run.targetHost, fingerprint: finding.fingerprint } });
  }
  return next;
}

export async function readScreenshot(runId: string, name: string): Promise<Buffer | null> {
  if (!/^[\w.-]+$/.test(name)) return null;
  try {
    return await readFile(path.join(screenshotDir(runId), name));
  } catch {
    return null;
  }
}
