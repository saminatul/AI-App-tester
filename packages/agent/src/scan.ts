import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import axe from 'axe-core';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { analyze, parseCookie } from '@ai-tester/analyzers';
import {
  assignFindingIds,
  compareRuns,
  countFindings,
  dedupeFindings,
  fingerprintOf,
  healthScore,
  readiness,
  recommendationFor,
  redact,
  riskRegister,
  SCORE_FORMULA,
  topRisks,
  type Account,
  type AiDecision,
  type ApiAuth,
  type ApiProbe,
  type EvidenceBundle,
  type Finding,
  type FormExperiment,
  type PageEvidence,
  type PreviousRunSnapshot,
  type RunReport,
  type ScanEvent,
} from '@ai-tester/shared';
import { generateTestCases, reproSnippet } from '@ai-tester/testgen';
import { acceptAiFinding, formFieldNames } from './guard';
import { createLlm, type Llm } from './llm';

// "drop" alone is not here: shops sell "drop earrings". Dropping data is covered by delete/destroy.
const DESTRUCTIVE = /\b(delete|remove|destroy|pay|purchase|checkout|transfer)\b/i;
const LOGOUT = /\b(log\s*out|sign\s*out)\b/i;
const LOGIN = /\b(log\s*in|sign\s*in)\b/i;
const FLOW = /(order|checkout|cart|bag|login|signin|register|signup|contact|book|apply|form)/i;
const PERSONAL_PATH = /\/(account|profile|orders?|invoices?|billing|settings)(\/|$)/i;

export interface ScanOptions {
  runId: string;
  baseUrl: string;
  mode: 'safe' | 'standard';
  allowlist: string[];
  accountA?: Account;
  accountB?: Account;
  openApiUrl?: string;
  openApiDocument?: string;
  apiAuth?: ApiAuth;
  anthropicApiKey?: string;
  model: string;
  maxAiCalls?: number;
  maxAiTokens?: number;
  maxSteps: number;
  maxPages: number;
  maxRunMs: number;
  screenshotDir: string;
  dismissedFingerprints: string[];
  previousRuns: PreviousRunSnapshot[];
  onEvent: (event: ScanEvent) => void;
}

interface NetRecord {
  url: string;
  method: string;
  status: number;
  durationMs: number;
  body: string;
  headers: Record<string, string>;
  setCookies: string[];
  resourceType: string;
}

interface SpecOp {
  method: string;
  path: string;
  url: string;
  sensitive: boolean;
}

interface AiRun {
  llm: Llm;
  think: (decision: AiDecision) => void;
  findings: Finding[];
  formsPlanned: number;
  /** method + action of every form already exercised, so six identical "Add to bag" forms cost one test. */
  testedForms: Set<string>;
}

/**
 * Observe → decide → act → judge.
 * The browser collects evidence. Analyzers turn evidence into findings.
 * Claude may choose the next safe action and phrase the risks. It cannot
 * create a finding unless it quotes evidence we already captured.
 */
