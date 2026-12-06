import { describe, expect, it } from 'vitest';
import type { RunReport } from '@ai-tester/shared';
import { junitXml, executiveMarkdown, renderReportFiles } from './index';

const report = {
  id: 'run_test',
  targetUrl: 'http://app.test',
  targetHost: 'app.test',
  mode: 'safe',
  startedAt: '2026-10-01T00:00:00.000Z',
  finishedAt: '2026-10-01T00:01:00.000Z',
  durationMs: 60000,
  healthScore: 40,
  scoreFormula: 'Start at 100.',
  recommendation: 'block',
  recommendationReasons: ['A critical bug is open.'],
  counts: { bugs: 1, improvements: 0, bySeverity: { critical: 1, high: 0, medium: 0, low: 0 } },
  topRisks: ['Someone can read another user’s notes.'],
  findings: [
    {
      id: 'F-001',
      fingerprint: 'abc',
      type: 'bug',
      category: 'auth',
      severity: 'critical',
      confidence: 'high',
      status: 'new',
      title: 'IDOR',
      plainEnglish: 'Someone can read another user’s notes.',
      location: 'http://app.test/api/notes/1',
      stepsToReproduce: ['Sign in as the other user.'],
      expected: '403',
      actual: '200',
      evidence: {},
      suggestedFix: 'Check the owner.',
      reproSnippet: 'test',
      owasp: ['API1:2023 Broken Object Level Authorization'],
      verified: true,
    },
  ],
  testCases: [
    {
      id: 'TC-001',
      title: 'IDOR',
      module: 'api',
      type: 'security',
      priority: 'P1',
      preconditions: 'two accounts',
      testData: 'note 1',
      steps: ['Request the note.'],
      expected: '403',
      actual: '200',
      status: 'fail',
      findingIds: ['F-001'],
      requirement: 'http://app.test/api/notes/1',
    },
  ],
  coverage: { pages: [], flows: [], endpoints: [], forms: [], roles: [] },
  notTested: ['Payments'],
  endpoints: [],
  performance: { pages: [], slowRequests: [] },
  accessibility: [],
  comparison: {
    previousRunId: null,
    previousScore: null,
    scoreTrend: [],
    newFindings: [],
    fixedFindings: [],
    recurringFindings: [],
    regressedFindings: [],
  },
  readiness: [],
  gatePassed: false,
  risks: [],
  ai: { used: false, tokens: 0, calls: 0, note: 'no key', decisions: [] },
  environment: { browser: 'chromium', safeMode: true, accounts: [] },
} as RunReport;

describe('reporters', () => {
  it('writes JUnit with a failure', () => {
    const xml = junitXml(report);
    expect(xml).toContain('<failure');
    expect(xml).toContain('TC-001');
  });

  it('puts the score and the formula in the executive summary', () => {
    const markdown = executiveMarkdown(report);
    expect(markdown).toContain('40');
    expect(markdown).toContain('Start at 100.');
  });

  it('builds the download pack from the same run', () => {
    const files = renderReportFiles(report);
    const paths = files.map((file) => file.path);
    expect(paths).toContain('executive-summary.html');
    expect(paths).toContain('results.sarif');
    expect(paths).toContain('junit.xml');
    expect(paths).toContain('postman-collection.json');
  });
});
