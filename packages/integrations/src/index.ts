import type { Finding } from '@ai-tester/shared';

export interface PublishResult {
  id: string;
  url?: string;
  dryRun: boolean;
  detail: string;
}

export interface IntegrationAdapter {
  name: string;
  validate(): Promise<{ ok: boolean; message: string }>;
  publishFinding(finding: Finding): Promise<PublishResult>;
  publishReport(report: { title: string; markdown: string }): Promise<PublishResult>;
}

export function findingMarkdown(finding: Finding, reportUrl?: string): string {
  return `## ${finding.id} ${finding.title}

${finding.plainEnglish}

- Type: ${finding.type}
- Severity: ${finding.severity}
- Category: ${finding.category}
- Confidence: ${finding.confidence}
- Location: ${finding.location}
- Fingerprint: \`${finding.fingerprint}\`

### Steps
${finding.stepsToReproduce.map((step, index) => `${index + 1}. ${step}`).join('\n')}

**Expected:** ${finding.expected}

**Actual:** ${finding.actual}

**Suggested fix:** ${finding.suggestedFix}

${reportUrl ? `Report: ${reportUrl}` : ''}

<!-- fingerprint:${finding.fingerprint} -->
`;
}

export function markdownFallback(findings: Finding[]): string {
  return ['# Tickets (paste into your tracker)', '', ...findings.map((finding) => findingMarkdown(finding))].join('\n');
}

interface GitHubOptions {
  repo: string;
  token: string;
  dryRun: boolean;
  reportUrl?: string;
}

interface GitHubErrorBody {
  number?: number;
  html_url?: string;
  message?: string;
  errors?: { field?: string; message?: string; code?: string }[];
}

/** Accept `owner/repo` or a pasted github.com URL. */
export function parseGitHubRepo(input: string): { owner: string; repo: string } | null {
  const trimmed = input.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const fromUrl = trimmed.match(/github\.com[/:]([^/\s]+)\/([^/\s?#]+)/i);
  if (fromUrl) return { owner: fromUrl[1], repo: fromUrl[2] };
  const parts = trimmed.split('/').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 2 && !trimmed.includes('://')) return { owner: parts[0], repo: parts[1] };
  return null;
}

function githubError(payload: GitHubErrorBody, status: number): string {
  const extra = payload.errors
    ?.map((item) => item.message || item.code)
    .filter(Boolean)
    .join('; ');
  return [payload.message, extra].filter(Boolean).join(' — ') || `GitHub ${status}`;
}

function labelsRejected(payload: GitHubErrorBody): boolean {
  return Boolean(payload.errors?.some((item) => item.field === 'labels' || /label/i.test(`${item.message || ''} ${item.code || ''}`)));
}

export function githubAdapter(options: GitHubOptions): IntegrationAdapter {
  const parsed = parseGitHubRepo(options.repo);
  const owner = parsed?.owner;
  const repo = parsed?.repo;
  const token = options.token.trim().replace(/^bearer\s+/i, '');
  const base = 'https://api.github.com';
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ai-app-tester',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  async function createIssue(title: string, body: string, labels: string[]): Promise<PublishResult> {
    const send = async (withLabels: boolean) => {
      const response = await fetch(`${base}/repos/${owner}/${repo}/issues`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(withLabels ? { title, body, labels } : { title, body }),
      });
      const payload = (await response.json().catch(() => ({}))) as GitHubErrorBody;
      return { response, payload };
    };

    try {
      const first = await send(labels.length > 0);
      if (first.response.ok) {
        return { id: String(first.payload.number), url: first.payload.html_url, dryRun: false, detail: 'Issue created.' };
      }
      if (labels.length > 0 && first.response.status === 422 && labelsRejected(first.payload)) {
        const second = await send(false);
        if (second.response.ok) {
          return {
            id: String(second.payload.number),
            url: second.payload.html_url,
            dryRun: false,
            detail: 'Issue created. Labels were skipped because they do not exist on this repository yet.',
          };
        }
        return { id: 'error', dryRun: false, detail: githubError(second.payload, second.response.status) };
      }
      return { id: 'error', dryRun: false, detail: githubError(first.payload, first.response.status) };
    } catch (error) {
      return { id: 'error', dryRun: false, detail: error instanceof Error ? error.message : 'GitHub could not be reached.' };
    }
  }

  return {
    name: 'github',
    async validate() {
      if (!owner || !repo) return { ok: false, message: 'Repo must look like owner/name, for example octocat/hello-world. A github.com link works too.' };
      if (!token) return { ok: false, message: 'Paste a GitHub token that can create issues.' };
      if (options.dryRun) return { ok: true, message: 'Dry run: token was not sent.' };
      try {
        const response = await fetch(`${base}/repos/${owner}/${repo}`, { headers });
        if (response.status === 401) return { ok: false, message: 'GitHub rejected the token. Create a token with permission to open issues in this repository.' };
        if (response.status === 404) return { ok: false, message: `GitHub cannot see ${owner}/${repo}. Check the name, and that the token can access it.` };
        if (!response.ok) return { ok: false, message: `GitHub responded ${response.status}.` };
        return { ok: true, message: 'Repository is reachable.' };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'GitHub could not be reached.' };
      }
    },
    async publishFinding(finding) {
      const body = findingMarkdown(finding, options.reportUrl);
      if (options.dryRun) {
        return { id: 'dry-run', dryRun: true, detail: body };
      }
      try {
        const existing = await fetch(
          `${base}/search/issues?q=${encodeURIComponent(`repo:${owner}/${repo} fingerprint:${finding.fingerprint} in:body`)}`,
          { headers },
        );
        if (existing.ok) {
          const payload = (await existing.json()) as { items?: { html_url: string; number: number }[] };
          if (payload.items && payload.items.length > 0) {
            return {
              id: String(payload.items[0].number),
              url: payload.items[0].html_url,
              dryRun: false,
              detail: 'Already open. Fingerprint matched an existing issue.',
            };
          }
        }
      } catch {
        // A search failure should not block creating the issue.
      }
      return createIssue(`[${finding.severity}] ${finding.title}`, body, ['ai-tester', finding.type, finding.category, finding.severity]);
    },
    async publishReport(report) {
      if (options.dryRun) return { id: 'dry-run', dryRun: true, detail: report.markdown };
      return createIssue(report.title, report.markdown, ['ai-tester', 'report']);
    },
  };
}