export async function scanApp(opts: ScanOptions): Promise<RunReport> {
  const started = Date.now();
  const llm = createLlm(opts.anthropicApiKey || process.env.ANTHROPIC_API_KEY, opts.model, {
    maxCalls: opts.maxAiCalls ?? 40,
    maxTokens: opts.maxAiTokens ?? 250_000,
  });
  /** Every model decision is streamed live and kept for the report. */
  const think = (decision: AiDecision) => {
    llm.record(decision);
    opts.onEvent({ type: 'ai', decision });
  };
  const aiFindings: Finding[] = [];
  const reviews: Promise<void>[] = [];
  const ai: AiRun = { llm, think, findings: aiFindings, formsPlanned: 0, testedForms: new Set<string>() };
  await mkdir(opts.screenshotDir, { recursive: true });
  const bundle: EvidenceBundle = {
    baseUrl: opts.baseUrl,
    pages: [],
    forms: [],
    apiProbes: [],
    idor: [],
    flows: [],
    skipped: [],
    roles: ['anonymous'],
    refreshBack: [],
    rateLimit: null,
  };
  const network: NetRecord[] = [];
  const allowed = new Set([new URL(opts.baseUrl).host, ...opts.allowlist.map((host) => host.toLowerCase())]);

  const browser = await chromium.launch({ headless: true });
  let steps = 0;
  const timedOut = () => Date.now() - started > opts.maxRunMs || steps >= opts.maxSteps;

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      bypassCSP: true,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    const drainNetwork = attachNetwork(page, network);

    opts.onEvent({ type: 'log', message: 'Opening the app and looking for pages, forms, and API calls.' });
    const spec = await loadSpec(context, opts.baseUrl, opts.openApiUrl, opts.openApiDocument, (message) => opts.onEvent({ type: 'log', message }));
    if (llm.enabled()) {
      think({
        kind: 'plan',
        message: `Claude is driving this run: it will look at each page, pick what to test next, invent tricky form inputs and judge every result. Budget: ${opts.maxAiCalls ?? 40} AI calls.`,
      });
    }

    const queue = [opts.baseUrl];
    const seen = new Set<string>();
    const sectionVisits = new Map<string, number>();
    const deferred: string[] = [];
    let loggedInAs: string | undefined;
    let aiChoices = 0;

    while ((queue.length > 0 || deferred.length > 0) && bundle.pages.length < opts.maxPages && !timedOut()) {
      const protectedLeft = queue.some((url) => /\/(admin|account|settings|billing|users)(\/|$)/i.test(url));
      if (opts.accountA && !loggedInAs && !protectedLeft && bundle.pages.length > 0) {
        loggedInAs = await signIn(page, opts.baseUrl, opts.accountA, opts, () => {
          steps += 1;
        });
        if (loggedInAs) {
          bundle.roles.push(loggedInAs);
          const landed = canonical(page.url());
          seen.delete(landed);
          queue.unshift(page.url());
        }
      }

      const fresh = queue.filter((url) => !seen.has(canonical(url)) && hostAllowed(url, allowed));
      let aiPicked = false;
      if (aiChoices < 4 && fresh.length > 1 && llm.enabled()) {
        const options = [...new Set(fresh)].slice(0, 8);
        const seenSoFar = bundle.pages
          .map((item) => `${pathOf(item.url)} (${item.status}${item.loggedInAs ? `, signed in` : ''}): ${item.title}`)
          .join('\n');
        const choice = await llm.choose(
          options.map((url) => `Open ${pathOf(url)}${loggedInAs ? ` as ${loggedInAs}` : ' while logged out'}`),
          seenSoFar,
        );
        if (choice) {
          aiChoices += 1;
          aiPicked = true;
          const picked = options[choice.index];
          const at = queue.indexOf(picked);
          if (at >= 0) queue.splice(at, 1);
          queue.unshift(picked);
          think({ kind: 'plan', message: `Next: ${pathOf(picked)}. ${choice.reason}`, url: picked });
        }
      }

      // Breadth first: at most two pages per top-level section while other sections are waiting.
      const crowded = (url: string) => (sectionVisits.get(sectionOf(url)) ?? 0) >= 2;
      if (queue.length > 1 && crowded(queue[0])) {
        const roomy = queue.findIndex((url) => !crowded(url) && !seen.has(canonical(url)));
        if (roomy > 0) {
          const [item] = queue.splice(roomy, 1);
          if (item) queue.unshift(item);
        }
      }

      // Unless Claude just chose, pages that look like a customer flow (orders, checkout steps, login, booking) go next.
      if (!aiPicked) {
        const flowIndex = queue.findIndex(
          (url) => FLOW.test(pathOf(url)) && !crowded(url) && !seen.has(canonical(url)),
        );
        if (flowIndex > 0) {
          const [item] = queue.splice(flowIndex, 1);
          if (item) queue.unshift(item);
        }
      }

      if (!loggedInAs) {
        const protectedIndex = queue.findIndex(
          (url) => /\/(admin|account|settings|billing|users)(\/|$)/i.test(pathOf(url)) && !crowded(url) && !seen.has(canonical(url)),
        );
        if (protectedIndex > 0) {
          const [item] = queue.splice(protectedIndex, 1);
          if (item) queue.unshift(item);
        }
      }

      if (queue.length === 0 && deferred.length > 0) queue.push(...deferred.splice(0));
      const next = queue.shift();
      if (!next) break;
      const key = canonical(next);
      if (seen.has(key) || !hostAllowed(next, allowed)) continue;
      seen.add(key);
      sectionVisits.set(sectionOf(next), (sectionVisits.get(sectionOf(next)) ?? 0) + 1);
      steps += 1;
      opts.onEvent({ type: 'step', step: steps, message: `Opened ${pathOf(next)}`, url: next });
      const evidence = await visitPage(page, next, steps, opts.screenshotDir, loggedInAs);
      if (!evidence) {
        opts.onEvent({ type: 'log', message: `Could not open ${next}.` });
        continue;
      }
      bundle.pages.push(evidence);
      bundle.flows.push(`Opened ${pathOf(evidence.url)} (${evidence.status})`);
      // Claude reviews the page in the background while the browser moves on.
      if (llm.enabled()) reviews.push(reviewPage(ai, page, evidence));
      if (evidence.screenshot) {
        opts.onEvent({
          type: 'step',
          step: steps,
          message: `Captured ${evidence.title || pathOf(evidence.url)}`,
          url: evidence.url,
          screenshot: evidence.screenshot,
        });
      }
      for (const error of evidence.pageErrors) {
        opts.onEvent({ type: 'log', message: `Noticed an uncaught error on ${pathOf(evidence.url)}: ${error.slice(0, 140)}` });
      }

      for (const link of evidence.links) {
        if (!hostAllowed(link.href, allowed)) {
          bundle.skipped.push(`Left ${link.href} untested because it is outside the domain allowlist.`);
          continue;
        }
        if (LOGOUT.test(link.text)) {
          bundle.skipped.push(`Did not click “${link.text}” so the signed-in session stayed available.`);
          continue;
        }
        if (DESTRUCTIVE.test(link.text) || DESTRUCTIVE.test(link.href)) {
          bundle.skipped.push(`Safe mode skipped “${link.text || link.href}”.`);
          continue;
        }
        if ((link.status === undefined || link.status < 400) && !seen.has(canonical(link.href))) {
          // Filter and sort variants (?category=…) of a page go last; new pages come first.
          const variant = new URL(link.href).search.length > 1;
          if (variant) deferred.push(link.href);
          else queue.push(link.href);
        }
      }

      for (const label of evidence.buttons) {
        if (DESTRUCTIVE.test(label)) bundle.skipped.push(`Safe mode skipped the “${label}” control on ${pathOf(evidence.url)}.`);
      }

      const formResult = await exerciseForms(page, evidence, opts, () => {
        steps += 1;
        return steps;
      }, timedOut, ai);
      bundle.forms.push(...formResult);
    }

    if (opts.accountA && !loggedInAs && !timedOut()) {
      loggedInAs = await signIn(page, opts.baseUrl, opts.accountA, opts, () => {
        steps += 1;
      });
      if (loggedInAs) bundle.roles.push(loggedInAs);
    }

    // Pages that were only seen signed in get one more look with no session: a pasted link should not open them.
    if (loggedInAs && !timedOut()) {
      const anonymousCopies = new Set(bundle.pages.filter((item) => !item.loggedInAs).map((item) => canonical(item.url)));
      const personal = bundle.pages
        .filter((item) => item.loggedInAs && PERSONAL_PATH.test(pathOf(item.url)) && !anonymousCopies.has(canonical(item.url)))
        .slice(0, 4);
      if (personal.length > 0) {
        opts.onEvent({ type: 'log', message: 'Re-opening signed-in pages with no session to see if they are public.' });
        const anon = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
        const anonPage = await anon.newPage();
        for (const item of personal) {
          if (timedOut()) break;
          steps += 1;
          const evidence = await visitPage(anonPage, item.url, steps, opts.screenshotDir);
          if (evidence) {
            bundle.pages.push(evidence);
            bundle.flows.push(`Re-opened ${pathOf(evidence.url)} with no session (${evidence.status})`);
          }
        }
        await anon.close();
      }
    }

    if (queue.length + deferred.length > 0) bundle.skipped.push('The step or page cap was reached before every discovered link was opened.');

    opts.onEvent({ type: 'log', message: 'Checking APIs for auth, errors, and slow calls.' });
    bundle.apiProbes.push(...(await probeApis(browser, context, spec, network, timedOut, opts.apiAuth)));
    bundle.rateLimit = await probeRateLimit(context, spec);

    if (opts.accountA && opts.accountB && loggedInAs && !timedOut()) {
      opts.onEvent({ type: 'log', message: `Checking whether ${opts.accountB.username} can read ${opts.accountA.username}'s records.` });
      bundle.idor.push(...(await probeIdor(browser, opts.baseUrl, opts.accountA, opts.accountB, network, bundle.apiProbes)));
      bundle.flows.push('Cross-account data check');
      if (!bundle.roles.includes(opts.accountB.username)) bundle.roles.push(opts.accountB.username);
    } else if (!opts.accountB) {
      bundle.skipped.push('IDOR checks were not run because a second account was not provided.');
    }

    if (bundle.pages.length > 1 && !timedOut()) {
      const target = bundle.pages[1].url;
      bundle.refreshBack.push(await refreshAndBack(page, target));
      bundle.flows.push('Refresh and back-button check');
    }

    bundle.flows.push('Accessibility check with axe-core on each opened page');
    bundle.skipped.push('Lighthouse was not run. Page timings come from the browser navigation timeline.');
    bundle.skipped.push('Payment and delete actions are out of scope in both modes.');

    await drainNetwork();
    for (const record of network) {
      if (record.setCookies.length === 0) continue;
      const host = bundle.pages.find((item) => item.url === record.url) ?? bundle.pages[0];
      if (host) host.setCookies.push(...record.setCookies);
    }

    if (reviews.length > 0) {
      opts.onEvent({ type: 'log', message: 'Waiting for Claude to finish reviewing the pages.' });
      await Promise.race([Promise.allSettled(reviews), new Promise((resolve) => setTimeout(resolve, 45_000))]);
    }

    const analysis = analyze(bundle);
    let findings = [...analysis.findings, ...aiFindings];
    await reverify(browser, findings, (message) => opts.onEvent({ type: 'log', message }));
    findings = findings.map((finding) => ({
      ...finding,
      verified: finding.check ? finding.verified : true,
      fingerprint: fingerprintOf(finding),
    }));
    findings = dedupeFindings(findings);
    findings = assignFindingIds(findings).map((finding) => ({
      ...finding,
      reproSnippet: reproSnippet(finding, opts.baseUrl),
      status: opts.dismissedFingerprints.includes(finding.fingerprint) ? 'dismissed' : finding.status,
    }));

    let modelRisks: string[] | undefined;
    if (llm.enabled()) {
      const open = findings.filter((finding) => finding.verified && finding.status === 'new');
      modelRisks = (await llm.risks(open.map((finding) => `${finding.severity} ${finding.type}: ${finding.title} — ${finding.plainEnglish}`))) ?? undefined;
      if (modelRisks) think({ kind: 'risks', message: `Wrote the top risks for a non-technical reader: ${modelRisks[0]}` });
    }

    const finished = Date.now();
    const report = assemble({
      opts,
      bundle,
      findings,
      endpoints: analysis.endpoints,
      started,
      finished,
      ai: llm.summary,
      modelRisks,
    });

    for (const finding of report.findings.slice(0, 12)) {
      opts.onEvent({
        type: 'finding',
        finding: {
          id: finding.id,
          title: finding.title,
          severity: finding.severity,
          type: finding.type,
          category: finding.category,
        },
      });
    }
    opts.onEvent({ type: 'done', healthScore: report.healthScore, recommendation: report.recommendation });
    await context.close();
    return report;
  } finally {
    await browser.close();
  }
}

