import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { scanApp } from '@ai-tester/agent';
import { config } from './config';

/**
 * CI entry point. Exits 1 when the release gate fails.
 * Usage: pnpm --filter @ai-tester/api cli -- --url http://localhost:3001
 */
async function main() {
  const args = process.argv.slice(2);
  const urlFlag = args.indexOf('--url');
  const url = urlFlag >= 0 ? args[urlFlag + 1] : args[0];
  if (!url) {
    console.error('Pass --url https://the-app-under-test');
    process.exit(2);
  }
  const id = `cli_${Date.now().toString(36)}`;
  const dir = path.join(config.dataDir, 'reports', id);
  await mkdir(dir, { recursive: true });
  const report = await scanApp({
    runId: id,
    baseUrl: url,
    mode: 'safe',
    allowlist: [],
    model: config.model,
    maxAiCalls: config.maxAiCalls,
    maxAiTokens: config.maxAiTokens,
    maxSteps: config.maxSteps,
    maxPages: config.maxPages,
    maxRunMs: config.maxRunMs,
    screenshotDir: dir,
    dismissedFingerprints: [],
    previousRuns: [],
    onEvent: (event) => {
      if (event.type === 'log' || event.type === 'step') console.log(event.message);
      if (event.type === 'ai') console.log(`[AI ${event.decision.kind}${event.decision.verdict ? ` · ${event.decision.verdict}` : ''}] ${event.decision.message}`);
    },
  });
  console.log(`Score ${report.healthScore} · ${report.recommendation} · gate ${report.gatePassed ? 'pass' : 'fail'}`);
  process.exit(report.gatePassed ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
