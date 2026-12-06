import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../apps/demo-app/src/app';
import { scanApp } from '@ai-tester/agent';
import { executiveMarkdown } from '@ai-tester/reporters';

let server: Server;
let baseUrl = '';
let dir = '';

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'ai-tester-'));
  const app = createApp();
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await rm(dir, { recursive: true, force: true });
});

describe('demo app scan', () => {
  it('finds seeded bugs and writes a scored report', async () => {
    const report = await scanApp({
      runId: 'e2e',
      baseUrl,
      mode: 'safe',
      allowlist: [],
      accountA: { username: 'maya@vale.test', password: 'password123' },
      accountB: { username: 'leo@vale.test', password: 'password123' },
      model: 'claude-sonnet-4-5',
      maxSteps: 22,
      maxPages: 12,
      maxRunMs: 150000,
      screenshotDir: dir,
      dismissedFingerprints: [],
      previousRuns: [],
      onEvent: () => undefined,
    });

    const titles = report.findings.map((finding) => finding.title.toLowerCase()).join('\n');
    expect(report.findings.some((finding) => finding.type === 'bug')).toBe(true);
    expect(report.findings.some((finding) => finding.type === 'improvement')).toBe(true);
    expect(titles).toMatch(/protected page|admin/);
    expect(titles).toMatch(/cookie/);
    expect(titles).toMatch(/broken link/);
    expect(titles).toMatch(/uncaught|exception/);
    expect(report.findings.some((finding) => finding.category === 'accessibility')).toBe(true);
    expect(titles).toMatch(/label/);
    expect(titles).toMatch(/idor|another account/);
    expect(titles).toMatch(/invalid or expired token|without authentication/);
    expect(titles).toMatch(/slow api/);
    expect(titles).toMatch(/stack trace/);
    expect(titles).toMatch(/csrf/);
    expect(
      report.findings.some((finding) => /logged out/i.test(finding.title) && /\/orders\/\d+/.test(finding.location ?? '')),
    ).toBe(true);
    expect(report.healthScore).toBeLessThan(80);
    expect(report.recommendation === 'block' || report.recommendation === 'ship_with_caution').toBe(true);
    expect(executiveMarkdown(report)).toContain('Health score');
    expect(report.testCases.length).toBeGreaterThan(3);
    expect(report.gatePassed).toBe(false);
  }, 180000);
});
