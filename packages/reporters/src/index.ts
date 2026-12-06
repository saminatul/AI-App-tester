import { playwrightConfig, postmanCollection } from '@ai-tester/testgen';
import type { Finding, RunReport, TestCase } from '@ai-tester/shared';
import { csv, escapeHtml, layout, recommendationClass, recommendationLabel } from './format';

export interface ReportFile {
  path: string;
  content: string;
}

export function renderReportFiles(report: RunReport): ReportFile[] {
  const files: ReportFile[] = [
    { path: 'index.html', content: indexPage(report) },
    { path: 'executive-summary.html', content: executiveHtml(report) },
    { path: 'executive-summary.md', content: executiveMarkdown(report) },
    { path: 'findings.html', content: findingsHtml(report) },
    { path: 'findings.json', content: JSON.stringify(report.findings, null, 2) },
    { path: 'coverage.html', content: coverageHtml(report) },
    { path: 'test-cases.html', content: testCasesHtml(report) },
    { path: 'test-cases.md', content: testCasesMarkdown(report.testCases) },
    { path: 'test-cases.csv', content: testCasesCsv(report.testCases) },
    { path: 'test-cases.json', content: JSON.stringify(report.testCases, null, 2) },
    { path: 'execution-summary.html', content: executionHtml(report) },
    { path: 'traceability.html', content: traceabilityHtml(report) },
    { path: 'traceability.csv', content: traceabilityCsv(report) },
    { path: 'defects.md', content: defectsMarkdown(report.findings) },
    { path: 'defects.csv', content: defectsCsv(report.findings) },
    { path: 'defects.json', content: JSON.stringify(report.findings.filter((f) => f.type === 'bug'), null, 2) },
    { path: 'comparison.html', content: comparisonHtml(report) },
    { path: 'security.html', content: securityHtml(report) },
    { path: 'security.md', content: securityMarkdown(report) },
    { path: 'api-report.html', content: apiHtml(report) },
    { path: 'api-report.json', content: JSON.stringify(report.endpoints, null, 2) },
    { path: 'performance-accessibility.html', content: perfA11yHtml(report) },
    { path: 'risk-register.html', content: riskHtml(report) },
    { path: 'risk-register.csv', content: riskCsv(report) },
    { path: 'readiness.html', content: readinessHtml(report) },
    { path: 'junit.xml', content: junitXml(report) },
    { path: 'results.sarif', content: JSON.stringify(sarif(report), null, 2) },
    { path: 'postman-collection.json', content: JSON.stringify(postmanCollection(report.targetUrl, report.testCases), null, 2) },
    { path: 'run.json', content: JSON.stringify(report, null, 2) },
    { path: 'playwright/playwright.config.ts', content: playwrightConfig() },
    { path: 'playwright/README.md', content: 'Run with `npx playwright test` from this folder after installing Playwright.\n' },
  ];

  const byFile = new Map<string, string[]>();
  for (const testCase of report.testCases) {
    const name = `${testCase.module || 'app'}.spec.ts`;
    const list = byFile.get(name) ?? [];
    list.push(specFor(testCase, report.targetUrl));
    byFile.set(name, list);
  }
  for (const [name, bodies] of byFile) {
    files.push({
      path: `playwright/tests/${name}`,
      content: `import { test, expect } from '@playwright/test';\n\n${bodies.join('\n')}`,
    });
  }
  return files;
}

function indexPage(report: RunReport): string {
  const links = [
    ['executive-summary.html', 'Executive summary'],
    ['findings.html', 'Findings'],
    ['coverage.html', 'Coverage'],
    ['test-cases.html', 'Test cases'],
    ['execution-summary.html', 'Test execution summary'],
    ['traceability.html', 'Traceability'],
    ['comparison.html', 'Run comparison'],
    ['security.html', 'Security posture'],
    ['api-report.html', 'API'],
    ['performance-accessibility.html', 'Performance and accessibility'],
    ['risk-register.html', 'Risk register'],
    ['readiness.html', 'Release readiness'],
  ];
  return layout(
    'Report pack',
    `<p class="meta">${escapeHtml(report.targetUrl)} · ${escapeHtml(report.id)}</p>
     <ul>${links.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}</ul>`,
  );
}

