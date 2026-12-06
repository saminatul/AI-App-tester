import type { ReactNode } from 'react';
import type { RunReport } from '@ai-tester/shared';
import { Card, CheckIcon, Chip, CrossIcon, DashIcon, DownloadIcon, SectionTitle, SeverityChip, StatTile, Table, pathOf } from './ui';

/** Every report section below reads the same stored run. Nothing is recalculated in the browser except counts. */

export function Coverage({ report }: { report: RunReport }) {
  return (
    <div className="space-y-6">
      <SectionTitle title="Coverage" lead="What the run actually exercised, and what it did not. Gaps are listed on purpose." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Pages" value={report.coverage.pages.length} />
        <StatTile label="Endpoints" value={report.coverage.endpoints.length} />
        <StatTile label="Forms" value={report.coverage.forms.length} />
        <StatTile label="Roles" value={report.coverage.roles.length} />
      </div>
      <Table
        headers={['Page', 'URL', 'Status', 'Load']}
        mono={[1]}
        rows={report.coverage.pages.map((page) => [page.title || '—', pathOf(page.url), <StatusCode key="s" code={page.status} />, `${page.loadMs} ms`])}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ListCard title="Flows attempted" items={report.coverage.flows} />
        <ListCard title="Not tested" items={report.notTested} tone="warn" />
      </div>
      <Table
        headers={['Form page', 'Action', 'Inputs tried']}
        mono={[0, 1]}
        rows={report.coverage.forms.map((form) => [pathOf(form.page), pathOf(form.action), form.modes.join(', ')])}
      />
      <p className="text-sm text-mist">Roles used: {report.coverage.roles.join(', ')}</p>
    </div>
  );
}

export function Tests({ report, runId }: { report: RunReport; runId: string }) {
  return (
    <div className="space-y-4">
      <SectionTitle
        title="Generated test cases"
        lead="Written from what the run found. The download includes runnable Playwright specs, CSV, and a Postman collection."
        action={<DownloadLink runId={runId} />}
      />
      <Table
        headers={['ID', 'Title', 'Module', 'Type', 'Priority', 'Status', 'Findings']}
        mono={[0]}
        rows={report.testCases.map((testCase) => [
          testCase.id,
          testCase.title,
          testCase.module,
          testCase.type,
          testCase.priority,
          <TestStatus key="s" status={testCase.status} />,
          testCase.findingIds.join(' ') || '—',
        ])}
      />
    </div>
  );
}

export function Execution({ report }: { report: RunReport }) {
  const count = (status: string) => report.testCases.filter((testCase) => testCase.status === status).length;
  const passed = count('pass');
  const total = report.testCases.length;
  const rate = total ? Math.round((passed / total) * 100) : 0;
  return (
    <div className="space-y-6">
      <SectionTitle title="Test execution summary" lead="IEEE 829 style. The downloaded HTML version prints cleanly to PDF." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <StatTile label="Pass" value={passed} tone="good" />
        <StatTile label="Fail" value={count('fail')} tone={count('fail') ? 'bad' : undefined} />
        <StatTile label="Blocked" value={count('blocked')} tone={count('blocked') ? 'warn' : undefined} />
        <StatTile label="Not run" value={count('not_run')} />
        <StatTile label="Pass rate" value={`${rate}%`} />
      </div>
      <Card className="divide-y divide-line">
        <InfoRow label="Scope">{report.targetUrl}</InfoRow>
        <InfoRow label="Environment">
          {report.environment.browser}. Accounts: {report.environment.accounts.join(', ') || 'none'}. Safe mode {report.environment.safeMode ? 'on' : 'off'}.
        </InfoRow>
        <InfoRow label="Approach">AI-guided exploration in a real browser, plus passive API, session, and accessibility checks.</InfoRow>
        <InfoRow label="Known limits">{report.notTested.slice(0, 3).join(' ') || 'None recorded.'}</InfoRow>
        <InfoRow label="Exit criteria">
          <Chip tone={report.gatePassed ? 'good' : 'bad'}>{report.gatePassed ? 'Met' : 'Not met'}</Chip> — the release gate {report.gatePassed ? 'passed' : 'failed'}.
        </InfoRow>
      </Card>
      <div>
        <h3 className="mb-2 font-semibold">Sign-off</h3>
        <Table headers={['Role', 'Name', 'Date', 'Decision']} rows={[['Author', '', '', ''], ['Reviewer', '', '', '']]} />
      </div>
    </div>
  );
}