function assemble(input: {
  opts: ScanOptions;
  bundle: EvidenceBundle;
  findings: Finding[];
  endpoints: RunReport['endpoints'];
  started: number;
  finished: number;
  ai: RunReport['ai'];
  modelRisks?: string[];
}): RunReport {
  const { opts, bundle, findings } = input;
  const score = healthScore(findings);
  const decision = recommendationFor(findings, score);
  const apiStatuses = input.endpoints.flatMap((endpoint) => endpoint.scenarios.map((scenario) => scenario.received));
  const apiErrorRate = apiStatuses.length === 0 ? null : apiStatuses.filter((status) => status >= 500).length / apiStatuses.length;
  const gate = readiness({ findings, apiErrorRate, safeMode: opts.mode === 'safe' });
  const coverage = {
    pages: bundle.pages.map((page) => ({ url: page.url, title: page.title, status: page.status, loadMs: page.loadMs })),
    flows: bundle.flows,
    endpoints: groupEndpoints(bundle.apiProbes),
    forms: groupForms(bundle.forms),
    roles: bundle.roles,
  };
  const testCases = generateTestCases(findings, coverage);
  const comparison = compareRuns(
    { id: opts.runId, findings: findings.map((f) => ({ fingerprint: f.fingerprint, title: f.title, severity: f.severity })) },
    opts.previousRuns,
  );
  comparison.scoreTrend.push({ runId: opts.runId, finishedAt: new Date(input.finished).toISOString(), healthScore: score });

  const risks = input.modelRisks && input.modelRisks.length > 0 ? input.modelRisks : topRisks(findings);
  return {
    id: opts.runId,
    targetUrl: opts.baseUrl,
    targetHost: new URL(opts.baseUrl).host,
    mode: opts.mode,
    startedAt: new Date(input.started).toISOString(),
    finishedAt: new Date(input.finished).toISOString(),
    durationMs: input.finished - input.started,
    healthScore: score,
    scoreFormula: SCORE_FORMULA,
    recommendation: decision.recommendation,
    recommendationReasons: decision.reasons,
    counts: countFindings(findings),
    topRisks: risks,
    findings,
    testCases,
    coverage,
    notTested: [...new Set(bundle.skipped)],
    endpoints: input.endpoints,
    performance: {
      pages: bundle.pages.map((page) => ({ url: page.url, loadMs: page.loadMs, ttfbMs: page.ttfbMs, fcpMs: page.fcpMs })),
      slowRequests: bundle.apiProbes
        .filter((probe) => probe.durationMs >= 2000)
        .map((probe) => ({ url: probe.url, method: probe.method, durationMs: probe.durationMs, status: probe.status })),
    },
    accessibility: accessibilitySummary(bundle),
    comparison,
    readiness: gate.items,
    gatePassed: gate.gatePassed,
    risks: riskRegister(findings),
    ai: input.ai,
    environment: {
      browser: 'Chromium (Playwright)',
      safeMode: opts.mode === 'safe',
      accounts: [opts.accountA?.username, opts.accountB?.username].filter((value): value is string => Boolean(value)),
    },
  };
}

