import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { ScanEvent } from '@ai-tester/shared';
import { fetchRun, listen } from '../api';
import { Findings } from '../components/Findings';
import { currentPhase, LiveRun, PhaseBar } from '../components/LiveRun';
import {
  ApiReport,
  Compare,
  Coverage,
  Defects,
  DownloadLink,
  Execution,
  Gate,
  Perf,
  Risks,
  Security,
  Tests,
  Trace,
} from '../components/Sections';
import { Summary } from '../components/Summary';
import { recommendationLabel, recommendationTone } from '../components/ui';

/** Report sections, grouped the way a release meeting reads them. */
const groups = [
  {
    title: 'Decision',
    items: [
      ['summary', 'Summary'],
      ['gate', 'Go / no-go'],
      ['risks', 'Risks'],
    ],
  },
  {
    title: 'Evidence',
    items: [
      ['findings', 'Findings'],
      ['security', 'Security'],
      ['api', 'API'],
      ['perf', 'Speed & access'],
    ],
  },
  {
    title: 'Testing',
    items: [
      ['tests', 'Test cases'],
      ['execution', 'Execution'],
      ['trace', 'Traceability'],
      ['coverage', 'Coverage'],
    ],
  },
  {
    title: 'History',
    items: [
      ['compare', 'Comparison'],
      ['defects', 'Defects'],
    ],
  },
] as const;

type SectionId = (typeof groups)[number]['items'][number][0];

export function RunPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [events, setEvents] = useState<ScanEvent[]>([]);
  const [section, setSection] = useState<SectionId>('summary');
  const run = useQuery({
    queryKey: ['run', id],
    queryFn: () => fetchRun(id),
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 2000 : false),
  });

  useEffect(() => {
    setEvents([]);
    return listen(id, (event) => {
      setEvents((current) => [...current, event]);
      if (event.type === 'done' || event.type === 'error') {
        void queryClient.invalidateQueries({ queryKey: ['run', id] });
      }
    });
  }, [id, queryClient]);

  const report = run.data?.report;
  const status = run.data?.status;
  const running = status === 'running' || !run.data;
  const phase = currentPhase(events, Boolean(report), status);
  const counts = report
    ? {
        findings: report.findings.length,
        security: report.findings.filter((finding) => ['auth', 'session', 'api'].includes(finding.category)).length,
        tests: report.testCases.length,
        defects: report.findings.filter((finding) => finding.type === 'bug').length,
      }
    : {};

  function choose(next: SectionId) {
    setSection(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <main className="mx-auto max-w-[1280px] px-4 pb-20 pt-6 sm:px-8">
      <RunHeader targetUrl={report?.targetUrl ?? run.data?.targetUrl} status={status} recommendation={report?.recommendation} score={report?.healthScore} />
      {(!report || running) && (
        <div className="mt-5">
          <PhaseBar phase={phase} running={running && !report} />
        </div>
      )}

      {running && !report && <LiveRun runId={id} phase={phase} events={events} />}

      {status === 'failed' && (
        <div role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
          <p className="font-semibold">The run failed.</p>
          <p className="mt-1 text-sm">{run.data?.error || 'Check the URL is reachable from the tester, then try again.'}</p>
        </div>
      )}

      {report && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav aria-label="Report sections" className="lg:sticky lg:top-24 lg:self-start">
            <div className="flex gap-2 overflow-x-auto pb-2 lg:block lg:space-y-5 lg:overflow-visible lg:pb-0">
              {groups.map((group) => (
                <div key={group.title} className="flex shrink-0 gap-1 lg:block">
                  <p className="hidden px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-mist lg:block">{group.title}</p>
                  {group.items.map(([key, label]) => {
                    const count = (counts as Record<string, number | undefined>)[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-current={section === key ? 'page' : undefined}
                        onClick={() => choose(key)}
                        className={`flex w-full shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-md px-3 py-1.5 text-left text-sm font-medium ${
                          section === key ? 'bg-brand text-white' : 'text-ink hover:bg-card'
                        }`}
                      >
                        {label}
                        {count !== undefined && (
                          <span className={`text-xs tabular-nums ${section === key ? 'text-white/80' : 'text-mist'}`}>{count}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="mt-3 lg:mt-6">
              <DownloadLink runId={id} />
              <p className="mt-2 hidden text-xs text-mist lg:block">HTML, Markdown, CSV, JSON, JUnit, SARIF, Playwright, Postman.</p>
            </div>
          </nav>

          <section className="min-w-0">
            {section === 'summary' && <Summary report={report} />}
            {section === 'findings' && <Findings runId={id} report={report} onChange={() => queryClient.invalidateQueries({ queryKey: ['run', id] })} />}
            {section === 'coverage' && <Coverage report={report} />}
            {section === 'tests' && <Tests report={report} runId={id} />}
            {section === 'execution' && <Execution report={report} />}
            {section === 'trace' && <Trace report={report} />}
            {section === 'defects' && <Defects report={report} runId={id} />}
            {section === 'compare' && <Compare report={report} />}
            {section === 'security' && <Security report={report} />}
            {section === 'api' && <ApiReport report={report} />}
            {section === 'perf' && <Perf report={report} />}
            {section === 'risks' && <Risks report={report} />}
            {section === 'gate' && <Gate report={report} />}
          </section>
        </div>
      )}
    </main>
  );
}

function RunHeader({
  targetUrl,
  status,
  recommendation,
  score,
}: {
  targetUrl?: string;
  status?: string;
  recommendation?: string;
  score?: number;
}) {
  const tone = recommendationTone(recommendation);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-mist">Test run</p>
        <p className="truncate font-mono text-sm text-ink">{targetUrl || 'Connecting to the app…'}</p>
      </div>
      {status === 'complete' && score !== undefined ? (
        <span className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold ${tone.chip}`}>
          <span className="tabular-nums">{score}</span>
          <span className="opacity-80">·</span>
          {recommendationLabel(recommendation)}
        </span>
      ) : (
        <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-card px-3 py-1.5 text-sm font-medium">
          {status === 'failed' ? (
            'Failed'
          ) : (
            <>
              <span className="live-dot h-2 w-2 rounded-full bg-brand" />
              In progress
            </>
          )}
        </span>
      )}
    </div>
  );
}
