import type {
  ApiProbe,
  Category,
  EndpointReport,
  EvidenceBundle,
  Finding,
  FindingCheck,
  PageEvidence,
  Severity,
} from '@ai-tester/shared';

export interface Analysis {
  findings: Finding[];
  endpoints: EndpointReport[];
}

const PROTECTED_PATH = /\/(admin|dashboard|settings|billing|users|account|profile|orders?|invoices?)(\/|$|\?)/i;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const STACK = /at\s+.+\(.+:\d+:\d+\)|at\s+\S+\.(js|ts):\d+/i;
const VALIDATION =
  /this field is required|please (enter|provide|fill)|cannot be empty|can't be empty|is required|must (not be empty|be filled)|please fix/i;
const SECURITY_HEADERS = [
  'content-security-policy',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
];

function draft(
  partial: Omit<Finding, 'id' | 'fingerprint' | 'status' | 'reproSnippet' | 'verified' | 'owasp'> & {
    owasp?: string[];
    check?: FindingCheck;
  },
): Finding {
  return {
    id: '',
    fingerprint: '',
    status: 'new',
    reproSnippet: '',
    verified: false,
    source: 'analyzer',
    owasp: partial.owasp ?? [],
    ...partial,
  };
}

function statusClass(status: number): FindingCheck['statusClass'] {
  if (status >= 500) return '5xx';
  if (status >= 400) return '4xx';
  return '2xx';
}

function looksSensitive(url: string, body: string, marked: boolean): boolean {
  if (marked) return true;
  if (PROTECTED_PATH.test(url)) return true;
  if (/"apiKey"|"password"|"secret"/i.test(body) && EMAIL.test(body)) return true;
  return false;
}

/**
 * Turn a bundle of observations into findings.
 * Every finding carries a quote from that bundle. Nothing here calls a model or a browser.
 */
export function analyze(bundle: EvidenceBundle): Analysis {
  const findings: Finding[] = [];

  for (const page of bundle.pages) {
    findings.push(...pageFindings(page));
  }
  findings.push(...formFindings(bundle));
  findings.push(...apiFindings(bundle));
  findings.push(...idorFindings(bundle));
  findings.push(...cookieFindings(bundle));
  findings.push(...headerFindings(bundle));
  findings.push(...axeFindings(bundle));
  findings.push(...rateLimitFindings(bundle));
  findings.push(...navigationFindings(bundle));

  return { findings, endpoints: endpointReports(bundle.apiProbes) };
}

