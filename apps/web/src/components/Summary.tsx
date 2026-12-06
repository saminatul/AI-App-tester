import type { RunReport } from '@ai-tester/shared';
import { AiDecisionRow, Card, Chip, recommendationLabel, recommendationTone, SparkIcon, StatTile } from './ui';

/** The decision page: the part a non-engineer reads first. */
export function Summary({ report }: { report: RunReport }) {
  const tone = recommendationTone(report.recommendation);
  const minutes = Math.floor(report.durationMs / 60000);
  const seconds = Math.round((report.durationMs % 60000) / 1000);
  const aiFindings = report.findings.filter((finding) => finding.source === 'ai').length;

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="grid gap-6 p-5 sm:p-7 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
          <ScoreRing score={report.healthScore} color={tone.ring} />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mist">Release recommendation</p>
            <p className={`mt-2 inline-flex items-center rounded-lg px-4 py-2 text-2xl font-bold tracking-tight sm:text-3xl ${tone.chip}`}>
              {recommendationLabel(report.recommendation)}
            </p>
            <ul className="mt-4 space-y-1.5">
              {report.recommendationReasons.map((reason) => (
                <li key={reason} className="flex gap-2 text-[15px]">
                  <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-mist" />
                  {reason}
                </li>
              ))}
            </ul>
            <p className="mt-4 break-all font-mono text-xs text-mist">{report.targetUrl}</p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Bugs" value={report.counts.bugs} tone={report.counts.bugs > 0 ? 'bad' : 'good'} />
        <StatTile label="Improvements" value={report.counts.improvements} tone={report.counts.improvements > 0 ? 'warn' : undefined} />
        <StatTile label="Pages explored" value={report.coverage.pages.length} />
        <StatTile label="Run time" value={minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Critical" value={report.counts.bySeverity.critical} tone={report.counts.bySeverity.critical ? 'bad' : undefined} />
        <StatTile label="High" value={report.counts.bySeverity.high} tone={report.counts.bySeverity.high ? 'bad' : undefined} />
        <StatTile label="Medium" value={report.counts.bySeverity.medium} tone={report.counts.bySeverity.medium ? 'warn' : undefined} />
        <StatTile label="Low" value={report.counts.bySeverity.low} />
      </div>

      <section>
        <h2 className="text-xl font-bold tracking-tight">Top risks, in plain English</h2>
        <ol className="mt-3 grid gap-3 lg:grid-cols-3">
          {report.topRisks.length === 0 && <li className="text-mist">No open risks.</li>}
          {report.topRisks.map((risk, index) => (
            <li key={risk}>
              <Card className="h-full p-4">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-red-100 text-sm font-bold text-red-800 dark:bg-red-950 dark:text-red-200">
                  {index + 1}
                </span>
                <p className="mt-2 text-[15px] leading-snug">{risk}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <SparkIcon className="h-4 w-4 text-accent" />
              How the AI tested this app
            </h2>
            <p className="text-sm text-mist">Each step Claude chose, each input it picked, and each verdict it gave.</p>
          </div>
          {report.ai.used && (
            <div className="flex flex-wrap gap-2">
              {report.ai.model && <Chip tone="brand">{report.ai.model}</Chip>}
              <Chip>{report.ai.calls} calls</Chip>
              <Chip>{report.ai.tokens.toLocaleString()} tokens</Chip>
              <Chip>{aiFindings} found by AI</Chip>
            </div>
          )}
        </div>
        {!report.ai.used && (
          <p className="m-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
            {report.ai.note}
          </p>
        )}
        {report.ai.used && (
          <>
            <p className="px-5 pt-4 text-sm text-mist">{report.ai.note}</p>
            <ol className="max-h-[420px] divide-y divide-line overflow-auto">
              {report.ai.decisions.length === 0 && <li className="px-5 py-4 text-sm text-mist">No decisions were recorded.</li>}
              {report.ai.decisions.map((decision, index) => (
                <li key={index} className="px-5 py-3">
                  <AiDecisionRow decision={decision} />
                </li>
              ))}
            </ol>
          </>
        )}
      </Card>

      <div className="rounded-lg border border-line bg-sunk px-4 py-3 text-sm text-mist">
        <p className="font-semibold text-ink">How the score works</p>
        <p className="mt-1">{report.scoreFormula}</p>
      </div>
    </div>
  );
}

function ScoreRing({ score, color }: { score: number; color: string }) {
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, score)) / 100) * circumference;
  return (
    <div className="relative mx-auto h-44 w-44 shrink-0" role="img" aria-label={`Health score ${score} out of 100`}>
      <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
        <circle cx="80" cy="80" r={radius} fill="none" stroke="rgb(var(--line))" strokeWidth="14" />
        <circle
          cx="80"
          cy="80"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-5xl font-bold tabular-nums tracking-tight">{score}</span>
        <span className="text-xs font-semibold uppercase tracking-wide text-mist">Health / 100</span>
      </div>
    </div>
  );
}
