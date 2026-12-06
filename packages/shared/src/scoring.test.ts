import { describe, expect, it } from 'vitest';
import { redact } from './redact';
import { fingerprintOf, dedupeFindings } from './fingerprint';
import { healthScore, recommendationFor, readiness } from './scoring';
import { compareRuns } from './comparison';
import type { Finding } from './types';

function finding(partial: Partial<Finding> & Pick<Finding, 'title' | 'severity' | 'type'>): Finding {
  return {
    id: partial.id ?? 'F-000',
    fingerprint: partial.fingerprint ?? 'fp',
    category: partial.category ?? 'functional',
    confidence: 'high',
    status: partial.status ?? 'new',
    plainEnglish: partial.plainEnglish ?? partial.title,
    location: partial.location ?? 'http://app.test/x',
    stepsToReproduce: [],
    expected: 'ok',
    actual: 'not ok',
    evidence: {},
    suggestedFix: 'fix it',
    reproSnippet: '',
    owasp: [],
    verified: partial.verified ?? true,
    ...partial,
  };
}

describe('redaction', () => {
  it('hides bearer tokens, cookies, and JSON secrets', () => {
    const cleaned = redact(
      'Authorization: Bearer sk-live-abc Cookie: session=secret {"apiKey":"sk_live_demo_secret"}',
    );
    expect(cleaned).not.toContain('sk-live-abc');
    expect(cleaned).not.toContain('sk_live_demo_secret');
    expect(cleaned).toContain('[REDACTED]');
  });
});

describe('health score', () => {
  it('starts at 100 and applies the published weights', () => {
    const score = healthScore([
      finding({ title: 'a', type: 'bug', severity: 'critical' }),
      finding({ title: 'b', type: 'bug', severity: 'high' }),
      finding({ title: 'c', type: 'improvement', severity: 'low' }),
    ]);
    expect(score).toBe(100 - 25 - 12);
  });

  it('ignores dismissed and unreproduced findings', () => {
    const score = healthScore([
      finding({ title: 'gone', type: 'bug', severity: 'critical', status: 'dismissed' }),
      finding({ title: 'flake', type: 'bug', severity: 'critical', verified: false }),
    ]);
    expect(score).toBe(100);
  });

  it('blocks on a critical bug even when the arithmetic would still look fine', () => {
    const findings = [finding({ title: 'leak', type: 'bug', severity: 'critical' })];
    const score = healthScore(findings);
    expect(recommendationFor(findings, score).recommendation).toBe('block');
  });

  it('ships when nothing serious is open', () => {
    const findings = [finding({ title: 'copy', type: 'improvement', severity: 'low' })];
    expect(recommendationFor(findings, healthScore(findings)).recommendation).toBe('ship');
  });
});

describe('fingerprint and dedupe', () => {
  it('is stable for the same issue on a different query string', () => {
    const a = fingerprintOf({
      category: 'functional',
      location: 'http://app.test/help/docs?x=1',
      title: 'Broken link',
    });
    const b = fingerprintOf({
      category: 'functional',
      location: 'http://app.test/help/docs',
      title: 'Broken link',
    });
    expect(a).toBe(b);
  });

  it('keeps the higher severity copy', () => {
    const fp = 'abc';
    const kept = dedupeFindings([
      finding({ title: 'cookie', type: 'improvement', severity: 'low', fingerprint: fp }),
      finding({ title: 'cookie', type: 'bug', severity: 'high', fingerprint: fp }),
    ]);
    expect(kept).toHaveLength(1);
    expect(kept[0].severity).toBe('high');
  });
});

describe('readiness gate', () => {
  it('fails closed when a critical bug is open', () => {
    const gate = readiness({
      findings: [finding({ title: 'idor', type: 'bug', severity: 'critical', category: 'auth' })],
      apiErrorRate: 0,
      safeMode: true,
    });
    expect(gate.gatePassed).toBe(false);
  });

  it('does not fail the gate when no API traffic was seen', () => {
    const gate = readiness({ findings: [], apiErrorRate: null, safeMode: true });
    expect(gate.items.find((item) => item.id === 'api')?.status).toBe('na');
    expect(gate.gatePassed).toBe(true);
  });
});

describe('run comparison', () => {
  it('classifies new, fixed, recurring, and regressed findings', () => {
    const comparison = compareRuns(
      {
        id: 'run-3',
        findings: [
          { fingerprint: 'new', title: 'New', severity: 'low' },
          { fingerprint: 'back', title: 'Back', severity: 'high' },
          { fingerprint: 'still', title: 'Still', severity: 'medium' },
        ],
      },
      [
        {
          id: 'run-2',
          finishedAt: '2026-10-01T00:00:00.000Z',
          healthScore: 80,
          findings: [
            { fingerprint: 'still', title: 'Still', severity: 'medium' },
            { fingerprint: 'gone', title: 'Gone', severity: 'low' },
          ],
        },
        {
          id: 'run-1',
          finishedAt: '2026-09-01T00:00:00.000Z',
          healthScore: 70,
          findings: [{ fingerprint: 'back', title: 'Back', severity: 'high' }],
        },
      ],
    );
    expect(comparison.newFindings.map((f) => f.fingerprint)).toEqual(['new']);
    expect(comparison.fixedFindings.map((f) => f.fingerprint)).toEqual(['gone']);
    expect(comparison.recurringFindings.map((f) => f.fingerprint)).toEqual(['still']);
    expect(comparison.regressedFindings.map((f) => f.fingerprint)).toEqual(['back']);
  });
});