function executiveHtml(report: RunReport): string {
  return layout(
    'Executive summary',
    `<p class="meta">${escapeHtml(report.targetUrl)} · ${Math.round(report.durationMs / 1000)}s · mode ${report.mode}</p>
     <p class="score">${report.healthScore}</p>
     <p>Health score out of 100. <span class="${recommendationClass(report.recommendation)}">${recommendationLabel(report.recommendation)}</span></p>
     <h2>Why</h2>
     <ul>${report.recommendationReasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}</ul>
     <h2>Top risks</h2>
     <ol>${report.topRisks.map((risk) => `<li>${escapeHtml(risk)}</li>`).join('') || '<li>None.</li>'}</ol>
     <h2>Counts</h2>
     <p>${report.counts.bugs} bugs · ${report.counts.improvements} improvements · critical ${report.counts.bySeverity.critical}, high ${report.counts.bySeverity.high}, medium ${report.counts.bySeverity.medium}, low ${report.counts.bySeverity.low}.</p>
     <h2>How the AI tested this app</h2>
     ${aiHtml(report)}
     <h2>Scoring formula</h2>
     <p>${escapeHtml(report.scoreFormula)}</p>`,
  );
}

/** The model's decision log, so a reader can see what the AI actually did. */
function aiHtml(report: RunReport): string {
  const ai = report.ai;
  const head = `<p class="meta">${escapeHtml(ai.note)}${ai.used ? ` · ${ai.calls} calls · ${ai.tokens.toLocaleString('en')} tokens · ${report.findings.filter((f) => f.source === 'ai').length} findings raised by AI review` : ''}</p>`;
  const decisions = ai.decisions ?? [];
  if (decisions.length === 0) return head;
  return `${head}<table><thead><tr><th>Step</th><th>Verdict</th><th>What Claude decided</th></tr></thead><tbody>${decisions
    .map(
      (decision) =>
        `<tr><td>${escapeHtml(decision.kind)}</td><td>${decision.verdict ? `<span class="pill ${decision.verdict === 'bug' ? 'block' : decision.verdict === 'fine' ? 'ship' : 'caution'}">${decision.verdict}</span>` : ''}</td><td>${escapeHtml(decision.message)}</td></tr>`,
    )
    .join('')}</tbody></table>`;
}

export function executiveMarkdown(report: RunReport): string {
  return `# Executive summary

Target: ${report.targetUrl}
Duration: ${Math.round(report.durationMs / 1000)}s
Mode: ${report.mode}

## Health score: ${report.healthScore} / 100

Recommendation: **${recommendationLabel(report.recommendation)}**

${report.recommendationReasons.map((reason) => `- ${reason}`).join('\n')}

## Top risks

${report.topRisks.map((risk, index) => `${index + 1}. ${risk}`).join('\n') || 'None.'}

## Counts

- Bugs: ${report.counts.bugs}
- Improvements: ${report.counts.improvements}
- Critical ${report.counts.bySeverity.critical} / High ${report.counts.bySeverity.high} / Medium ${report.counts.bySeverity.medium} / Low ${report.counts.bySeverity.low}

## How the AI tested this app

${report.ai.note}${report.ai.used ? ` (${report.ai.calls} calls, ${report.ai.tokens} tokens)` : ''}

${(report.ai.decisions ?? []).map((decision) => `- **${decision.kind}${decision.verdict ? ` · ${decision.verdict}` : ''}** ${decision.message}`).join('\n')}

## Scoring formula

${report.scoreFormula}
`;
}

