import type { ComparisonItem, PreviousRunSnapshot, RunComparison, Severity } from './types';

function item(entry: { fingerprint: string; title: string; severity: Severity }): ComparisonItem {
  return { fingerprint: entry.fingerprint, title: entry.title, severity: entry.severity };
}

/**
 * New = only in this run.
 * Fixed = in the previous run, gone now.
 * Recurring = in both.
 * Regressed = gone in the previous run, but present in an older run and back now.
 */
export function compareRuns(
  current: { id: string; findings: { fingerprint: string; title: string; severity: Severity }[] },
  history: PreviousRunSnapshot[],
): RunComparison {
  const previous = history[0] ?? null;
  const older = history.slice(1);
  const currentMap = new Map(current.findings.map((f) => [f.fingerprint, f]));
  const previousMap = new Map((previous?.findings ?? []).map((f) => [f.fingerprint, f]));
  const olderSet = new Set(older.flatMap((run) => run.findings.map((f) => f.fingerprint)));

  const fresh: ComparisonItem[] = [];
  const recurring: ComparisonItem[] = [];
  const regressed: ComparisonItem[] = [];
  for (const finding of current.findings) {
    if (previousMap.has(finding.fingerprint)) recurring.push(item(finding));
    else if (olderSet.has(finding.fingerprint)) regressed.push(item(finding));
    else fresh.push(item(finding));
  }
  const fixed: ComparisonItem[] = [];
  for (const finding of previous?.findings ?? []) {
    if (!currentMap.has(finding.fingerprint)) fixed.push(item(finding));
  }

  const trend = [...history]
    .reverse()
    .map((run) => ({ runId: run.id, finishedAt: run.finishedAt, healthScore: run.healthScore }));

  return {
    previousRunId: previous?.id ?? null,
    previousScore: previous?.healthScore ?? null,
    scoreTrend: trend,
    newFindings: fresh,
    fixedFindings: fixed,
    recurringFindings: recurring,
    regressedFindings: regressed,
  };
}