export function Trace({ report }: { report: RunReport }) {
  const features = [...report.coverage.pages.map((page) => page.url), ...report.coverage.endpoints.map((endpoint) => endpoint.url)];
  const rows = [...new Set(features)].map((feature) => {
    const cases = report.testCases.filter((testCase) => testCase.requirement.includes(feature) || feature.includes(testCase.requirement));
    const findings = [...new Set(cases.flatMap((testCase) => testCase.findingIds))];
    return [
      pathOf(feature),
      cases.map((testCase) => testCase.id).join(' ') || '—',
      findings.join(' ') || '—',
      cases.length ? <Chip key="c" tone="good">Covered</Chip> : <Chip key="c" tone="warn">Untested</Chip>,
    ];
  });
  return (
    <div className="space-y-4">
      <SectionTitle title="Traceability" lead="Each page and endpoint mapped to test cases and findings. Untested features stand out." />
      <Table headers={['Feature', 'Test cases', 'Findings', 'Status']} mono={[0]} rows={rows} />
    </div>
  );
}

export function Defects({ report, runId }: { report: RunReport; runId: string }) {
  const bugs = report.findings.filter((finding) => finding.type === 'bug');
  return (
    <div className="space-y-4">
      <SectionTitle
        title="Defect backlog"
        lead="Ticket-ready bugs. The download has Markdown, CSV, and JSON for bulk import into Jira or GitHub."
        action={
          <a className="rounded-md border border-line bg-card px-3 py-2 text-sm font-semibold hover:bg-sunk" href={`/api/runs/${runId}/tickets.md`}>
            Backlog as Markdown
          </a>
        }
      />
      <Table
        headers={['ID', 'Severity', 'Title', 'Component', 'Location']}
        mono={[0, 4]}
        rows={bugs.map((bug) => [bug.id, <SeverityChip key="s" severity={bug.severity} />, bug.title, bug.category, pathOf(bug.location)])}
      />
    </div>
  );
}