function findingsHtml(report: RunReport): string {
  const rows = report.findings
    .map((finding) => {
      const blob = [
        finding.type,
        finding.category,
        finding.severity,
        finding.confidence,
        finding.status,
        finding.source === 'ai' ? 'found-by-ai' : 'found-by-rules',
        finding.title,
        finding.location,
        finding.plainEnglish,
      ]
        .join(' ')
        .toLowerCase();
      return `<tr data-blob="${escapeHtml(blob)}">
        <td>${escapeHtml(finding.id)}</td>
        <td>${escapeHtml(finding.type)}</td>
        <td>${escapeHtml(finding.category)}</td>
        <td>${escapeHtml(finding.severity)}</td>
        <td>${escapeHtml(finding.confidence)}</td>
        <td>${escapeHtml(finding.status)}</td>
        <td>${finding.source === 'ai' ? '<span class="pill caution">AI review</span>' : 'Rules'}</td>
        <td><strong>${escapeHtml(finding.title)}</strong><br/>${escapeHtml(finding.plainEnglish)}<br/><span class="meta">${escapeHtml(finding.location)}</span>
          <details><summary>Evidence and fix</summary>
            <p><strong>Expected.</strong> ${escapeHtml(finding.expected)}</p>
            <p><strong>Actual.</strong> ${escapeHtml(finding.actual)}</p>
            <p><strong>Fix.</strong> ${escapeHtml(finding.suggestedFix)}</p>
            <p>Fingerprint <code>${escapeHtml(finding.fingerprint)}</code> · verified ${finding.verified ? 'yes' : 'no'}</p>
            <pre>${escapeHtml(finding.reproSnippet || finding.evidence.requestResponse || finding.evidence.networkExcerpt || '')}</pre>
          </details>
        </td>
      </tr>`;
    })
    .join('');
  return layout(
    'Findings',
    `<div class="filters noprint">
       <input id="q" placeholder="Search" />
       <select id="type"><option value="">Type</option><option>bug</option><option>improvement</option></select>
       <select id="severity"><option value="">Severity</option><option>critical</option><option>high</option><option>medium</option><option>low</option></select>
       <select id="category"><option value="">Category</option>${['functional', 'reliability', 'performance', 'auth', 'api', 'session', 'accessibility', 'ux'].map((c) => `<option>${c}</option>`).join('')}</select>
       <select id="confidence"><option value="">Confidence</option><option>high</option><option>medium</option><option>low</option></select>
       <select id="status"><option value="">Status</option><option>new</option><option>confirmed</option><option>dismissed</option><option>not_a_bug</option></select>
       <select id="source"><option value="">Found by</option><option value="found-by-ai">AI review</option><option value="found-by-rules">Rules</option></select>
     </div>
     <table id="findings"><thead><tr><th>ID</th><th>Type</th><th>Category</th><th>Severity</th><th>Confidence</th><th>Status</th><th>Found by</th><th>Detail</th></tr></thead>
     <tbody>${rows}</tbody></table>
     <script>
       const q = document.getElementById('q');
       const selects = ['type', 'severity', 'category', 'confidence', 'status', 'source'].map((id) => document.getElementById(id));
       function apply() {
         const query = q.value.toLowerCase();
         for (const row of document.querySelectorAll('#findings tbody tr')) {
           const words = (row.getAttribute('data-blob') || '').split(' ');
           const blob = words.join(' ');
           const ok = blob.includes(query) && selects.every((select) => select.value === '' || words.includes(select.value));
           row.style.display = ok ? '' : 'none';
         }
       }
       q.oninput = apply;
       selects.forEach((select) => { select.onchange = apply; });
     </script>`,
  );
}

function coverageHtml(report: RunReport): string {
  return layout(
    'Coverage',
    `<h2>Pages</h2>${table(['URL', 'Title', 'Status', 'Load ms'], report.coverage.pages.map((p) => [p.url, p.title, String(p.status), String(p.loadMs)]))}
     <h2>Flows</h2><ul>${report.coverage.flows.map((flow) => `<li>${escapeHtml(flow)}</li>`).join('')}</ul>
     <h2>Endpoints</h2>${table(['Method', 'URL', 'Statuses'], report.coverage.endpoints.map((e) => [e.method, e.url, e.statuses.join(', ')]))}
     <h2>Forms</h2>${table(['Page', 'Action', 'Modes'], report.coverage.forms.map((f) => [f.page, f.action, f.modes.join(', ')]))}
     <h2>Roles</h2><p>${escapeHtml(report.coverage.roles.join(', ') || 'Anonymous only')}</p>
     <h2>Not tested</h2><ul>${report.notTested.map((item) => `<li>${escapeHtml(item)}</li>`).join('') || '<li>None recorded.</li>'}</ul>`,
  );
}

function testCasesHtml(report: RunReport): string {
  return layout(
    'Generated test cases',
    table(
      ['ID', 'Title', 'Module', 'Type', 'Priority', 'Status', 'Expected', 'Actual', 'Findings'],
      report.testCases.map((testCase) => [
        testCase.id,
        testCase.title,
        testCase.module,
        testCase.type,
        testCase.priority,
        testCase.status,
        testCase.expected,
        testCase.actual,
        testCase.findingIds.join(' '),
      ]),
    ),
  );
}