function attachNetwork(page: Page, network: NetRecord[]) {
  const starts = new Map<string, number>();
  let inflight = 0;
  page.on('request', (request) => {
    starts.set(`${request.method()} ${request.url()}`, Date.now());
  });
  page.on('response', (response) => {
    const request = response.request();
    const type = request.resourceType();
    if (type !== 'document' && type !== 'fetch' && type !== 'xhr') return;
    const startedAt = starts.get(`${request.method()} ${response.url()}`) ?? Date.now();
    inflight += 1;
    void (async () => {
      const setCookies = await headerList(response, 'set-cookie');
      let body = '';
      try {
        const text = await Promise.race([
          response.text(),
          new Promise<string>((resolve) => setTimeout(() => resolve(''), 800)),
        ]);
        body = redact(text).slice(0, 1500);
      } catch {
        body = '';
      }
      network.push({
        url: response.url(),
        method: request.method(),
        status: response.status(),
        durationMs: Date.now() - startedAt,
        body,
        headers: response.headers(),
        setCookies,
        resourceType: type,
      });
    })().finally(() => {
      inflight -= 1;
    });
  });
  return async function drainNetwork() {
    const deadline = Date.now() + 2000;
    while (inflight > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };
}

async function visitPage(page: Page, url: string, step: number, dir: string, loggedInAs?: string): Promise<PageEvidence | null> {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const onPageError = (error: Error) => pageErrors.push(error.message);
  const onConsole = (message: { type(): string; text(): string }) => {
    if (message.type() === 'error' && !/Failed to load resource/i.test(message.text())) consoleErrors.push(message.text());
  };
  page.on('pageerror', onPageError);
  page.on('console', onConsole);
  try {
    const startedAt = Date.now();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    const loadMs = Date.now() - startedAt;
    const screenshot = `${String(step).padStart(2, '0')}.png`;
    await page.screenshot({ path: path.join(dir, screenshot) }).catch(() => undefined);
    const collected = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const paint = performance.getEntriesByType('paint').find((entry) => entry.name === 'first-contentful-paint');
      return {
        title: document.title,
        text: (document.body?.innerText || '').slice(0, 2000),
        links: [...document.querySelectorAll('a[href]')].slice(0, 40).map((anchor) => ({
          href: (anchor as HTMLAnchorElement).href,
          text: (anchor.textContent || '').trim().slice(0, 80),
        })),
        forms: [...document.querySelectorAll('form')].slice(0, 6).map((form) => ({
          action: (form as HTMLFormElement).action,
          method: ((form as HTMLFormElement).method || 'get').toUpperCase(),
          html: form.outerHTML.slice(0, 4000),
          hasPassword: Boolean(form.querySelector('input[type="password"]')),
        })),
        buttons: [...document.querySelectorAll('button, input[type="submit"]')]
          .map((node) => (node.textContent || (node as HTMLInputElement).value || '').trim())
          .filter(Boolean)
          .slice(0, 20),
        brokenImages: [...document.images]
          .filter((image) => image.complete && image.naturalWidth === 0 && Boolean(image.currentSrc || image.src))
          .map((image) => image.currentSrc || image.src)
          .slice(0, 10),
        ttfbMs: nav ? Math.max(0, Math.round(nav.responseStart - nav.requestStart)) : 0,
        fcpMs: paint ? Math.round(paint.startTime) : null,
      };
    });
    const axeHits = await runAxe(page);
    const linkChecks = await checkLinks(page, collected.links);
    return {
      url: page.url(),
      title: collected.title,
      status: response?.status() ?? 0,
      loadMs,
      ttfbMs: collected.ttfbMs,
      fcpMs: collected.fcpMs,
      text: collected.text,
      links: linkChecks,
      headers: response ? response.headers() : {},
      setCookies: response ? await headerList(response, 'set-cookie') : [],
      consoleErrors,
      pageErrors,
      forms: collected.forms,
      buttons: collected.buttons,
      axe: axeHits,
      brokenImages: collected.brokenImages,
      screenshot,
      loggedInAs,
    };
  } catch {
    return null;
  } finally {
    page.off('pageerror', onPageError);
    page.off('console', onConsole);
  }
}

async function checkLinks(page: Page, links: { href: string; text: string }[]) {
  const checked = [];
  for (const link of links) {
    if (!/^https?:/i.test(link.href) || /\.(png|jpg|css|js|svg|ico)(\?|$)/i.test(link.href)) {
      checked.push(link);
      continue;
    }
    try {
      const response = await page.request.get(link.href, { timeout: 8000, failOnStatusCode: false });
      checked.push({ ...link, status: response.status() });
    } catch {
      checked.push(link);
    }
  }
  return checked;
}

async function runAxe(page: Page): Promise<PageEvidence['axe']> {
  try {
    await page.addScriptTag({ content: axe.source });
    return await page.evaluate(async () => {
      const runtime = (window as unknown as { axe: { run: (node: Document) => Promise<{ violations: { id: string; impact: string | null; description: string; help: string; helpUrl: string; tags: string[]; nodes: { target: string[]; html: string }[] }[] }> } }).axe;
      const results = await runtime.run(document);
      return results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact || 'moderate',
        description: violation.description,
        help: violation.help,
        helpUrl: violation.helpUrl,
        wcag: violation.tags.find((tag) => tag.startsWith('wcag') && tag !== 'wcag2a' && tag !== 'wcag2aa' && tag !== 'wcag21a' && tag !== 'wcag21aa') || violation.tags.find((tag) => tag.startsWith('wcag')) || '',
        selector: violation.nodes[0]?.target?.join(' ') || '',
        html: (violation.nodes[0]?.html || '').slice(0, 240),
        nodeCount: violation.nodes.length,
      }));
    });
  } catch {
    return [];
  }
}