function pageFindings(page: PageEvidence): Finding[] {
  const found: Finding[] = [];

  for (const src of page.brokenImages ?? []) {
    found.push(
      draft({
        type: 'bug',
        category: 'functional',
        severity: 'medium',
        confidence: 'high',
        title: `Broken image: ${pathname(src)}`,
        plainEnglish: `A picture on ${pathname(page.url)} does not load, so shoppers see an empty box.`,
        // Keyed on the image, so the same missing photo on two pages is one finding.
        location: src,
        stepsToReproduce: [`Open ${page.url}.`, `Look for the image ${pathname(src)}.`, 'It shows nothing.'],
        expected: 'Every image on the page loads.',
        actual: `${src} loaded with no image data.`,
        evidence: { screenshot: page.screenshot, networkExcerpt: `GET ${src} → no image` },
        suggestedFix: 'Fix the image path or upload the missing file, and add a placeholder for images that fail.',
        check: { url: src, method: 'GET', statusClass: '4xx' },
      }),
    );
  }

  if (!page.loggedInAs && PROTECTED_PATH.test(page.url) && page.status === 200 && EMAIL.test(page.text)) {
    found.push(
      draft({
        type: 'bug',
        category: 'auth',
        severity: 'high',
        confidence: 'high',
        title: 'Protected page is reachable while logged out',
        plainEnglish: `Anyone can open ${pathname(page.url)} without signing in and see account information.`,
        location: page.url,
        stepsToReproduce: [
          'Open a fresh browser with no session cookie.',
          `Go to ${page.url}.`,
          'Observe that the page loads and shows email addresses.',
        ],
        expected: 'The server should redirect to login or return 401/403.',
        actual: `The page returned ${page.status} and included an email address.`,
        evidence: {
          screenshot: page.screenshot,
          requestResponse: trim(`HTTP ${page.status}\n${page.text.slice(0, 400)}`),
        },
        suggestedFix: 'Require a valid session before rendering this page, and redirect anonymous users to login.',
        owasp: ['A01:2021 Broken Access Control', 'API1:2023 Broken Object Level Authorization'],
        check: { url: page.url, method: 'GET', statusClass: '2xx', auth: 'none' },
      }),
    );
  }

  for (const error of page.pageErrors) {
    found.push(
      draft({
        type: 'bug',
        category: 'reliability',
        severity: 'medium',
        confidence: 'high',
        title: 'Page throws an uncaught exception',
        plainEnglish: `The page at ${pathname(page.url)} crashes in the browser, so part of the screen never finishes loading.`,
        location: page.url,
        stepsToReproduce: [`Open ${page.url}.`, 'Watch the browser console.'],
        expected: 'The page should load without an uncaught exception.',
        actual: error,
        evidence: { screenshot: page.screenshot, consoleExcerpt: error },
        suggestedFix: 'Guard the code path that throws, and show an empty state instead of letting the exception escape.',
        check: { url: page.url, method: 'GET', pageError: true },
      }),
    );
  }

  for (const link of page.links) {
    if (link.status === undefined || link.status < 400 || link.status === 401 || link.status === 403) continue;
    if (/favicon|\.(png|jpg|jpeg|gif|css|js|svg|ico)(\?|$)/i.test(link.href)) continue;
    found.push(
      draft({
        type: 'bug',
        category: 'functional',
        severity: link.status >= 500 ? 'high' : 'medium',
        confidence: 'high',
        title: `Broken link: ${link.text || pathname(link.href)}`,
        plainEnglish: `A link labelled “${link.text || 'untitled'}” goes nowhere. A visitor who follows it hits an error page.`,
        location: link.href,
        stepsToReproduce: [`Open ${page.url}.`, `Follow the link “${link.text || link.href}”.`],
        expected: 'The link should open a working page (HTTP 2xx).',
        actual: `The link returned HTTP ${link.status}.`,
        evidence: {
          screenshot: page.screenshot,
          networkExcerpt: `GET ${link.href} → ${link.status}`,
        },
        suggestedFix: 'Point the link at a real page, or remove it until the destination exists.',
        check: { url: link.href, method: 'GET', statusClass: statusClass(link.status) },
      }),
    );
  }

  return found;
}