function testCasesMarkdown(cases: TestCase[]): string {
  return ['# Test cases', '', ...cases.map((testCase) => `## ${testCase.id} ${testCase.title}\n\n- Type: ${testCase.type}\n- Priority: ${testCase.priority}\n- Status: ${testCase.status}\n- Steps: ${testCase.steps.join(' ')}\n- Expected: ${testCase.expected}\n- Actual: ${testCase.actual}\n`)].join('\n');
}

function testCasesCsv(cases: TestCase[]): string {
  return csv([
    ['id', 'title', 'module', 'type', 'priority', 'preconditions', 'test data', 'steps', 'expected', 'actual', 'status', 'findings', 'requirement'],
    ...cases.map((testCase) => [
      testCase.id,
      testCase.title,
      testCase.module,
      testCase.type,
      testCase.priority,
      testCase.preconditions,
      testCase.testData,
      testCase.steps.join(' | '),
      testCase.expected,
      testCase.actual,
      testCase.status,
      testCase.findingIds.join(' '),
      testCase.requirement,
    ]),
  ]);
}

function executionHtml(report: RunReport): string {
  const total = report.testCases.length || 1;
  const passed = report.testCases.filter((testCase) => testCase.status === 'pass').length;
  const failed = report.testCases.filter((testCase) => testCase.status === 'fail').length;
  const blocked = report.testCases.filter((testCase) => testCase.status === 'blocked').length;
  const passRate = Math.round((passed / total) * 100);
  return layout(
    'Test execution summary',
    `<p class="meta">IEEE 829 style · identifier ${escapeHtml(report.id)}</p>
     <h2>Scope</h2><p>Exploratory pass of ${escapeHtml(report.targetUrl)} in ${report.mode} mode.</p>
     <h2>Environment</h2><p>Browser ${escapeHtml(report.environment.browser)}. Accounts: ${escapeHtml(report.environment.accounts.join(', ') || 'none')}. AI: ${escapeHtml(report.ai.note)}</p>
     <h2>Approach</h2><p>Observe the running app, let the AI choose a next safe action and invent form inputs, act with Playwright, have the AI judge each result, then keep only findings that quote captured evidence. Failing HTTP checks are repeated.</p>
     <h2>Results</h2>
     <p>Pass ${passed} · Fail ${failed} · Blocked ${blocked} · Pass rate ${passRate}%.</p>
     <h2>Deviations</h2><p>${escapeHtml(report.notTested[0] || 'None.')}</p>
     <h2>Known limitations</h2><ul>${report.notTested.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
     <h2>Exit criteria</h2><p>The release gate is ${report.gatePassed ? 'met' : 'not met'}. Recommendation: ${recommendationLabel(report.recommendation)}.</p>
     <h2>Sign-off</h2>
     <table><tr><th>Role</th><th>Name</th><th>Date</th><th>Decision</th></tr>
     <tr><td>Author</td><td></td><td></td><td></td></tr>
     <tr><td>Reviewer</td><td></td><td></td><td></td></tr></table>`,
  );
}

function traceabilityHtml(report: RunReport): string {
  return layout('Traceability', table(['Feature', 'Test cases', 'Findings', 'Gap'], traceRows(report)));
}

function traceabilityCsv(report: RunReport): string {
  return csv([['feature', 'test cases', 'findings', 'gap'], ...traceRows(report)]);
}

function traceRows(report: RunReport): string[][] {
  const features = [
    ...report.coverage.pages.map((page) => page.url),
    ...report.coverage.endpoints.map((endpoint) => endpoint.url),
  ];
  const unique = [...new Set(features)];
  return unique.map((feature) => {
    let path = feature;
    try {
      path = new URL(feature).pathname;
    } catch {
      /* keep */
    }
    const cases = report.testCases.filter((testCase) => testCase.requirement.includes(path) || testCase.requirement === feature);
    const findingIds = [...new Set(cases.flatMap((testCase) => testCase.findingIds))];
    return [feature, cases.map((testCase) => testCase.id).join(' ') || '—', findingIds.join(' ') || '—', cases.length === 0 ? 'untested' : 'covered'];
  });
}

