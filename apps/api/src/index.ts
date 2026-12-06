import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import cors from '@fastify/cors';
import {
  confluenceAdapter,
  githubAdapter,
  jiraAdapter,
  markdownFallback,
} from '@ai-tester/integrations';
import { executiveMarkdown, renderReportFiles } from '@ai-tester/reporters';
import { confluenceRequestSchema, createRunSchema, findingStatusSchema, ticketRequestSchema } from '@ai-tester/shared';
import Fastify from 'fastify';
import JSZip from 'jszip';
import { config } from './config';
import { prisma } from './db';
import { replay, subscribe } from './events';
import { allowRun, readReport, readScreenshot, startRun, updateFindingStatus } from './runs';

const app = Fastify({
  logger: {
    redact: ['req.headers.authorization', 'req.headers.cookie', 'req.body.anthropicApiKey', 'req.body.password', 'req.body.apiAuth.value'],
  },
  bodyLimit: 2_000_000,
});

app.setErrorHandler((error, request, reply) => {
  request.log.error({ err: error }, 'request failed');
  const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
  reply.status(statusCode >= 400 ? statusCode : 500).send({ error: error.message });
});

async function main() {
  await mkdir(config.dataDir, { recursive: true });
  await app.register(cors, { origin: true });

  app.get('/health', async () => ({
    ok: true,
    aiConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    model: config.model,
  }));

  app.get('/api/runs', async () => {
    const runs = await prisma.run.findMany({ orderBy: { startedAt: 'desc' }, take: 20 });
    return runs.map((run) => ({
      id: run.id,
      targetUrl: run.targetUrl,
      status: run.status,
      mode: run.mode,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      healthScore: run.healthScore,
      recommendation: run.recommendation,
    }));
  });

  app.post('/api/runs', async (request, reply) => {
    const parsed = createRunSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Invalid request' });
    }
    const ip = request.ip || 'local';
    if (!allowRun(ip)) return reply.status(429).send({ error: 'Too many runs. Wait a minute and try again.' });

    let target: URL;
    try {
      target = new URL(parsed.data.baseUrl);
    } catch {
      return reply.status(400).send({ error: 'Base URL is not valid.' });
    }
    if (!['http:', 'https:'].includes(target.protocol)) {
      return reply.status(400).send({ error: 'Only http and https URLs can be tested.' });
    }

    const id = `run_${Date.now().toString(36)}`;
    await startRun({ id, ...parsed.data });
    return reply.status(202).send({ id });
  });

  app.get('/api/runs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const run = await prisma.run.findUnique({ where: { id } });
    if (!run) return reply.status(404).send({ error: 'Run not found' });
    return {
      id: run.id,
      targetUrl: run.targetUrl,
      status: run.status,
      error: run.error,
      report: run.reportJson ? JSON.parse(run.reportJson) : null,
    };
  });

  app.get('/api/runs/:id/events', async (request, reply) => {
    const { id } = request.params as { id: string };
    const run = await prisma.run.findUnique({ where: { id } });
    if (!run) return reply.status(404).send({ error: 'Run not found' });

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    const send = (event: unknown) => reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    for (const event of replay(id)) send(event);
    if (run.status !== 'running') {
      reply.raw.end();
      return;
    }
    const heartbeat = setInterval(() => reply.raw.write(': ping\n\n'), 15000);
    const unsubscribe = subscribe(id, (event) => {
      send(event);
      if (event.type === 'done' || event.type === 'error') {
        clearInterval(heartbeat);
        unsubscribe();
        reply.raw.end();
      }
    });
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.patch('/api/runs/:id/findings/:findingId', async (request, reply) => {
    const { id, findingId } = request.params as { id: string; findingId: string };
    const parsed = findingStatusSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Status is not valid.' });
    const report = await updateFindingStatus(id, findingId, parsed.data.status);
    if (!report) return reply.status(404).send({ error: 'Finding not found' });
    return report;
  });

  app.get('/api/runs/:id/screenshots/:name', async (request, reply) => {
    const { id, name } = request.params as { id: string; name: string };
    const file = await readScreenshot(id, name);
    if (!file) return reply.status(404).send({ error: 'Screenshot not found' });
    return reply.type('image/png').send(file);
  });

  app.get('/api/runs/:id/download', async (request, reply) => {
    const { id } = request.params as { id: string };
    const report = await readReport(id);
    if (!report) return reply.status(404).send({ error: 'Report is not ready' });
    const zip = new JSZip();
    for (const file of renderReportFiles(report)) zip.file(file.path, file.content);
    const folder = zip.folder('screenshots');
    for (const finding of report.findings) {
      if (!finding.evidence.screenshot || !folder) continue;
      const bytes = await readScreenshot(id, finding.evidence.screenshot);
      if (bytes) folder.file(finding.evidence.screenshot, bytes);
    }
    const buffer = await zip.generateAsync({ type: 'nodebuffer' });
    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${id}-reports.zip"`)
      .send(buffer);
  });

  app.post('/api/runs/:id/tickets', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = ticketRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Invalid request' });
    const report = await readReport(id);
    if (!report) return reply.status(404).send({ error: 'Report is not ready' });
    const selected = report.findings.filter((finding) => parsed.data.findingIds.includes(finding.id));
    if (selected.length === 0) return reply.status(400).send({ error: 'Select at least one finding.' });

    if (parsed.data.provider === 'markdown' || (!parsed.data.github && !parsed.data.jira)) {
      const markdown = markdownFallback(selected);
      const file = path.join(config.dataDir, 'reports', id, 'tickets.md');
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, markdown);
      return { results: [{ id: 'markdown', dryRun: true, detail: markdown }] };
    }

    const results = [];
    if (parsed.data.provider === 'github' && parsed.data.github) {
      try {
        const adapter = githubAdapter({ ...parsed.data.github, dryRun: parsed.data.dryRun, reportUrl: report.targetUrl });
        const check = await adapter.validate();
        if (!check.ok) return reply.status(400).send({ error: check.message });
        for (const finding of selected) results.push(await adapter.publishFinding(finding));
      } catch (error) {
        return reply.status(400).send({ error: error instanceof Error ? error.message : 'GitHub could not be reached.' });
      }
    }
    if (parsed.data.provider === 'jira' && parsed.data.jira) {
      const adapter = jiraAdapter({ ...parsed.data.jira, dryRun: parsed.data.dryRun });
      const check = await adapter.validate();
      if (!check.ok) return reply.status(400).send({ error: check.message });
      for (const finding of selected) results.push(await adapter.publishFinding(finding));
    }
    return { results };
  });

  app.post('/api/runs/:id/confluence', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = confluenceRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: 'Confluence details are not valid.' });
    const report = await readReport(id);
    if (!report) return reply.status(404).send({ error: 'Report is not ready' });
    const markdown = `${executiveMarkdown(report)}\n\nGate: ${report.gatePassed ? 'pass' : 'fail'}`;
    if (!parsed.data.token || !parsed.data.baseUrl || !parsed.data.email || !parsed.data.spaceKey || parsed.data.dryRun) {
      return { result: { id: 'markdown', dryRun: true, detail: markdown } };
    }
    const adapter = confluenceAdapter({
      baseUrl: parsed.data.baseUrl,
      email: parsed.data.email,
      token: parsed.data.token,
      spaceKey: parsed.data.spaceKey,
      dryRun: false,
    });
    const result = await adapter.publishReport({ title: `AI App Tester ${report.id}`, markdown });
    return { result };
  });

  app.get('/api/runs/:id/tickets.md', async (request, reply) => {
    const { id } = request.params as { id: string };
    const report = await readReport(id);
    if (!report) return reply.status(404).send({ error: 'Report is not ready' });
    const markdown = markdownFallback(report.findings.filter((finding) => finding.type === 'bug'));
    return reply.type('text/markdown').send(markdown);
  });

  await app.listen({ port: config.port, host: '0.0.0.0' });
}

main().catch((error) => {
  app.log.error(error);
  process.exit(1);
});
