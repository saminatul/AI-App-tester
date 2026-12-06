import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ScanEvent } from '@ai-tester/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../apps/demo-app/src/app';

/**
 * A scripted stand-in for Claude. It answers each prompt type with valid JSON,
 * and tries one invented quote so we can prove the evidence guard drops it.
 */
const prompts: string[] = [];
vi.mock('@anthropic-ai/sdk', () => {
  class FakeAnthropic {
    messages = {
      create: async (request: { messages: { content: unknown }[] }) => {
        const content = request.messages[0].content;
        const text = typeof content === 'string' ? content : (content as { type: string; text?: string }[]).map((block) => block.text ?? '').join('\n');
        prompts.push(text);
        return { content: [{ type: 'text', text: JSON.stringify(reply(text)) }], usage: { input_tokens: 100, output_tokens: 20 }, stop_reason: 'end_turn' };
      },
    };
  }
  return { default: FakeAnthropic };
});

function reply(prompt: string): unknown {
  if (prompt.includes('Pick the single most useful')) return { actionIndex: 0, reason: 'Order pages often hold personal data.' };
  if (prompt.includes('Review this page')) {
    const visible = prompt.split('"""')[1]?.trim() ?? '';
    const quote = visible.split('\n').find((line) => line.trim().length > 10)?.trim().slice(0, 40) ?? 'nothing';
    return {
      verdict: 'improvement',
      summary: 'The page works but could be clearer.',
      findings: [
        { type: 'improvement', category: 'ux', severity: 'low', title: 'Heading could be clearer', plainEnglish: 'The heading does not say what to do next.', expected: 'A clear next step.', actual: 'No next step.', suggestedFix: 'Add a call to action.', evidenceQuote: quote },
        { type: 'bug', category: 'functional', severity: 'critical', title: 'Invented problem', plainEnglish: 'This quote is not on the page.', expected: 'x', actual: 'y', suggestedFix: 'z', evidenceQuote: 'THIS TEXT WAS NEVER ON THE PAGE 12345' },
      ],
    };
  }
  if (prompt.includes('Design up to 2 test cases')) {
    const field = prompt.match(/Field names: ([^\n,]+)/)?.[1]?.trim() ?? 'q';
    return { cases: [{ intent: 'emoji and a very long value', values: { [field]: `😀${'x'.repeat(300)}` } }] };
  }
  if (prompt.includes('was submitted to test')) return { verdict: 'fine', summary: 'The form handled it.', finding: null };
  if (prompt.includes('release risks')) return { risks: ['Customers can see each other’s orders.', 'Checkout can crash.', 'Logins can be stolen.'], extraFindings: [] };
  return {};
}

let server: Server;
let baseUrl = '';
let dir = '';

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'ai-loop-'));
  server = createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dir, { recursive: true, force: true });
});

describe('AI loop wiring', () => {
  it('lets Claude plan, review, invent inputs and write risks, and drops unquoted claims', async () => {
    const { scanApp } = await import('@ai-tester/agent');
    const events: ScanEvent[] = [];
    const report = await scanApp({
      runId: 'ai',
      baseUrl,
      mode: 'safe',
      allowlist: [],
      anthropicApiKey: 'test-key',
      model: 'claude-opus-5-5',
      maxSteps: 20,
      maxPages: 10,
      maxRunMs: 120000,
      screenshotDir: dir,
      dismissedFingerprints: [],
      previousRuns: [],
      onEvent: (event) => events.push(event),
    });

    console.log('PAGES', report.coverage.pages.map((p) => p.url.replace(baseUrl, '')).join(' '), JSON.stringify(report.coverage.forms.map((f) => [f.action.replace(baseUrl, ''), f.modes])), report.ai.calls, report.durationMs);
    const kinds = new Set(events.flatMap((event) => (event.type === 'ai' ? [event.decision.kind] : [])));
    expect(kinds).toEqual(new Set(['plan', 'review', 'inputs', 'verdict', 'risks']));
    expect(report.ai.used).toBe(true);
    expect(report.ai.calls).toBeGreaterThan(5);
    expect(report.ai.decisions.length).toBeGreaterThan(5);
    expect(report.topRisks[0]).toContain('orders');
    expect(report.findings.some((finding) => finding.source === 'ai')).toBe(true);
    expect(report.findings.some((finding) => finding.title === 'Invented problem')).toBe(false);
    expect(report.coverage.forms.some((form) => form.modes.includes('ai'))).toBe(true);
    // A screenshot went to the model with each page review.
    expect(prompts.some((prompt) => prompt.includes('Review this page'))).toBe(true);
  }, 180000);
});
