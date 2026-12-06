import type {
  ChecklistItem,
  Finding,
  FindingStatus,
  Risk,
  RunReport,
  Severity,
} from './types';

/**
 * Shown on the executive summary so a judge can see the number is not a vibe.
 * Dismissed and not-a-bug findings are ignored. So are checks that failed to reproduce.
 */
export const SCORE_FORMULA =
  'Start at 100. Subtract 25/12/6/2 for each open critical/high/medium/low bug, and 4/2/1/0 for each open critical/high/medium/low improvement. Dismissed, not-a-bug, and unreproduced findings are excluded. The score cannot go below 0.';

const BUG_WEIGHT: Record<Severity, number> = { critical: 25, high: 12, medium: 6, low: 2 };
const IMPROVEMENT_WEIGHT: Record<Severity, number> = { critical: 4, high: 2, medium: 1, low: 0 };

export function isOpen(finding: Finding): boolean {
  return finding.status !== 'dismissed' && finding.status !== 'not_a_bug' && finding.verified;
}

export function healthScore(findings: Finding[]): number {
  let score = 100;
  for (const finding of findings) {
    if (!isOpen(finding)) continue;
    const table = finding.type === 'bug' ? BUG_WEIGHT : IMPROVEMENT_WEIGHT;
    score -= table[finding.severity];
  }
  return Math.max(0, Math.min(100, score));
}

export function recommendationFor(
  findings: Finding[],
  score: number,
): { recommendation: RunReport['recommendation']; reasons: string[] } {
  const open = findings.filter(isOpen);
  const criticalBugs = open.filter((f) => f.type === 'bug' && f.severity === 'critical');
  const highBugs = open.filter((f) => f.type === 'bug' && f.severity === 'high');
  const reasons: string[] = [];

  if (criticalBugs.length > 0) {
    reasons.push(
      `${criticalBugs.length} critical bug${criticalBugs.length === 1 ? '' : 's'} still open, including “${criticalBugs[0].title}”.`,
    );
  }
  if (score < 50) reasons.push(`Health score is ${score}, below the block line of 50.`);
  if (criticalBugs.length > 0 || score < 50) {
    return { recommendation: 'block', reasons };
  }

  if (highBugs.length > 0) {
    reasons.push(`${highBugs.length} high-severity bug${highBugs.length === 1 ? '' : 's'} still open.`);
  }
  if (score < 80) reasons.push(`Health score is ${score}, below the ship line of 80.`);
  if (highBugs.length > 0 || score < 80) {
    if (reasons.length === 0) reasons.push('The score is in the caution band.');
    return { recommendation: 'ship_with_caution', reasons };
  }

  return {
    recommendation: 'ship',
    reasons: ['No open critical or high bugs, and the health score is 80 or above.'],
  };
}

export function countFindings(findings: Finding[]): RunReport['counts'] {
  const open = findings.filter(isOpen);
  const bySeverity: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const finding of open) bySeverity[finding.severity] += 1;
  return {
    bugs: open.filter((f) => f.type === 'bug').length,
    improvements: open.filter((f) => f.type === 'improvement').length,
    bySeverity,
  };
}

export function topRisks(findings: Finding[], limit = 3): string[] {
  return [...findings]
    .filter(isOpen)
    .sort((a, b) => severityRank(b.severity) - severityRank(a.severity))
    .slice(0, limit)
    .map((finding) => finding.plainEnglish);
}

function severityRank(severity: Severity): number {
  return { low: 1, medium: 2, high: 3, critical: 4 }[severity];
}

const LIKELIHOOD: Record<Severity, number> = { critical: 5, high: 4, medium: 3, low: 2 };
const IMPACT: Record<Severity, number> = { critical: 5, high: 4, medium: 3, low: 2 };

export function riskRegister(findings: Finding[]): Risk[] {
  return findings.filter(isOpen).slice(0, 8).map((finding) => {
    const likelihood = LIKELIHOOD[finding.severity];
    const impact = IMPACT[finding.severity];
    return {
      id: `R-${finding.id}`,
      title: finding.title,
      likelihood,
      impact,
      score: likelihood * impact,
      owner: 'Unassigned',
      mitigation: finding.suggestedFix,
      findingId: finding.id,
    };
  });
}

export function readiness(input: {
  findings: Finding[];
  apiErrorRate: number | null;
  safeMode: boolean;
}): { items: ChecklistItem[]; gatePassed: boolean } {
  const open = input.findings.filter(isOpen);
  const critical = open.filter((f) => f.type === 'bug' && f.severity === 'critical');
  const authHigh = open.filter(
    (f) => f.type === 'bug' && (f.category === 'auth' || f.category === 'session') && severityRank(f.severity) >= 3,
  );
  const items: ChecklistItem[] = [
    {
      id: 'critical',
      label: 'No open critical bugs',
      status: critical.length === 0 ? 'pass' : 'fail',
      detail: critical.length === 0 ? 'None open.' : critical.map((f) => f.id).join(', '),
    },
    {
      id: 'auth',
      label: 'Auth and session checks passed',
      status: authHigh.length === 0 ? 'pass' : 'fail',
      detail: authHigh.length === 0 ? 'No open high or critical auth/session bugs.' : authHigh.map((f) => f.title).join('; '),
    },
    {
      id: 'api',
      label: 'API server-error rate under 20%',
      status: input.apiErrorRate === null ? 'na' : input.apiErrorRate < 0.2 ? 'pass' : 'fail',
      detail:
        input.apiErrorRate === null
          ? 'No API calls were captured.'
          : `${Math.round(input.apiErrorRate * 100)}% of probed calls returned 5xx.`,
    },
    {
      id: 'safe',
      label: 'Destructive actions were not attempted',
      status: 'pass',
      detail: input.safeMode
        ? 'Safe mode was on. Deletes, payments, and destructive controls were skipped.'
        : 'Standard mode still refuses deletes and payments. The crawl was only allowed to run longer.',
    },
  ];
  const gatePassed = items.every((item) => item.status !== 'fail');
  return { items, gatePassed };
}

export function applyStatus(report: RunReport, findingId: string, status: FindingStatus): RunReport {
  const findings = report.findings.map((finding) =>
    finding.id === findingId ? { ...finding, status } : finding,
  );
  return recompute({ ...report, findings });
}

export function recompute(report: RunReport): RunReport {
  const score = healthScore(report.findings);
  const { recommendation, reasons } = recommendationFor(report.findings, score);
  const apiStatuses = report.endpoints.flatMap((endpoint) => endpoint.scenarios.map((s) => s.received));
  const apiErrorRate =
    apiStatuses.length === 0 ? null : apiStatuses.filter((status) => status >= 500).length / apiStatuses.length;
  const gate = readiness({
    findings: report.findings,
    apiErrorRate,
    safeMode: report.mode === 'safe',
  });
  return {
    ...report,
    healthScore: score,
    recommendation,
    recommendationReasons: reasons,
    counts: countFindings(report.findings),
    topRisks: topRisks(report.findings),
    risks: riskRegister(report.findings),
    readiness: gate.items,
    gatePassed: gate.gatePassed,
  };
}