function formFindings(bundle: EvidenceBundle): Finding[] {
  const found: Finding[] = [];
  const csrfReported = new Set<string>();

  for (const form of bundle.forms) {
    const where = form.action || form.pageUrl;
    if (form.mode === 'empty' && form.httpStatus < 500 && form.httpStatus !== 401 && form.httpStatus !== 403) {
      const validated = form.invalidFieldCount > 0 || form.alertCount > 0 || VALIDATION.test(form.bodyText);
      if (!validated) {
        found.push(
          draft({
            type: 'improvement',
            category: 'ux',
            severity: 'low',
            confidence: 'medium',
            title: 'Form accepts an empty submit with no message',
            plainEnglish: 'Submitting the form with nothing in it does not tell the person what to fix.',
            location: where,
            stepsToReproduce: [`Open ${form.pageUrl}.`, 'Clear every field.', 'Submit the form.'],
            expected: 'The page should say which field is required.',
            actual: `The form returned HTTP ${form.httpStatus} and showed no validation message.`,
            evidence: { screenshot: form.screenshot, requestResponse: trim(form.bodyText.slice(0, 300)) },
            suggestedFix: 'Mark required fields and render an error next to each empty one.',
          }),
        );
      }
    }

    if ((form.mode === 'special' || form.mode === 'long' || form.mode === 'ai') && form.httpStatus >= 500) {
      const leaked = STACK.test(form.bodyText);
      found.push(
        draft({
          type: 'bug',
          category: 'reliability',
          severity: 'high',
          confidence: 'high',
          title: leaked
            ? 'Edge-case input crashes the form and leaks a stack trace'
            : 'Edge-case input crashes the form',
          plainEnglish: leaked
            ? 'Typing unusual characters into the form knocks the page over and shows internal code paths to the visitor.'
            : 'Typing unusual or very long text into the form makes the server return an error.',
          location: where,
          stepsToReproduce: [
            `Open ${form.pageUrl}.`,
            form.mode === 'ai' && form.intent
              ? `Fill the form to test: ${form.intent}.`
              : form.mode === 'long'
                ? 'Paste a few thousand characters into the first field.'
                : 'Enter a value containing <script> and a quote.',
            'Submit the form.',
          ],
          expected: 'The server should reject the value with a clear validation error.',
          actual: `HTTP ${form.httpStatus}. ${leaked ? 'The response includes a stack trace.' : 'The response is a server error.'}`,
          evidence: { screenshot: form.screenshot, requestResponse: trim(form.bodyText.slice(0, 500)) },
          suggestedFix: 'Validate and limit the input, and return a generic error page that does not include a stack trace.',
          owasp: leaked ? ['A05:2021 Security Misconfiguration', 'API8:2023 Security Misconfiguration'] : [],
          check: form.reproduced
            ? undefined
            : { url: where, method: 'POST', statusClass: '5xx', bodyIncludes: leaked ? 'at ' : undefined },
        }),
      );
    }

    if (!form.hasCsrfField && form.mode === 'empty' && !csrfReported.has(where)) {
      csrfReported.add(where);
      found.push(
        draft({
          type: 'bug',
          category: 'session',
          severity: 'medium',
          confidence: 'medium',
          title: 'State-changing form has no CSRF token',
          plainEnglish: 'The form that saves data does not include a CSRF token, so another site could try to submit it using the victim’s cookie.',
          location: where,
          stepsToReproduce: [`View the form HTML on ${form.pageUrl}.`, 'Look for a hidden CSRF field or token header.', 'None is present.'],
          expected: 'A state-changing POST should include a CSRF token, and the cookie should be SameSite.',
          actual: 'No CSRF field was present on the form.',
          evidence: { requestResponse: `POST ${where} (no csrf field in the form HTML)` },
          suggestedFix: 'Issue a per-session CSRF token and reject POSTs that do not echo it. Set the session cookie to SameSite=Lax or Strict.',
          owasp: ['A01:2021 Broken Access Control'],
          check: { url: form.pageUrl, method: 'GET', cookieProblem: 'csrf' },
        }),
      );
    }
  }

  return found;
}

