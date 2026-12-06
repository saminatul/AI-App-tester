import { useState } from 'react';
import type { Finding, RunReport } from '@ai-tester/shared';
import { createTickets, publishConfluence, setFindingStatus, type PublishResult } from '../api';
import { Card, Chip, Pre, SectionTitle, SeverityChip, SparkIcon, TypeChip } from './ui';

const CATEGORY_LABEL: Record<Finding['category'], string> = {
  functional: 'Functional',
  reliability: 'Reliability',
  performance: 'Performance',
  auth: 'Auth',
  api: 'API',
  session: 'Session & cookies',
  accessibility: 'Accessibility',
  ux: 'UX',
};

const STATUS_LABEL: Record<Finding['status'], string> = {
  new: 'New',
  confirmed: 'Confirmed',
  dismissed: 'Dismissed',
  not_a_bug: 'Not a bug',
};

const selectClass = 'rounded-md border border-line px-2.5 py-2 text-sm';

export function Findings({ runId, report, onChange }: { runId: string; report: RunReport; onChange: () => void }) {
  const [type, setType] = useState<'bug' | 'improvement' | ''>('bug');
  const [category, setCategory] = useState('');
  const [severity, setSeverity] = useState('');
  const [confidence, setConfidence] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  const bugs = report.findings.filter((finding) => finding.type === 'bug').length;
  const improvements = report.findings.length - bugs;
  const categories = [...new Set(report.findings.map((finding) => finding.category))];

  const rows = report.findings.filter((finding) => {
    const blob = `${finding.id} ${finding.title} ${finding.plainEnglish} ${finding.location}`.toLowerCase();
    return (
      (!type || finding.type === type) &&
      (!category || finding.category === category) &&
      (!severity || finding.severity === severity) &&
      (!confidence || finding.confidence === confidence) &&
      (!status || finding.status === status) &&
      blob.includes(query.toLowerCase())
    );
  });

  async function mark(finding: Finding, next: Finding['status']) {
    await setFindingStatus(runId, finding.id, finding.status === next ? 'new' : next);
    onChange();
  }

  const segments: { value: typeof type; label: string }[] = [
    { value: 'bug', label: `Bugs (${bugs})` },
    { value: 'improvement', label: `Improvements (${improvements})` },
    { value: '', label: `All (${report.findings.length})` },
  ];

  return (
    <div>
      <SectionTitle
        title="Findings"
        lead="Bugs are broken now. Improvements would make it better. Each one has proof, steps, and a suggested fix."
      />

      <div className="inline-flex rounded-lg border border-line bg-card p-1 shadow-card" role="group" aria-label="Finding type">
        {segments.map((segment) => (
          <button
            key={segment.label}
            type="button"
            aria-pressed={type === segment.value}
            onClick={() => setType(segment.value)}
            className={`rounded-md px-3.5 py-1.5 text-sm font-semibold ${type === segment.value ? 'bg-brand text-white' : 'text-ink hover:bg-sunk'}`}
          >
            {segment.label}
          </button>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <input
          className="min-w-[12rem] flex-1 rounded-md border border-line px-3 py-2 text-sm"
          placeholder="Search title, page, or ID"
          aria-label="Search findings"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select className={selectClass} aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">All categories</option>
          {categories.map((item) => (
            <option key={item} value={item}>
              {CATEGORY_LABEL[item]}
            </option>
          ))}
        </select>
        <select className={selectClass} aria-label="Severity" value={severity} onChange={(event) => setSeverity(event.target.value)}>
          <option value="">All severities</option>
          {['critical', 'high', 'medium', 'low'].map((item) => (
            <option key={item} value={item}>
              {item[0].toUpperCase() + item.slice(1)}
            </option>
          ))}
        </select>
        <select className={selectClass} aria-label="Confidence" value={confidence} onChange={(event) => setConfidence(event.target.value)}>
          <option value="">Any confidence</option>
          <option value="high">High confidence</option>
          <option value="medium">Medium confidence</option>
          <option value="low">Low confidence</option>
        </select>
        <select className={selectClass} aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Any status</option>
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <p className="mt-3 text-sm text-mist">
        Showing {rows.length} of {report.findings.length}. Tick findings to turn them into tickets below.
      </p>

      <div className="mt-3 space-y-3">
        {rows.length === 0 && <Card className="p-6 text-center text-mist">No findings match these filters.</Card>}
        {rows.map((finding) => (
          <FindingCard
            key={finding.id}
            runId={runId}
            finding={finding}
            picked={picked.includes(finding.id)}
            onPick={(checked) =>
              setPicked((current) => (checked ? [...current, finding.id] : current.filter((item) => item !== finding.id)))
            }
            onMark={(next) => mark(finding, next)}
          />
        ))}
      </div>

      <TicketPanel runId={runId} report={report} picked={picked} />
    </div>
  );
}

function FindingCard({
  runId,
  finding,
  picked,
  onPick,
  onMark,
}: {
  runId: string;
  finding: Finding;
  picked: boolean;
  onPick: (checked: boolean) => void;
  onMark: (status: Finding['status']) => void;
}) {
  const muted = finding.status === 'dismissed' || finding.status === 'not_a_bug';
  const evidenceText = finding.evidence.requestResponse || finding.evidence.networkExcerpt || finding.evidence.consoleExcerpt;
  return (
    <Card className={`p-4 sm:p-5 ${muted ? 'opacity-60' : ''} ${picked ? 'ring-2 ring-brand' : ''}`}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 shrink-0 accent-[#1f6b4a]"
          aria-label={`Select ${finding.id} for tickets`}
          checked={picked}
          onChange={(event) => onPick(event.target.checked)}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-mist">{finding.id}</span>
            <SeverityChip severity={finding.severity} />
            <TypeChip type={finding.type} />
            <Chip>{CATEGORY_LABEL[finding.category]}</Chip>
            {finding.source === 'ai' && (
              <Chip tone="brand">
                <SparkIcon className="h-3 w-3" />
                Found by AI
              </Chip>
            )}
            <Chip tone={finding.confidence === 'high' ? 'good' : finding.confidence === 'low' ? 'warn' : 'neutral'}>
              {finding.confidence} confidence
            </Chip>
            <Chip tone={finding.verified ? 'good' : 'warn'}>{finding.verified ? 'Reproduced' : 'Did not reproduce'}</Chip>
            {finding.status !== 'new' && <Chip tone="neutral">{STATUS_LABEL[finding.status]}</Chip>}
          </div>
          <h3 className="mt-2 text-lg font-bold leading-snug tracking-tight">{finding.title}</h3>
          <p className="mt-1 text-[15px]">{finding.plainEnglish}</p>
          <p className="mt-1.5 break-all font-mono text-xs text-mist">{finding.location}</p>

          <details className="group mt-3">
            <summary className="cursor-pointer text-sm font-semibold text-accent">Steps, evidence, and fix</summary>
            <div className="mt-3 space-y-4 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-mist">Steps to reproduce</p>
                <ol className="mt-1 list-decimal space-y-0.5 pl-5">
                  {finding.stepsToReproduce.map((step, index) => (
                    <li key={index}>{step}</li>
                  ))}
                </ol>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/50">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-200">Expected</p>
                  <p className="mt-1">{finding.expected}</p>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/50">
                  <p className="text-xs font-semibold uppercase tracking-wide text-red-800 dark:text-red-200">Actual</p>
                  <p className="mt-1">{finding.actual}</p>
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-mist">Suggested fix</p>
                <p className="mt-1">{finding.suggestedFix}</p>
              </div>
              {(finding.owasp.length > 0 || finding.wcag) && (
                <p className="flex flex-wrap gap-1.5">
                  {finding.owasp.map((item) => (
                    <Chip key={item}>{item}</Chip>
                  ))}
                  {finding.wcag && <Chip>WCAG {finding.wcag}</Chip>}
                </p>
              )}
              {finding.evidence.screenshot && (
                <img
                  className="max-h-80 rounded-lg border border-line"
                  src={`/api/runs/${runId}/screenshots/${finding.evidence.screenshot}`}
                  alt={`Screenshot evidence for ${finding.id}`}
                />
              )}
              {evidenceText && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-mist">Evidence (secrets redacted)</p>
                  <Pre>{evidenceText}</Pre>
                </div>
              )}
              {finding.reproSnippet && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-mist">Playwright repro</p>
                  <Pre>{finding.reproSnippet}</Pre>
                </div>
              )}
              <p className="font-mono text-xs text-mist">Fingerprint {finding.fingerprint}</p>
            </div>
          </details>

          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <StatusButton active={finding.status === 'confirmed'} onClick={() => onMark('confirmed')}>
              Confirm
            </StatusButton>
            <StatusButton active={finding.status === 'dismissed'} onClick={() => onMark('dismissed')}>
              Dismiss
            </StatusButton>
            <StatusButton active={finding.status === 'not_a_bug'} onClick={() => onMark('not_a_bug')}>
              Not a bug
            </StatusButton>
          </div>
        </div>
      </div>
    </Card>
  );
}

function StatusButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-md border px-3 py-1.5 font-medium ${active ? 'border-brand bg-brand text-white' : 'border-line bg-card hover:bg-sunk'}`}
    >
      {children}
    </button>
  );
}

type Provider = 'github' | 'jira' | 'confluence' | 'markdown';

const inputClass = 'mt-1 w-full rounded-md border border-line px-3 py-2 text-sm';

/** Turn selected findings into tickets, or publish the summary page. Dry run is the default. */
function TicketPanel({ runId, report, picked }: { runId: string; report: RunReport; picked: string[] }) {
  const [provider, setProvider] = useState<Provider>('github');
  const [github, setGithub] = useState({ repo: '', token: '' });
  const [jira, setJira] = useState({ baseUrl: '', email: '', token: '', projectKey: '' });
  const [confluence, setConfluence] = useState({ baseUrl: '', email: '', token: '', spaceKey: '' });
  const [results, setResults] = useState<PublishResult[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(dryRun: boolean) {
    setMessage('');
    setResults([]);
    if (provider !== 'confluence' && picked.length === 0) {
      setMessage('Tick at least one finding above first.');
      return;
    }
    setBusy(true);
    try {
      if (provider === 'confluence') {
        const filled = confluence.baseUrl && confluence.email && confluence.token && confluence.spaceKey;
        const result = await publishConfluence(runId, filled ? { dryRun, ...confluence } : { dryRun: true });
        setResults([result.result]);
        if (!filled && !dryRun) setMessage('No Confluence details, so here is the page text to paste instead.');
      } else if (provider === 'jira') {
        const filled = jira.baseUrl && jira.email && jira.token && jira.projectKey;
        const result = await createTickets(runId, {
          provider: filled ? 'jira' : 'markdown',
          findingIds: picked,
          dryRun,
          jira: filled ? jira : undefined,
        });
        setResults(result.results);
        if (!filled) setMessage('No Jira details, so here is ticket text to paste instead.');
      } else if (provider === 'github') {
        const filled = github.repo.trim() && github.token.trim();
        const result = await createTickets(runId, {
          provider: filled ? 'github' : 'markdown',
          findingIds: picked,
          dryRun,
          github: filled ? { repo: github.repo.trim(), token: github.token.trim() } : undefined,
        });
        setResults(result.results);
        if (!filled) setMessage('No repo or token, so here is ticket text to paste instead.');
      } else {
        const result = await createTickets(runId, { provider: 'markdown', findingIds: picked, dryRun: true });
        setResults(result.results);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Publish failed.');
    } finally {
      setBusy(false);
    }
  }

  const tabs: { id: Provider; label: string }[] = [
    { id: 'github', label: 'GitHub' },
    { id: 'jira', label: 'Jira' },
    { id: 'confluence', label: 'Confluence' },
    { id: 'markdown', label: 'Copy as Markdown' },
  ];

  return (
    <Card className="mt-8">
      <div className="border-b border-line px-5 py-4">
        <h3 className="text-lg font-bold tracking-tight">Create tickets</h3>
        <p className="text-sm text-mist">
          {picked.length} selected. Preview first; nothing is created until you press Publish. Tokens are used once and never saved.
        </p>
        <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Where to send">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={provider === tab.id}
              onClick={() => {
                setProvider(tab.id);
                setResults([]);
                setMessage('');
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${provider === tab.id ? 'bg-ink text-card' : 'text-ink hover:bg-sunk'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3 px-5 py-4">
        {provider === 'github' && (
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Repository (owner/repo or github.com link)" value={github.repo} onChange={(repo) => setGithub({ ...github, repo })} />
            <Field label="GitHub token" secret value={github.token} onChange={(token) => setGithub({ ...github, token })} />
          </div>
        )}
        {provider === 'jira' && (
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Jira site URL" placeholder="https://team.atlassian.net" value={jira.baseUrl} onChange={(baseUrl) => setJira({ ...jira, baseUrl })} />
            <Field label="Project key" placeholder="QA" value={jira.projectKey} onChange={(projectKey) => setJira({ ...jira, projectKey })} />
            <Field label="Email" value={jira.email} onChange={(email) => setJira({ ...jira, email })} />
            <Field label="API token" secret value={jira.token} onChange={(token) => setJira({ ...jira, token })} />
          </div>
        )}
        {provider === 'confluence' && (
          <>
            <p className="text-sm text-mist">Publishes the executive summary and release gate for {report.targetHost} as one page. Findings selection is not needed.</p>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Confluence site URL" placeholder="https://team.atlassian.net/wiki" value={confluence.baseUrl} onChange={(baseUrl) => setConfluence({ ...confluence, baseUrl })} />
              <Field label="Space key" placeholder="QA" value={confluence.spaceKey} onChange={(spaceKey) => setConfluence({ ...confluence, spaceKey })} />
              <Field label="Email" value={confluence.email} onChange={(email) => setConfluence({ ...confluence, email })} />
              <Field label="API token" secret value={confluence.token} onChange={(token) => setConfluence({ ...confluence, token })} />
            </div>
          </>
        )}
        {provider === 'markdown' && <p className="text-sm text-mist">Get ready-to-paste ticket text for the selected findings. Works with any tracker.</p>}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => run(true)}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
          >
            {busy ? 'Working…' : provider === 'markdown' ? 'Generate text' : 'Preview (dry run)'}
          </button>
          {provider !== 'markdown' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(false)}
              className="rounded-md border border-line bg-card px-4 py-2 text-sm font-semibold hover:bg-sunk disabled:opacity-50"
            >
              Publish
            </button>
          )}
        </div>
        {message && <p className="text-sm text-gold">{message}</p>}
        {results.map((result, index) => (
          <div key={`${result.id}-${index}`}>
            {result.url && (
              <a className="text-sm font-semibold text-accent underline" href={result.url} target="_blank" rel="noreferrer">
                {result.url}
              </a>
            )}
            <Pre>{result.detail}</Pre>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Field({
  label,
  value,
  onChange,
  secret = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm text-mist">
      {label}
      <input
        className={inputClass}
        type={secret ? 'password' : 'text'}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