async function exerciseForms(
  page: Page,
  evidence: PageEvidence,
  opts: ScanOptions,
  nextStep: () => number,
  timedOut: () => boolean,
  ai: AiRun,
): Promise<FormExperiment[]> {
  const experiments: FormExperiment[] = [];
  for (let index = 0; index < evidence.forms.length; index += 1) {
    const form = evidence.forms[index];
    if (form.hasPassword || form.method === 'GET') continue;
    const formKey = `${form.method} ${pathOf(form.action)}`;
    if (ai.testedForms.has(formKey)) continue;
    ai.testedForms.add(formKey);
    if (DESTRUCTIVE.test(form.action) || DESTRUCTIVE.test(form.html)) {
      opts.onEvent({ type: 'log', message: `Skipped a form on ${pathOf(evidence.url)} because it looks destructive.` });
      continue;
    }
    const modes: Array<'special' | 'empty'> = ['special', 'empty'];
    let specialStatus = 0;
    for (const mode of modes) {
      if (timedOut()) break;
      const step = nextStep();
      opts.onEvent({
        type: 'step',
        step,
        message: mode === 'special' ? `Tried unusual input in a form on ${pathOf(evidence.url)}` : `Submitted the form empty on ${pathOf(evidence.url)}`,
        url: evidence.url,
      });
      const first = await submitForm(page, evidence.url, index, mode);
      let reproduced = false;
      if (first && first.httpStatus >= 500) {
        const second = await submitForm(page, evidence.url, index, mode);
        reproduced = Boolean(second && second.httpStatus >= 500);
      }
      if (first) {
        experiments.push({ ...first, hasCsrfField: csrfIn(form.html), reproduced });
        if (mode === 'special') specialStatus = first.httpStatus;
      }
    }
    if (specialStatus >= 500) {
      opts.onEvent({ type: 'log', message: `The form on ${pathOf(evidence.url)} returned an error for unusual input. Repeated it to confirm.` });
    }
    // Only forms with fields to type into are worth an AI plan (an "Add to bag" button is not).
    if (ai.formsPlanned < 3 && ai.llm.enabled() && !timedOut() && formFieldNames(form.html).length > 0) {
      ai.formsPlanned += 1;
      experiments.push(...(await aiFormCases(page, evidence, index, form, opts, nextStep, timedOut, ai)));
    }
  }
  return experiments;
}

/** Claude invents inputs for one form, Playwright types them in, Claude judges the result. */
async function aiFormCases(
  page: Page,
  evidence: PageEvidence,
  index: number,
  form: PageEvidence['forms'][number],
  opts: ScanOptions,
  nextStep: () => number,
  timedOut: () => boolean,
  ai: AiRun,
): Promise<FormExperiment[]> {
  const fieldNames = formFieldNames(form.html);
  const plan = await ai.llm.planForm({ url: evidence.url, formHtml: form.html, fieldNames });
  if (!plan) return [];
  const results: FormExperiment[] = [];
  for (const testCase of plan.cases) {
    if (timedOut()) break;
    const values = Object.fromEntries(Object.entries(testCase.values).filter(([name]) => fieldNames.includes(name)));
    ai.think({ kind: 'inputs', message: `Trying the form on ${pathOf(evidence.url)}: ${testCase.intent}`, url: evidence.url });
    const step = nextStep();
    opts.onEvent({ type: 'step', step, message: `AI test: ${testCase.intent}`, url: evidence.url });
    const result = await submitForm(page, evidence.url, index, 'ai', values);
    if (!result) continue;
    let reproduced = false;
    if (result.httpStatus >= 500) {
      const again = await submitForm(page, evidence.url, index, 'ai', values);
      reproduced = Boolean(again && again.httpStatus >= 500);
    }
    results.push({ ...result, intent: testCase.intent, hasCsrfField: csrfIn(form.html), reproduced });

    const verdict = await ai.llm.judgeForm({
      url: evidence.url,
      intent: testCase.intent,
      values,
      status: result.httpStatus,
      bodyText: result.bodyText,
      validationShown: result.invalidFieldCount > 0 || result.alertCount > 0,
    });
    if (!verdict) continue;
    ai.think({ kind: 'verdict', verdict: verdict.verdict, message: `${pathOf(evidence.url)} form: ${verdict.summary}`, url: evidence.url });
    // A 5xx is already reported by the analyzer; Claude adds what rules cannot see.
    if (verdict.finding && result.httpStatus < 500) {
      const accepted = acceptAiFinding(verdict.finding, result.bodyText, result.action || evidence.url, [
        `Open ${evidence.url}.`,
        `Fill the form with: ${JSON.stringify(values).slice(0, 300)}`,
        'Submit the form.',
      ]);
      if (accepted) ai.findings.push(accepted);
    }
  }
  return results;
}

/** Claude looks at the screenshot and text of one page. Runs in the background. */
async function reviewPage(ai: AiRun, page: Page, evidence: PageEvidence): Promise<void> {
  const screenshot = await page.screenshot({ type: 'jpeg', quality: 55 }).catch(() => undefined);
  const review = await ai.llm.reviewPage({
    url: evidence.url,
    title: evidence.title,
    status: evidence.status,
    text: evidence.text,
    screenshot,
    signedInAs: evidence.loggedInAs,
  });
  if (!review) return;
  ai.think({ kind: 'review', verdict: review.verdict, message: `${pathOf(evidence.url)}: ${review.summary}`, url: evidence.url });
  for (const item of review.findings) {
    const accepted = acceptAiFinding(item, evidence.text, evidence.url, [
      `Open ${evidence.url}${evidence.loggedInAs ? ` signed in as ${evidence.loggedInAs}` : ' while logged out'}.`,
      `Look for: “${item.evidenceQuote.slice(0, 120)}”.`,
    ], evidence.screenshot);
    if (accepted) ai.findings.push(accepted);
  }
}