function apiFindings(bundle: EvidenceBundle): Finding[] {
  const found: Finding[] = [];
  const reported = new Set<string>();

  for (const probe of bundle.apiProbes) {
    const sensitive = looksSensitive(probe.url, probe.bodySnippet, probe.sensitive);
    const key = `${probe.scenario}|${probe.method}|${pathname(probe.url)}`;

    if (probe.status >= 500 && !reported.has(`500|${pathname(probe.url)}`)) {
      reported.add(`500|${pathname(probe.url)}`);
      const leaked = STACK.test(probe.bodySnippet);
      found.push(
        draft({
          type: 'bug',
          category: 'api',
          severity: 'high',
          confidence: 'high',
          title: leaked ? 'API error response includes a stack trace' : 'API returns a server error',
          plainEnglish: leaked
            ? 'When the API fails, it shows the internal stack trace. That gives an attacker a map of the code.'
            : `The API at ${pathname(probe.url)} failed with HTTP ${probe.status}.`,
          location: probe.url,
          stepsToReproduce: [`Send ${probe.method} ${probe.url} (${probe.scenario.replace('_', ' ')}).`],
          expected: 'Errors should be a short JSON message with no stack trace.',
          actual: trim(probe.bodySnippet.slice(0, 240)) || `HTTP ${probe.status}`,
          evidence: { networkExcerpt: `${probe.method} ${probe.url} → ${probe.status}`, requestResponse: trim(probe.bodySnippet.slice(0, 500)) },
          suggestedFix: 'Catch the exception, log it on the server, and return a generic error to the client.',
          owasp: ['A05:2021 Security Misconfiguration', 'API8:2023 Security Misconfiguration'],
          check: { url: probe.url, method: probe.method === 'POST' ? 'POST' : 'GET', statusClass: '5xx' },
        }),
      );
    }

    if (
      sensitive &&
      probe.status >= 200 &&
      probe.status < 300 &&
      (probe.scenario === 'anonymous' || probe.scenario === 'invalid_token' || probe.scenario === 'expired_token') &&
      !reported.has(key)
    ) {
      reported.add(key);
      const invalid = probe.scenario !== 'anonymous';
      found.push(
        draft({
          type: 'bug',
          category: invalid ? 'api' : 'auth',
          severity: 'high',
          confidence: 'high',
          title: invalid ? 'API accepts an invalid or expired token' : 'Sensitive API responds without authentication',
          plainEnglish: invalid
            ? 'The API still returns private data when the token is nonsense. Signing the request is not actually checked.'
            : 'This endpoint returns private data even when nobody is logged in.',
          location: probe.url,
          stepsToReproduce: [
            invalid
              ? `Call ${probe.method} ${probe.url} with Authorization: Bearer invalid-token-value.`
              : `Call ${probe.method} ${probe.url} with no cookie and no token.`,
          ],
          expected: 'The server should respond 401 or 403.',
          actual: `HTTP ${probe.status}. Body: ${trim(probe.bodySnippet.slice(0, 180))}`,
          evidence: { networkExcerpt: `${probe.scenario} ${probe.method} ${probe.url} → ${probe.status}`, requestResponse: trim(probe.bodySnippet.slice(0, 400)) },
          suggestedFix: 'Validate the session or bearer token before returning data, and reject missing, invalid, and expired credentials with 401.',
          owasp: ['A07:2021 Identification and Authentication Failures', 'API2:2023 Broken Authentication'],
          check: {
            url: probe.url,
            method: 'GET',
            statusClass: '2xx',
            auth: probe.scenario === 'anonymous' ? 'none' : 'invalid_token',
          },
        }),
      );
    }

    if (probe.durationMs >= 2000 && !reported.has(`slow|${pathname(probe.url)}`)) {
      reported.add(`slow|${pathname(probe.url)}`);
      found.push(
        draft({
          type: 'bug',
          category: 'performance',
          severity: 'medium',
          confidence: 'high',
          title: 'Slow API request',
          plainEnglish: `One request took ${(probe.durationMs / 1000).toFixed(1)} seconds. People will think the page is stuck.`,
          location: probe.url,
          stepsToReproduce: [`Open a page that calls ${pathname(probe.url)}, or request it directly.`],
          expected: 'Interactive API calls should return in under two seconds.',
          actual: `${probe.method} took ${probe.durationMs} ms and returned HTTP ${probe.status}.`,
          evidence: { networkExcerpt: `${probe.method} ${probe.url} ${probe.durationMs}ms → ${probe.status}` },
          suggestedFix: 'Move the slow work off the request, or add a loading state and a timeout the user can see.',
          check: { url: probe.url, method: 'GET', minDurationMs: 2000 },
        }),
      );
    }

    const allowOrigin = probe.responseHeaders['access-control-allow-origin'];
    const allowCreds = probe.responseHeaders['access-control-allow-credentials'];
    if (allowOrigin === '*' && allowCreds === 'true' && !reported.has('cors')) {
      reported.add('cors');
      found.push(
        draft({
          type: 'bug',
          category: 'api',
          severity: 'high',
          confidence: 'high',
          title: 'CORS allows any origin to send credentials',
          plainEnglish: 'The API tells browsers that any website may call it with the user’s credentials. That combination is unsafe.',
          location: probe.url,
          stepsToReproduce: [`Request ${probe.url} and read the CORS headers.`],
          expected: 'If credentials are allowed, the origin must be an explicit allowlist, never *.',
          actual: 'Access-Control-Allow-Origin is * and Access-Control-Allow-Credentials is true.',
          evidence: { networkExcerpt: 'access-control-allow-origin: * ; access-control-allow-credentials: true' },
          suggestedFix: 'Echo a specific trusted origin, or drop Allow-Credentials.',
          owasp: ['A05:2021 Security Misconfiguration', 'API8:2023 Security Misconfiguration'],
          check: { url: probe.url, method: 'GET', cookieProblem: 'cors' },
        }),
      );
    }
  }

  return found;
}