export function defectsMarkdown(findings: Finding[]): string {
  const bugs = findings.filter((finding) => finding.type === 'bug');
  return ['# Defect backlog', '', ...bugs.map((finding) => `## ${finding.id} ${finding.title}

- Severity: ${finding.severity}
- Priority: ${finding.severity === 'critical' || finding.severity === 'high' ? 'P1' : 'P2'}
- Component: ${finding.category}
- Labels: ai-tester, ${finding.category}, ${finding.severity}, ${finding.type}
- Fingerprint: ${finding.fingerprint}
- Location: ${finding.location}

### Steps
${finding.stepsToReproduce.map((step, index) => `${index + 1}. ${step}`).join('\n')}

Expected: ${finding.expected}
Actual: ${finding.actual}

### Suggested fix
${finding.suggestedFix}
`)].join('\n');
}

function defectsCsv(findings: Finding[]): string {
  return csv([
    ['id', 'title', 'type', 'severity', 'priority', 'component', 'labels', 'fingerprint', 'steps', 'expected', 'actual'],
    ...findings.map((finding) => [
      finding.id,
      finding.title,
      finding.type,
      finding.severity,
      finding.severity === 'critical' || finding.severity === 'high' ? 'P1' : 'P2',
      finding.category,
      `ai-tester ${finding.category} ${finding.severity} ${finding.type}`,
      finding.fingerprint,
      finding.stepsToReproduce.join(' | '),
      finding.expected,
      finding.actual,
    ]),
  ]);
}

function comparisonHtml(report: RunReport): string {
  const comparison = report.comparison;
  const bars = comparison.scoreTrend
    .map((point) => `<div>${escapeHtml(point.runId)} · ${point.healthScore}</div>`)
    .join('');
  const section = (title: string, items: { title: string; severity: string }[]) =>
    `<h2>${title} (${items.length})</h2><ul>${items.map((item) => `<li>${escapeHtml(item.severity)} — ${escapeHtml(item.title)}</li>`).join('') || '<li>None.</li>'}</ul>`;
  return layout(
    'Run comparison',
    `<p class="meta">Previous run: ${escapeHtml(comparison.previousRunId || 'none')} ${comparison.previousScore === null ? '' : `· score ${comparison.previousScore}`}</p>
     <h2>Score trend</h2>${bars || '<p>This is the first run for this app.</p>'}
     ${section('New', comparison.newFindings)}
     ${section('Fixed', comparison.fixedFindings)}
     ${section('Recurring', comparison.recurringFindings)}
     ${section('Regressed', comparison.regressedFindings)}`,
  );
}

function securityHtml(report: RunReport): string {
  const relevant = report.findings.filter((finding) => ['auth', 'session', 'api'].includes(finding.category));
  return layout(
    'Security posture',
    `<p>Passive checks only. This is not a penetration test. Nothing was exploited.</p>
     ${relevant.map((finding) => `<h2>${escapeHtml(finding.title)}</h2>
        <p>${escapeHtml(finding.plainEnglish)}</p>
        <p class="meta">${escapeHtml(finding.owasp.join(' · ') || 'No OWASP mapping')}</p>
        <p><strong>Fix checklist.</strong> ${escapeHtml(finding.suggestedFix)}</p>`).join('') || '<p>No security findings.</p>'}`,
  );
}

export function securityMarkdown(report: RunReport): string {
  const relevant = report.findings.filter((finding) => ['auth', 'session', 'api'].includes(finding.category));
  return `# Security posture

Passive checks only. This is not a penetration test.

${relevant.map((finding) => `## ${finding.title}

${finding.plainEnglish}

OWASP: ${finding.owasp.join(', ') || 'n/a'}

Fix: ${finding.suggestedFix}
`).join('\n')}
`;
}

function apiHtml(report: RunReport): string {
  const rows = report.endpoints.flatMap((endpoint) =>
    endpoint.scenarios.map((scenario) => [
      endpoint.method,
      endpoint.path,
      scenario.name,
      scenario.expected,
      String(scenario.received),
      scenario.ok ? 'yes' : 'no',
      String(scenario.durationMs),
      endpoint.schemaNote,
    ]),
  );
  return layout('API report', table(['Method', 'Path', 'Scenario', 'Expected', 'Received', 'OK', 'ms', 'Schema'], rows));
}