async function submitForm(
  page: Page,
  pageUrl: string,
  index: number,
  mode: 'special' | 'empty' | 'ai',
  values: Record<string, string> = {},
): Promise<Omit<FormExperiment, 'hasCsrfField' | 'reproduced'> | null> {
  try {
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    const form = page.locator('form').nth(index);
    if ((await form.count()) === 0) return null;
    const value = mode === 'empty' ? '' : `<script>alert(1)</script>${'A'.repeat(2100)}`;
    const fields = form.locator('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="password"]), textarea');
    const count = await fields.count();
    for (let i = 0; i < count; i += 1) {
      const field = fields.nth(i);
      const type = (await field.getAttribute('type')) || '';
      if (type === 'checkbox' || type === 'radio' || type === 'file') continue;
      const name = (await field.getAttribute('name')) || '';
      // AI cases fill the fields Claude chose and give the rest a plain valid-looking value.
      const next = mode === 'ai' ? (values[name] ?? (type === 'email' ? 'qa@example.test' : type === 'number' ? '1' : 'Test')) : value;
      await field.fill(next).catch(() => undefined);
    }
    const responsePromise = page.waitForResponse((response) => response.request().method() === 'POST', { timeout: 8000 }).catch(() => null);
    await form.locator('button[type="submit"], input[type="submit"]').first().click({ timeout: 5000 });
    const response = await responsePromise;
    await page.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => undefined);
    const bodyText = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
    const invalidFieldCount = await page.locator(':invalid').count().catch(() => 0);
    const alertCount = await page.locator('[role="alert"], .error, .invalid, [aria-invalid="true"]').count().catch(() => 0);
    return {
      pageUrl,
      action: response?.url() || pageUrl,
      mode,
      httpStatus: response?.status() ?? 0,
      bodyText: bodyText.slice(0, 1500),
      invalidFieldCount,
      alertCount,
    };
  } catch {
    return null;
  }
}

async function signIn(page: Page, baseUrl: string, account: Account, opts: ScanOptions, bump: () => void): Promise<string | undefined> {
  bump();
  opts.onEvent({ type: 'step', step: 0, message: `Signing in as ${account.username}`, url: page.url() });
  try {
    if ((await page.locator('input[type="password"]').count()) === 0) {
      // Follow the login link's address instead of clicking it: menus often hide one copy of the link.
      const href = await page
        .locator('a', { hasText: LOGIN })
        .first()
        .getAttribute('href', { timeout: 2000 })
        .catch(() => null);
      const target = href ? new URL(href, page.url() || baseUrl).toString() : new URL('/login', baseUrl).toString();
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 10000 });
    }
    const password = page.locator('input[type="password"]').first();
    if ((await password.count()) === 0) {
      opts.onEvent({ type: 'log', message: 'No login form was found.' });
      return undefined;
    }
    // Work inside the form that holds the password, not the header search box.
    const form = page.locator('form', { has: password }).first();
    const user = form.locator('input[type="email"], input[name*="user" i], input[name*="email" i], input[type="text"]').first();
    await user.fill(account.username, { timeout: 5000 });
    await password.fill(account.password, { timeout: 5000 });
    await Promise.all([
      page.waitForLoadState('domcontentloaded').catch(() => undefined),
      form.locator('button[type="submit"], input[type="submit"], button:not([type])').first().click({ timeout: 5000 }),
    ]);
    await page.waitForTimeout(300);
    const stillOnLogin = (await page.locator('input[type="password"]').count()) > 0;
    if (stillOnLogin) {
      opts.onEvent({ type: 'log', message: `Login as ${account.username} did not leave the login form.` });
      return undefined;
    }
    opts.onEvent({ type: 'log', message: `Signed in as ${account.username}.` });
    return account.username;
  } catch {
    opts.onEvent({ type: 'log', message: `Login as ${account.username} failed.` });
    return undefined;
  }
}

type OpenApiDoc = { paths?: Record<string, Record<string, { security?: unknown[] }>> };

function specOps(json: OpenApiDoc, baseUrl: string): SpecOp[] {
  const ops: SpecOp[] = [];
  for (const [specPath, methods] of Object.entries(json.paths ?? {})) {
    for (const [method, operation] of Object.entries(methods ?? {})) {
      const verb = method.toUpperCase();
      if (!['GET', 'POST'].includes(verb)) continue;
      const resolved = specPath.replace(/\{[^}]+\}/g, '1');
      ops.push({
        method: verb,
        path: specPath,
        url: new URL(resolved, baseUrl).toString(),
        sensitive: Boolean(operation?.security?.length) || /admin|account|users|orders|notes|profile|me/i.test(specPath),
      });
    }
  }
  return ops;
}

async function loadSpec(
  context: BrowserContext,
  baseUrl: string,
  explicit: string | undefined,
  document: string | undefined,
  log: (message: string) => void,
): Promise<SpecOp[]> {
  if (document) {
    try {
      const ops = specOps(JSON.parse(document) as OpenApiDoc, baseUrl);
      if (ops.length > 0) {
        log(`Read the uploaded API description: ${ops.length} operations.`);
        return ops;
      }
    } catch {
      log('The uploaded API description is not valid JSON. Looking for one on the site instead.');
    }
  }
  const candidates = explicit ? [explicit] : [new URL('/openapi.json', baseUrl).toString(), new URL('/swagger.json', baseUrl).toString()];
  for (const candidate of candidates) {
    try {
      const response = await context.request.get(candidate, { timeout: 8000, failOnStatusCode: false });
      if (!response.ok()) continue;
      const ops = specOps((await response.json()) as OpenApiDoc, baseUrl);
      if (ops.length > 0) {
        log(`Found an API description with ${ops.length} operations.`);
        return ops;
      }
    } catch {
      /* try the next candidate */
    }
  }
  log('No OpenAPI document was found. API checks use calls the pages made.');
  return [];
}