function idorFindings(bundle: EvidenceBundle): Finding[] {
  return bundle.idor
    .filter((probe) => probe.leaked)
    .map((probe) =>
      draft({
        type: 'bug',
        category: 'auth',
        severity: 'critical',
        confidence: 'high',
        title: 'One account can read another account’s data',
        plainEnglish: `Signed in as ${probe.accountB}, the app still returned data that belongs to ${probe.accountA}. Changing the id in the address is enough.`,
        location: probe.url,
        stepsToReproduce: [
          `Sign in as ${probe.accountA} and note the record URL.`,
          `Sign in as ${probe.accountB}.`,
          `Request ${probe.url}.`,
        ],
        expected: 'The second account should receive 403 or 404.',
        actual: `HTTP ${probe.statusAsB}. The body still identifies ${probe.accountA}.`,
        evidence: { requestResponse: trim(probe.bodySnippet.slice(0, 400)) },
        suggestedFix: 'On every read and write, check that the signed-in user owns the record. Do not trust the id alone.',
        owasp: ['A01:2021 Broken Access Control', 'API1:2023 Broken Object Level Authorization'],
      }),
    );
}

function cookieFindings(bundle: EvidenceBundle): Finding[] {
  const cookies = bundle.pages.flatMap((page) => page.setCookies.map((raw) => ({ raw, url: page.url })));
  if (cookies.length === 0) return [];
  const problems: string[] = [];
  const sample = cookies[0];
  const parsed = cookies.map((cookie) => parseCookie(cookie.raw));
  if (parsed.some((cookie) => !cookie.httpOnly)) problems.push('HttpOnly');
  if (parsed.some((cookie) => !cookie.secure)) problems.push('Secure');
  if (parsed.some((cookie) => !cookie.sameSite)) problems.push('SameSite');
  if (problems.length === 0) return [];

  const severity: Severity = problems.includes('HttpOnly') ? 'high' : 'medium';
  return [
    draft({
      type: 'bug',
      category: 'session',
      severity,
      confidence: 'high',
      title: `Session cookie is missing ${problems.join(', ')}`,
      plainEnglish: problems.includes('HttpOnly')
        ? 'The login cookie can be read by JavaScript. A single injected script could steal the session.'
        : 'The session cookie is missing flags that stop it being sent in the wrong context.',
      location: sample.url,
      stepsToReproduce: ['Sign in, or load any page that sets the session cookie.', 'Inspect the Set-Cookie header.'],
      expected: 'Session cookies should be HttpOnly, Secure, and SameSite=Lax or Strict.',
      actual: `Missing: ${problems.join(', ')}. Raw header (value redacted in the report export): ${sample.raw.split('=')[0]}=[REDACTED]`,
      evidence: { networkExcerpt: `${sample.raw.split('=')[0]}=[REDACTED]; flags checked` },
      suggestedFix: 'Set the cookie with HttpOnly, Secure, and SameSite=Lax. Use Secure only on HTTPS in production; the missing HttpOnly flag matters on HTTP too.',
      owasp: ['A05:2021 Security Misconfiguration', 'A07:2021 Identification and Authentication Failures'],
      // No replay check: the header was read directly off the login response, and replaying it would mean logging in again.
    }),
  ];
}