interface JiraOptions {
  baseUrl: string;
  email: string;
  token: string;
  projectKey: string;
  dryRun: boolean;
}

export function jiraAdapter(options: JiraOptions): IntegrationAdapter {
  const auth = Buffer.from(`${options.email}:${options.token}`).toString('base64');
  const headers = { Authorization: `Basic ${auth}`, Accept: 'application/json', 'Content-Type': 'application/json' };
  const root = options.baseUrl.replace(/\/$/, '');

  function adf(text: string) {
    return {
      type: 'doc',
      version: 1,
      content: text.split('\n').map((line) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: line || ' ' }],
      })),
    };
  }

  return {
    name: 'jira',
    async validate() {
      if (options.dryRun) return { ok: true, message: 'Dry run: Jira was not called.' };
      const response = await fetch(`${root}/rest/api/3/myself`, { headers });
      return response.ok
        ? { ok: true, message: 'Jira accepted the credentials.' }
        : { ok: false, message: `Jira responded ${response.status}.` };
    },
    async publishFinding(finding) {
      const summary = `[${finding.severity}] ${finding.title}`.slice(0, 250);
      const description = findingMarkdown(finding);
      if (options.dryRun) return { id: 'dry-run', dryRun: true, detail: description };
      const response = await fetch(`${root}/rest/api/3/issue`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fields: {
            project: { key: options.projectKey },
            summary,
            issuetype: { name: finding.type === 'bug' ? 'Bug' : 'Task' },
            labels: ['ai-tester', finding.category, finding.severity],
            description: adf(description),
          },
        }),
      });
      const payload = (await response.json()) as { key?: string; errorMessages?: string[] };
      if (!response.ok) return { id: 'error', dryRun: false, detail: payload.errorMessages?.join(' ') || `Jira ${response.status}` };
      return { id: payload.key || 'issue', url: `${root}/browse/${payload.key}`, dryRun: false, detail: 'Issue created.' };
    },
    async publishReport(report) {
      if (options.dryRun) return { id: 'dry-run', dryRun: true, detail: report.markdown };
      const response = await fetch(`${root}/rest/api/3/issue`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fields: {
            project: { key: options.projectKey },
            summary: report.title.slice(0, 250),
            issuetype: { name: 'Task' },
            labels: ['ai-tester', 'report'],
            description: adf(report.markdown),
          },
        }),
      });
      const payload = (await response.json()) as { key?: string };
      if (!response.ok) return { id: 'error', dryRun: false, detail: `Jira ${response.status}` };
      return { id: payload.key || 'issue', url: `${root}/browse/${payload.key}`, dryRun: false, detail: 'Report filed.' };
    },
  };
}

interface ConfluenceOptions {
  baseUrl: string;
  email: string;
  token: string;
  spaceKey: string;
  dryRun: boolean;
}

export function confluenceAdapter(options: ConfluenceOptions): IntegrationAdapter {
  const auth = Buffer.from(`${options.email}:${options.token}`).toString('base64');
  const root = options.baseUrl.replace(/\/$/, '');
  const headers = { Authorization: `Basic ${auth}`, Accept: 'application/json', 'Content-Type': 'application/json' };

  return {
    name: 'confluence',
    async validate() {
      if (options.dryRun || !options.token) return { ok: true, message: 'Dry run: Confluence was not called.' };
      const response = await fetch(`${root}/wiki/rest/api/space/${options.spaceKey}`, { headers });
      return response.ok
        ? { ok: true, message: 'Space is reachable.' }
        : { ok: false, message: `Confluence responded ${response.status}.` };
    },
    async publishFinding(finding) {
      return this.publishReport({ title: finding.title, markdown: findingMarkdown(finding) });
    },
    async publishReport(report) {
      const storage = `<p>${report.markdown
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/\n/g, '</p><p>')}</p>`;
      if (options.dryRun || !options.token) {
        return { id: 'dry-run', dryRun: true, detail: storage };
      }
      const response = await fetch(`${root}/wiki/rest/api/content`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: 'page',
          title: report.title,
          space: { key: options.spaceKey },
          body: { storage: { value: storage, representation: 'storage' } },
        }),
      });
      const payload = (await response.json()) as { id?: string; _links?: { webui?: string } };
      if (!response.ok) return { id: 'error', dryRun: false, detail: `Confluence ${response.status}` };
      const url = payload._links?.webui ? `${root}/wiki${payload._links.webui}` : undefined;
      return { id: payload.id || 'page', url, dryRun: false, detail: 'Page created.' };
    },
  };
}