async function probeApis(
  browser: import('playwright').Browser,
  session: BrowserContext,
  spec: SpecOp[],
  network: NetRecord[],
  timedOut: () => boolean,
  apiAuth?: ApiAuth,
): Promise<ApiProbe[]> {
  const probes: ApiProbe[] = [];
  const anon = await browser.newContext();
  try {
    for (const record of network) {
      if (record.resourceType === 'document') continue;
      if (!/\/api\//.test(record.url)) continue;
      probes.push(toProbe(record, 'captured', /admin|account|users|orders|notes|profile|me/i.test(record.url)));
    }
    for (const op of spec) {
      if (timedOut()) break;
      if (/report/i.test(op.path)) {
        probes.push(await oneProbe(anon, op, 'anonymous'));
        continue;
      }
      if (op.method === 'GET') {
        probes.push(await oneProbe(anon, op, 'anonymous'));
        probes.push(await oneProbe(anon, op, 'invalid_token'));
        probes.push(await oneProbe(anon, op, 'expired_token'));
        probes.push(await oneProbe(session, op, 'authenticated'));
        if (apiAuth) probes.push(await oneProbe(anon, op, 'custom_auth', apiAuth));
      } else if (op.method === 'POST' && !DESTRUCTIVE.test(op.path)) {
        probes.push(await oneProbe(session, op, 'authenticated'));
      }
    }
  } finally {
    await anon.close();
  }
  return probes;
}

async function oneProbe(context: BrowserContext, op: SpecOp, scenario: ApiProbe['scenario'], apiAuth?: ApiAuth): Promise<ApiProbe> {
  const headers: Record<string, string> = {};
  if (scenario === 'custom_auth' && apiAuth) headers[apiAuth.header] = apiAuth.value;
  if (scenario === 'invalid_token') headers.Authorization = 'Bearer invalid-token-value';
  if (scenario === 'expired_token') headers.Authorization = 'Bearer eyJhbGciOiJub25lIn0.eyJleHAiOjF9.expired';
  const started = Date.now();
  try {
    const response =
      op.method === 'POST'
        ? await context.request.post(op.url, {
            headers,
            data: { title: '<script>alert(1)</script>', body: 'probe', name: 'probe' },
            timeout: 10000,
            failOnStatusCode: false,
          })
        : await context.request.get(op.url, { headers, timeout: op.url.includes('report') ? 12000 : 8000, failOnStatusCode: false });
    const body = redact(await response.text().catch(() => '')).slice(0, 800);
    return {
      method: op.method,
      url: op.url,
      scenario,
      status: response.status(),
      durationMs: Date.now() - started,
      bodySnippet: body,
      responseHeaders: response.headers(),
      sensitive: op.sensitive,
    };
  } catch (error) {
    return {
      method: op.method,
      url: op.url,
      scenario,
      status: 0,
      durationMs: Date.now() - started,
      bodySnippet: error instanceof Error ? error.message : 'request failed',
      responseHeaders: {},
      sensitive: op.sensitive,
    };
  }
}

function toProbe(record: NetRecord, scenario: ApiProbe['scenario'], sensitive: boolean): ApiProbe {
  return {
    method: record.method,
    url: record.url,
    scenario,
    status: record.status,
    durationMs: record.durationMs,
    bodySnippet: record.body.slice(0, 800),
    responseHeaders: record.headers,
    sensitive,
  };
}

async function probeRateLimit(context: BrowserContext, spec: SpecOp[]): Promise<EvidenceBundle['rateLimit']> {
  const op = spec.find((item) => item.method === 'GET' && !/report/i.test(item.path));
  if (!op) return null;
  const statuses: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const response = await context.request.get(op.url, { timeout: 8000, failOnStatusCode: false }).catch(() => null);
    statuses.push(response?.status() ?? 0);
  }
  return { url: op.url, statuses };
}

async function probeIdor(
  browser: import('playwright').Browser,
  baseUrl: string,
  accountA: Account,
  accountB: Account,
  network: NetRecord[],
  probes: ApiProbe[],
): Promise<EvidenceBundle['idor']> {
  const owned = new Map<string, string>();
  const blobs = [
    ...network.map((record) => ({ url: record.url, body: record.body })),
    ...probes.filter((probe) => probe.scenario === 'authenticated').map((probe) => ({ url: probe.url, body: probe.bodySnippet })),
  ];
  for (const blob of blobs) {
    for (const resource of resourcesOwnedBy(blob.url, blob.body, accountA.username)) {
      owned.set(resource.url, resource.owner);
    }
  }
  if (owned.size === 0) return [];
  const context = await browser.newContext({ bypassCSP: true });
  const results: EvidenceBundle['idor'] = [];
  try {
    const page = await context.newPage();
    const signedIn = await signIn(page, baseUrl, accountB, { onEvent() {} } as unknown as ScanOptions, () => undefined);
    if (!signedIn) return [];
    for (const [url, owner] of owned) {
      const response = await context.request.get(url, { timeout: 8000, failOnStatusCode: false });
      const body = redact(await response.text().catch(() => '')).slice(0, 800);
      const leaked = response.status() < 300 && body.toLowerCase().includes(owner.toLowerCase());
      results.push({ url, accountA: accountA.username, accountB: accountB.username, statusAsB: response.status(), bodySnippet: body, leaked });
    }
  } finally {
    await context.close();
  }
  return results;
}

function resourcesOwnedBy(requestUrl: string, body: string, account: string): { url: string; owner: string }[] {
  try {
    const parsed = JSON.parse(body) as unknown;
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const found: { url: string; owner: string }[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const id = record.id;
      const owner = record.owner || record.email || record.userEmail;
      if (id === undefined || typeof owner !== 'string') continue;
      if (!owner.toLowerCase().includes(account.toLowerCase().split('@')[0])) continue;
      const url = /\/\d+\/?$/.test(requestUrl) ? requestUrl : `${requestUrl.replace(/\/$/, '')}/${id}`;
      found.push({ url, owner });
    }
    return found;
  } catch {
    return [];
  }
}

async function refreshAndBack(page: Page, url: string): Promise<EvidenceBundle['refreshBack'][number]> {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on('pageerror', onError);
  try {
    // Only errors raised by this page count: going "back" lands on another page whose own errors are reported elsewhere.
    await page.goto(new URL('/', url).toString(), { waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => undefined);
    errors.length = 0;
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 10000 });
    const reloaded = await page.reload({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => null);
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => undefined);
    await page.goForward({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => undefined);
    const status = Math.max(response?.status() ?? 0, reloaded?.status() ?? 0);
    return { url, status, pageError: canonical(page.url()) === canonical(url) ? errors[0] : undefined };
  } catch {
    return { url, status: 0, pageError: errors[0] };
  } finally {
    page.off('pageerror', onError);
  }
}