function headerFindings(bundle: EvidenceBundle): Finding[] {
  const page = bundle.pages.find((item) => item.headers && Object.keys(item.headers).length > 0);
  if (!page) return [];
  const missing = SECURITY_HEADERS.filter((header) => !page.headers[header]);
  if (missing.length === 0) return [];
  return [
    draft({
      type: 'improvement',
      category: 'session',
      severity: 'low',
      confidence: 'high',
      title: 'Security headers are missing',
      plainEnglish: 'The app does not send the usual browser protections (clickjacking, content sniffing, referrer, content security policy).',
      location: page.url,
      stepsToReproduce: [`Load ${page.url} and inspect the response headers.`],
      expected: `Responses should include ${SECURITY_HEADERS.join(', ')}.`,
      actual: `Missing: ${missing.join(', ')}.`,
      evidence: { networkExcerpt: `Missing headers: ${missing.join(', ')}` },
      suggestedFix: `Add ${missing.join(', ')}. Start Content-Security-Policy in report-only mode if you are unsure what it will block.`,
      owasp: ['A05:2021 Security Misconfiguration'],
    }),
  ];
}

function axeFindings(bundle: EvidenceBundle): Finding[] {
  const grouped = new Map<string, { hit: PageEvidence['axe'][number]; pages: string[] }>();
  for (const page of bundle.pages) {
    for (const hit of page.axe) {
      const existing = grouped.get(hit.id);
      if (existing) existing.pages.push(page.url);
      else grouped.set(hit.id, { hit, pages: [page.url] });
    }
  }
  const found: Finding[] = [];
  for (const { hit, pages } of grouped.values()) {
    const impact = hit.impact || 'moderate';
    const serious = impact === 'critical' || impact === 'serious';
    const category: Category = 'accessibility';
    const severity: Severity = impact === 'critical' ? 'high' : impact === 'serious' ? 'medium' : 'low';
    found.push(
      draft({
        type: serious ? 'bug' : 'improvement',
        category,
        severity,
        confidence: 'high',
        title: hit.help,
        plainEnglish: `${hit.help}. This blocks people who use a keyboard or a screen reader.`,
        location: pages[0],
        stepsToReproduce: [`Open ${pages[0]}.`, `Inspect ${hit.selector || 'the flagged element'}.`],
        expected: hit.help,
        actual: `${hit.description} (${hit.nodeCount} element${hit.nodeCount === 1 ? '' : 's'}).`,
        evidence: { requestResponse: trim(`${hit.selector}\n${hit.html}`) },
        suggestedFix: `${hit.help} See ${hit.helpUrl}`,
        wcag: hit.wcag || undefined,
        owasp: [],
        check: { url: pages[0], method: 'GET', axeRule: hit.id },
      }),
    );
  }
  return found;
}

function rateLimitFindings(bundle: EvidenceBundle): Finding[] {
  if (!bundle.rateLimit) return [];
  const { url, statuses } = bundle.rateLimit;
  if (statuses.length < 5 || statuses.some((status) => status === 429)) return [];
  return [
    draft({
      type: 'improvement',
      category: 'api',
      severity: 'low',
      confidence: 'low',
      title: 'No rate limit observed',
      plainEnglish: 'Six quick requests all succeeded. A script could hammer this endpoint. This is an observation, not proof that no limit exists further up the network.',
      location: url,
      stepsToReproduce: [`Send six ${pathname(url)} requests back to back.`],
      expected: 'A busy or sensitive endpoint should eventually answer 429.',
      actual: `Statuses: ${statuses.join(', ')}.`,
      evidence: { networkExcerpt: statuses.join(', ') },
      suggestedFix: 'Add a per-IP or per-token limit and return 429 with a Retry-After header.',
      owasp: ['API4:2023 Unrestricted Resource Consumption'],
    }),
  ];
}