export function Compare({ report }: { report: RunReport }) {
  const comparison = report.comparison;
  const groups: [string, { title: string; severity: RunReport['findings'][number]['severity'] }[], 'bad' | 'good' | 'warn' | 'neutral'][] = [
    ['New', comparison.newFindings, 'bad'],
    ['Fixed', comparison.fixedFindings, 'good'],
    ['Recurring', comparison.recurringFindings, 'neutral'],
    ['Regressed', comparison.regressedFindings, 'warn'],
  ];
  return (
    <div className="space-y-6">
      <SectionTitle title="Compared with the previous run" lead="Same app, earlier runs. Findings are matched by fingerprint." />
      {comparison.previousRunId === null && (
        <Card className="p-4 text-sm text-mist">This is the first stored run for this app. Run it again to see what changed.</Card>
      )}
      <Card className="p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-mist">Score trend</p>
            <p className="mt-1 text-sm text-mist">
              Previous score <strong className="text-ink">{comparison.previousScore ?? '—'}</strong> → now{' '}
              <strong className="text-ink">{report.healthScore}</strong>
            </p>
          </div>
          <Sparkline points={comparison.scoreTrend.map((point) => point.healthScore)} />
        </div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map(([title, items, tone]) => (
          <Card key={title} className="p-4">
            <h3 className="flex items-center gap-2 font-semibold">
              {title} <Chip tone={tone}>{items.length}</Chip>
            </h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {items.length === 0 && <li className="text-mist">None.</li>}
              {items.map((item) => (
                <li key={item.title} className="flex items-center gap-2">
                  <SeverityChip severity={item.severity} />
                  <span>{item.title}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function Security({ report }: { report: RunReport }) {
  const rows = report.findings.filter((finding) => ['auth', 'session', 'api'].includes(finding.category));
  return (
    <div className="space-y-4">
      <SectionTitle title="Security posture" lead="Auth, session, cookie, CSRF, header, CORS, and API-auth findings mapped to OWASP." />
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
        Passive checks only. This is not a penetration test. Nothing was exploited.
      </p>
      {rows.length === 0 && <Card className="p-4 text-sm text-mist">No security findings in this run.</Card>}
      {rows.map((finding) => (
        <Card key={finding.id} className="p-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-mist">{finding.id}</span>
            <SeverityChip severity={finding.severity} />
            {finding.owasp.map((item) => (
              <Chip key={item}>{item}</Chip>
            ))}
          </div>
          <h3 className="mt-2 font-bold">{finding.title}</h3>
          <p className="mt-1 text-sm">{finding.plainEnglish}</p>
          <p className="mt-2 flex gap-2 text-sm">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-pine" />
            <span>
              <strong>Fix:</strong> {finding.suggestedFix}
            </span>
          </p>
        </Card>
      ))}
    </div>
  );
}

export function ApiReport({ report }: { report: RunReport }) {
  const rows = report.endpoints.flatMap((endpoint) =>
    endpoint.scenarios.map((scenario) => [
      endpoint.method,
      endpoint.path,
      scenario.name,
      scenario.expected,
      <StatusCode key="c" code={scenario.received} />,
      scenario.ok ? <Chip key="r" tone="good">OK</Chip> : <Chip key="r" tone="bad">Fail</Chip>,
      `${scenario.durationMs} ms`,
    ]),
  );
  return (
    <div className="space-y-4">
      <SectionTitle title="API test report" lead="Per endpoint: no token, invalid token, expired token, signed in, and any auth header you supplied." />
      <Table headers={['Method', 'Path', 'Scenario', 'Expected', 'Got', 'Result', 'Time']} mono={[0, 1]} rows={rows} />
      {report.endpoints.length > 0 && (
        <Table
          headers={['Endpoint', 'Schema', 'Latency p50 / max']}
          mono={[0]}
          rows={report.endpoints.map((endpoint) => {
            const sorted = [...endpoint.latencyMs].sort((a, b) => a - b);
            const p50 = sorted[Math.floor(sorted.length / 2)] ?? 0;
            return [`${endpoint.method} ${endpoint.path}`, endpoint.schemaNote, `${p50} / ${sorted[sorted.length - 1] ?? 0} ms`];
          })}
        />
      )}
    </div>
  );
}

export function Perf({ report }: { report: RunReport }) {
  return (
    <div className="space-y-6">
      <SectionTitle title="Speed and accessibility" lead="Timings from this browser session (not field Core Web Vitals) and axe-core rules mapped to WCAG." />
      <Table
        headers={['Page', 'Load', 'TTFB', 'First paint']}
        mono={[0]}
        rows={report.performance.pages.map((page) => [
          pathOf(page.url),
          <Ms key="l" ms={page.loadMs} slow={2500} />,
          `${page.ttfbMs} ms`,
          page.fcpMs === null ? '—' : `${Math.round(page.fcpMs)} ms`,
        ])}
      />
      <div>
        <h3 className="mb-2 font-semibold">Slow requests (over 2 s)</h3>
        <Table
          headers={['Request', 'Time', 'Status']}
          mono={[0]}
          rows={report.performance.slowRequests.map((req) => [`${req.method} ${pathOf(req.url)}`, <Ms key="t" ms={req.durationMs} slow={2000} />, String(req.status)])}
        />
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Accessibility violations</h3>
        <Table
          headers={['Rule', 'Impact', 'WCAG', 'Elements', 'Pages']}
          mono={[0]}
          rows={report.accessibility.map((row) => [
            row.rule,
            <Chip key="i" tone={row.impact === 'critical' || row.impact === 'serious' ? 'bad' : 'warn'}>
              {row.impact}
            </Chip>,
            row.wcag || '—',
            String(row.count),
            row.pages.map(pathOf).join(', '),
          ])}
        />
      </div>
    </div>
  );
}

export function Risks({ report }: { report: RunReport }) {
  return (
    <div className="space-y-4">
      <SectionTitle title="Risk register" lead="Likelihood × impact, each with a suggested mitigation. Owners are left for the team to fill in." />
      <Table
        headers={['Risk', 'Likelihood', 'Impact', 'Score', 'Owner', 'Mitigation']}
        rows={report.risks.map((risk) => [
          risk.title,
          String(risk.likelihood),
          String(risk.impact),
          <span key="s" className={`inline-flex min-w-[2rem] justify-center rounded-md px-1.5 py-0.5 text-xs font-bold ${risk.score >= 16 ? 'bg-red-700 text-white' : risk.score >= 9 ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-sunk'}`}>
            {risk.score}
          </span>,
          risk.owner,
          risk.mitigation,
        ])}
      />
    </div>
  );
}

export function Gate({ report }: { report: RunReport }) {
  return (
    <div className="space-y-4">
      <SectionTitle title="Go / no-go checklist" lead="An automatic gate. The CLI exits with code 1 when it fails, which is the CI signal." />
      <Card
        className={`flex items-center gap-4 p-5 ${report.gatePassed ? 'border-emerald-300 dark:border-emerald-800' : 'border-red-300 dark:border-red-800'}`}
      >
        <span
          className={`inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-white ${report.gatePassed ? 'bg-brand' : 'bg-red-700'}`}
        >
          {report.gatePassed ? <CheckIcon className="h-8 w-8" /> : <CrossIcon className="h-8 w-8" />}
        </span>
        <div>
          <p className="text-3xl font-bold tracking-tight">{report.gatePassed ? 'GATE PASSED' : 'GATE FAILED'}</p>
          <p className="text-sm text-mist">
            {report.readiness.filter((item) => item.status === 'pass').length} of {report.readiness.length} checks passed.
          </p>
        </div>
      </Card>
      <Card className="divide-y divide-line">
        {report.readiness.map((item) => (
          <div key={item.id} className="flex items-start gap-3 px-4 py-3">
            <span
              className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                item.status === 'pass' ? 'bg-brand text-white' : item.status === 'fail' ? 'bg-red-700 text-white' : 'bg-sunk text-mist'
              }`}
            >
              {item.status === 'pass' ? <CheckIcon className="h-4 w-4" /> : item.status === 'fail' ? <CrossIcon className="h-4 w-4" /> : <DashIcon className="h-4 w-4" />}
            </span>
            <div className="min-w-0">
              <p className="font-semibold">{item.label}</p>
              <p className="text-sm text-mist">{item.detail}</p>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}

export function DownloadLink({ runId }: { runId: string }) {
  return (
    <a
      className="inline-flex items-center gap-2 rounded-md bg-brand px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
      href={`/api/runs/${runId}/download`}
    >
      <DownloadIcon className="h-4 w-4" />
      Download all reports (zip)
    </a>
  );
}

function ListCard({ title, items, tone }: { title: string; items: string[]; tone?: 'warn' }) {
  return (
    <Card className="p-4">
      <h3 className="flex items-center gap-2 font-semibold">
        {title} <Chip tone={tone ?? 'neutral'}>{items.length}</Chip>
      </h3>
      <ul className="mt-2 space-y-1.5 text-sm">
        {items.length === 0 && <li className="text-mist">None.</li>}
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span aria-hidden="true" className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${tone === 'warn' ? 'bg-gold' : 'bg-mist'}`} />
            {item}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
      <span className="font-semibold text-mist">{label}</span>
      <span className="break-words">{children}</span>
    </div>
  );
}

function StatusCode({ code }: { code: number }) {
  const tone = code >= 500 || code === 0 ? 'bad' : code >= 400 ? 'warn' : 'good';
  return <Chip tone={tone}>{code || 'none'}</Chip>;
}

function TestStatus({ status }: { status: RunReport['testCases'][number]['status'] }) {
  const map = { pass: ['Pass', 'good'], fail: ['Fail', 'bad'], blocked: ['Blocked', 'warn'], not_run: ['Not run', 'neutral'] } as const;
  const [label, tone] = map[status];
  return <Chip tone={tone}>{label}</Chip>;
}

function Ms({ ms, slow }: { ms: number; slow: number }) {
  return <span className={ms >= slow ? 'font-semibold text-clay' : ''}>{ms} ms</span>;
}

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return <p className="text-sm text-mist">Needs two runs to draw a trend.</p>;
  const width = 220;
  const height = 56;
  const step = (width - 8) / (points.length - 1);
  const y = (value: number) => height - 4 - (value / 100) * (height - 8);
  const path = points.map((value, index) => `${index === 0 ? 'M' : 'L'}${(4 + index * step).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Score trend: ${points.join(', ')}`}>
      <line x1="0" x2={width} y1={y(80)} y2={y(80)} stroke="rgb(var(--line))" strokeDasharray="4 4" />
      <path d={path} fill="none" stroke="rgb(var(--brand))" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((value, index) => (
        <circle key={index} cx={4 + index * step} cy={y(value)} r="3.5" fill="rgb(var(--brand))" />
      ))}
    </svg>
  );
}