async function reverify(browser: import('playwright').Browser, findings: Finding[], log: (message: string) => void) {
  const context = await browser.newContext({ bypassCSP: true });
  let browserChecks = 0;
  try {
    for (const finding of findings) {
      const check = finding.check;
      if (!check) {
        finding.verified = true;
        continue;
      }
      try {
        if (check.pageError || check.axeRule) {
          if (browserChecks >= 6) {
            finding.verified = true;
            continue;
          }
          browserChecks += 1;
          const page = await context.newPage();
          const errors: string[] = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(check.url, { waitUntil: 'domcontentloaded', timeout: 12000 }).catch(() => undefined);
          if (check.pageError) finding.verified = errors.length > 0;
          if (check.axeRule) {
            const hits = await runAxe(page);
            finding.verified = hits.some((hit) => hit.id === check.axeRule);
          }
          await page.close();
          continue;
        }
        const headers: Record<string, string> = {};
        if (check.auth === 'invalid_token') headers.Authorization = 'Bearer invalid-token-value';
        const started = Date.now();
        const response =
          check.method === 'POST'
            ? await context.request.post(check.url, {
                headers,
                form: { title: `<script>alert(1)</script>${'A'.repeat(2100)}`, body: 'probe' },
                timeout: 10000,
                failOnStatusCode: false,
              })
            : await context.request.get(check.url, { headers, timeout: 12000, failOnStatusCode: false });
        const status = response.status();
        const body = await response.text().catch(() => '');
        const duration = Date.now() - started;
        let ok = true;
        if (check.statusClass) ok = statusClass(status) === check.statusClass;
        if (check.bodyIncludes) ok = ok && body.includes(check.bodyIncludes);
        if (check.minDurationMs) ok = duration >= check.minDurationMs;
        if (check.cookieProblem === 'httponly' || check.cookieProblem === 'samesite' || check.cookieProblem === 'secure') {
          const cookies = (await headerList(response, 'set-cookie')).map((raw) => parseCookie(raw));
          if (check.cookieProblem === 'httponly') ok = cookies.some((cookie) => !cookie.httpOnly);
          if (check.cookieProblem === 'secure') ok = cookies.some((cookie) => !cookie.secure);
          if (check.cookieProblem === 'samesite') ok = cookies.some((cookie) => !cookie.sameSite);
        }
        if (check.cookieProblem === 'cors') {
          const h = response.headers();
          ok = h['access-control-allow-origin'] === '*' && h['access-control-allow-credentials'] === 'true';
        }
        if (check.cookieProblem === 'csrf') {
          ok = !/name=["'](_csrf|csrf|csrf_token)["']/i.test(body);
        }
        finding.verified = ok;
        if (ok) finding.confidence = finding.confidence === 'low' ? 'low' : 'high';
        else finding.confidence = 'low';
      } catch {
        finding.verified = false;
        finding.confidence = 'low';
      }
    }
  } finally {
    await context.close();
  }
  const missed = findings.filter((finding) => finding.check && !finding.verified).length;
  if (missed > 0) log(`${missed} finding${missed === 1 ? '' : 's'} did not reproduce on a second try and will not affect the score.`);
}

function groupEndpoints(probes: ApiProbe[]) {
  const map = new Map<string, { method: string; url: string; statuses: number[] }>();
  for (const probe of probes) {
    const key = `${probe.method} ${probe.url}`;
    const existing = map.get(key) ?? { method: probe.method, url: probe.url, statuses: [] };
    existing.statuses.push(probe.status);
    map.set(key, existing);
  }
  return [...map.values()];
}

function groupForms(forms: FormExperiment[]) {
  const map = new Map<string, { page: string; action: string; modes: string[] }>();
  for (const form of forms) {
    const key = form.action;
    const existing = map.get(key) ?? { page: form.pageUrl, action: form.action, modes: [] };
    existing.modes.push(form.mode);
    map.set(key, existing);
  }
  return [...map.values()];
}

function accessibilitySummary(bundle: EvidenceBundle): RunReport['accessibility'] {
  const map = new Map<string, RunReport['accessibility'][number]>();
  for (const page of bundle.pages) {
    for (const hit of page.axe) {
      const existing = map.get(hit.id);
      if (existing) {
        existing.count += hit.nodeCount;
        if (!existing.pages.includes(page.url)) existing.pages.push(page.url);
      } else {
        map.set(hit.id, { rule: hit.id, impact: hit.impact, wcag: hit.wcag, pages: [page.url], count: hit.nodeCount });
      }
    }
  }
  return [...map.values()];
}

async function headerList(
  response: {
    headerValues?: (name: string) => Promise<string[]>;
    headersArray?: () => Array<{ name: string; value: string }> | Promise<Array<{ name: string; value: string }>>;
  },
  name: string,
): Promise<string[]> {
  try {
    if (response.headerValues) return await response.headerValues(name);
    const values = response.headersArray ? await response.headersArray() : [];
    return values.filter((header) => header.name.toLowerCase() === name).map((header) => header.value);
  } catch {
    return [];
  }
}

function csrfIn(html: string): boolean {
  return /name=["'](_csrf|csrf|csrf_token|csrfmiddlewaretoken|authenticity_token)["']/i.test(html);
}

function statusClass(status: number): '2xx' | '4xx' | '5xx' | 'other' {
  if (status >= 500) return '5xx';
  if (status >= 400) return '4xx';
  if (status >= 200) return '2xx';
  return 'other';
}

function hostAllowed(value: string, allowed: Set<string>): boolean {
  try {
    return allowed.has(new URL(value).host.toLowerCase());
  } catch {
    return false;
  }
}

function canonical(value: string): string {
  try {
    const url = new URL(value);
    url.hash = '';
    return url.toString();
  } catch {
    return value;
  }
}

/** First path segment: /account/orders → account. */
function sectionOf(value: string): string {
  return pathOf(value).split('/')[1] ?? '';
}

function pathOf(value: string): string {
  try {
    return new URL(value).pathname;
  } catch {
    return value;
  }
}