function navigationFindings(bundle: EvidenceBundle): Finding[] {
  return bundle.refreshBack
    .filter((item) => item.status >= 500 || item.pageError)
    .map((item) =>
      draft({
        type: 'bug',
        category: 'functional',
        severity: 'medium',
        confidence: 'medium',
        title: 'Page breaks on refresh or back',
        plainEnglish: 'Going back or refreshing this page surfaces an error, so the browser history is not safe.',
        location: item.url,
        stepsToReproduce: [`Open ${item.url}.`, 'Refresh, then use the back button.'],
        expected: 'The page should render again.',
        actual: item.pageError || `HTTP ${item.status}`,
        evidence: { consoleExcerpt: item.pageError },
        suggestedFix: 'Make the page render from the URL alone, without depending on in-memory state.',
        check: { url: item.url, method: 'GET', statusClass: item.status >= 500 ? '5xx' : undefined },
      }),
    );
}

function endpointReports(probes: ApiProbe[]): EndpointReport[] {
  const groups = new Map<string, ApiProbe[]>();
  for (const probe of probes) {
    const key = `${probe.method} ${pathname(probe.url)}`;
    const list = groups.get(key) ?? [];
    list.push(probe);
    groups.set(key, list);
  }
  return [...groups.entries()].map(([key, list]) => {
    const [method, path] = key.split(' ');
    return {
      method,
      path,
      latencyMs: list.map((probe) => probe.durationMs),
      schemaNote: schemaNote(list[0]),
      scenarios: list.map((probe) => ({
        name: probe.scenario,
        expected: expectedStatus(probe),
        received: probe.status,
        ok: scenarioOk(probe),
        durationMs: probe.durationMs,
        bodySnippet: probe.bodySnippet.slice(0, 180),
      })),
    };
  });
}

function expectedStatus(probe: ApiProbe): string {
  if (probe.scenario === 'anonymous' || probe.scenario === 'invalid_token' || probe.scenario === 'expired_token') {
    return looksSensitive(probe.url, probe.bodySnippet, probe.sensitive) ? '401 or 403' : '2xx if public';
  }
  return '2xx';
}

function scenarioOk(probe: ApiProbe): boolean {
  const sensitive = looksSensitive(probe.url, probe.bodySnippet, probe.sensitive);
  if (probe.status >= 500) return false;
  if (
    sensitive &&
    (probe.scenario === 'anonymous' || probe.scenario === 'invalid_token' || probe.scenario === 'expired_token')
  ) {
    return probe.status === 401 || probe.status === 403;
  }
  return probe.status < 400;
}

function schemaNote(probe: ApiProbe | undefined): string {
  if (!probe) return 'No response captured.';
  const body = probe.bodySnippet.trim();
  if (!body) return 'Empty body.';
  if (body.startsWith('{') || body.startsWith('[')) return 'Body parsed as JSON.';
  if (probe.status >= 500 && STACK.test(body)) return 'JSON or HTML body contains a stack trace. Schema does not match an error contract.';
  if (body.startsWith('<')) return 'Body is HTML where an API client would expect JSON.';
  return 'Body is plain text.';
}

export function parseCookie(raw: string): { name: string; httpOnly: boolean; secure: boolean; sameSite: string | null } {
  const attrs = raw.split(';').slice(1).map((part) => part.trim().toLowerCase());
  const same = attrs.find((attr) => attr.startsWith('samesite='));
  return {
    name: raw.split('=')[0]?.trim() || 'cookie',
    httpOnly: attrs.includes('httponly'),
    secure: attrs.includes('secure'),
    sameSite: same ? same.split('=')[1] : null,
  };
}

function pathname(value: string): string {
  try {
    return new URL(value).pathname;
  } catch {
    return value;
  }
}

function trim(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}