function perfA11yHtml(report: RunReport): string {
  return layout(
    'Performance and accessibility',
    `<h2>Page timings</h2>${table(['URL', 'Load ms', 'TTFB ms', 'FCP ms'], report.performance.pages.map((page) => [page.url, String(page.loadMs), String(page.ttfbMs), page.fcpMs === null ? '—' : String(Math.round(page.fcpMs))]))}
     <h2>Slow requests</h2>${table(['Method', 'URL', 'ms', 'Status'], report.performance.slowRequests.map((req) => [req.method, req.url, String(req.durationMs), String(req.status)]))}
     <p class="meta">Timings come from the browser navigation timeline in this run. They are not a Lighthouse lab report and not field Core Web Vitals.</p>
     <h2>Accessibility</h2>${table(['Rule', 'Impact', 'WCAG', 'Count', 'Pages'], report.accessibility.map((row) => [row.rule, row.impact, row.wcag, String(row.count), row.pages.join(' ')]))}`,
  );
}

function riskHtml(report: RunReport): string {
  return layout(
    'Risk register',
    table(
      ['ID', 'Title', 'Likelihood', 'Impact', 'Score', 'Owner', 'Mitigation'],
      report.risks.map((risk) => [risk.id, risk.title, String(risk.likelihood), String(risk.impact), String(risk.score), risk.owner, risk.mitigation]),
    ),
  );
}

function riskCsv(report: RunReport): string {
  return csv([
    ['id', 'title', 'likelihood', 'impact', 'score', 'owner', 'mitigation', 'finding'],
    ...report.risks.map((risk) => [risk.id, risk.title, String(risk.likelihood), String(risk.impact), String(risk.score), risk.owner, risk.mitigation, risk.findingId]),
  ]);
}

function readinessHtml(report: RunReport): string {
  return layout(
    'Release readiness',
    `<p>Gate: <strong>${report.gatePassed ? 'PASS' : 'FAIL'}</strong>. A failing gate is what the CLI uses as its exit code.</p>
     ${table(['Check', 'Status', 'Detail'], report.readiness.map((item) => [item.label, item.status, item.detail]))}`,
  );
}

function table(headers: string[], rows: string[][]): string {
  return `<table><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${
    rows.length
      ? rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${headers.length}">Nothing recorded.</td></tr>`
  }</tbody></table>`;
}

function specFor(testCase: TestCase, baseUrl: string): string {
  const url = testCase.requirement.startsWith('http') ? testCase.requirement : baseUrl;
  const name = `${testCase.id} ${testCase.title}`.replace(/'/g, "\\'");
  if (testCase.status === 'pass') {
    return `test('${name}', async ({ page }) => {
  const response = await page.goto('${url}');
  expect(response?.status() ?? 0).toBeLessThan(400);
});`;
  }
  return `test('${name}', async ({ page }) => {
  const response = await page.request.get('${url}');
  expect(response.status(), ${JSON.stringify(testCase.expected)}).toBeLessThan(400);
});`;
}

export function junitXml(report: RunReport): string {
  const cases = report.testCases
    .map((testCase) => {
      const name = escapeHtml(`${testCase.id} ${testCase.title}`);
      if (testCase.status === 'fail') {
        return `    <testcase name="${name}" classname="${escapeHtml(testCase.module)}"><failure message="${escapeHtml(testCase.actual)}">${escapeHtml(testCase.expected)}</failure></testcase>`;
      }
      if (testCase.status === 'blocked') {
        return `    <testcase name="${name}" classname="${escapeHtml(testCase.module)}"><skipped message="${escapeHtml(testCase.actual)}"/></testcase>`;
      }
      return `    <testcase name="${name}" classname="${escapeHtml(testCase.module)}"/>`;
    })
    .join('\n');
  const failures = report.testCases.filter((testCase) => testCase.status === 'fail').length;
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="AI App Tester" tests="${report.testCases.length}" failures="${failures}" timestamp="${escapeHtml(report.finishedAt)}">
${cases}
</testsuite>
`;
}

export function sarif(report: RunReport): Record<string, unknown> {
  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: 'AI App Tester', informationUri: 'https://example.invalid/ai-app-tester', rules: [] } },
        results: report.findings
          .filter((finding) => finding.type === 'bug')
          .map((finding) => ({
            ruleId: finding.fingerprint,
            level: finding.severity === 'critical' || finding.severity === 'high' ? 'error' : 'warning',
            message: { text: finding.title },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: finding.location },
                },
              },
            ],
          })),
      },
    ],
  };
}
