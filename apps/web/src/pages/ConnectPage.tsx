import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createRun, fetchHealth, fetchRuns } from '../api';
import { Card, recommendationLabel, recommendationTone, SparkIcon } from '../components/ui';

const demoUrl = import.meta.env.VITE_DEMO_APP_URL || 'http://localhost:3001';

const presets = [{ label: 'Demo shop', url: demoUrl }];

const authHeaders = ['Authorization', 'X-API-Key', 'Cookie', 'X-CSRF-Token'];

/** Uploaded OpenAPI files are sent as text; keep them small enough for the API body limit. */
const MAX_SPEC_BYTES = 500_000;

const fieldClass =
  'mt-1 w-full rounded-md border border-line px-3 py-2.5 text-sm placeholder:text-mist/70 focus:border-brand focus:outline-none';

export function ConnectPage() {
  const navigate = useNavigate();
  const runs = useQuery({ queryKey: ['runs'], queryFn: fetchRuns });
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, retry: false });
  const [baseUrl, setBaseUrl] = useState(demoUrl);
  const [consent, setConsent] = useState(false);
  const [mode, setMode] = useState<'safe' | 'standard'>('safe');
  const [allowlist, setAllowlist] = useState('');
  const [openApiUrl, setOpenApiUrl] = useState('');
  const [spec, setSpec] = useState<{ name: string; text: string } | null>(null);
  const [specError, setSpecError] = useState('');
  const [authHeader, setAuthHeader] = useState('Authorization');
  const [authValue, setAuthValue] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [accountA, setAccountA] = useState({ username: 'maya@vale.test', password: 'password123' });
  const [accountB, setAccountB] = useState({ username: 'leo@vale.test', password: 'password123' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const created = await createRun({
        baseUrl,
        consent: true,
        mode,
        allowlist: allowlist
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        accountA,
        accountB,
        openApiUrl,
        openApiDocument: spec?.text,
        apiAuth: authValue.trim() ? { header: authHeader.trim(), value: authValue } : undefined,
        anthropicApiKey: apiKey || undefined,
      });
      navigate(`/runs/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check the address starts with http:// or https://, then try again.');
      setBusy(false);
    }
  }

  function onSpecFile(event: ChangeEvent<HTMLInputElement>) {
    setSpecError('');
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_SPEC_BYTES) {
      setSpecError('That file is over 500 KB. Use the link field instead.');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      try {
        JSON.parse(text);
        setSpec({ name: file.name, text });
      } catch {
        setSpecError('That file is not valid JSON. Export the OpenAPI document as JSON and try again.');
      }
    };
    reader.onerror = () => setSpecError('The file could not be read.');
    reader.readAsText(file);
  }

  function clearSpec() {
    setSpec(null);
    setSpecError('');
    if (fileInput.current) fileInput.current.value = '';
  }

  const aiOn = health.data?.aiConfigured || Boolean(apiKey.trim());

  return (
    <main className="mx-auto grid max-w-[1280px] gap-6 px-4 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <form onSubmit={onSubmit} className="min-w-0 space-y-4">
        <Card className="overflow-hidden">
          <div className="border-b border-line bg-gradient-to-br from-brand/10 via-card to-card px-5 py-7 sm:px-8 sm:py-9">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">AI QA for small teams</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-[40px] sm:leading-[1.1]">Test a running app</h1>
            <p className="mt-2 max-w-xl text-base text-mist sm:text-lg">
              Paste the address. A real browser explores it, Claude decides what to try, and you get a score, a ship-or-block decision, and tickets with proof.
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="app-url" className="text-sm font-semibold text-ink">
                  App URL
                </label>
                <input
                  id="app-url"
                  type="url"
                  required
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="https://your-app.example"
                  className="mt-1 h-14 w-full rounded-lg border border-line px-4 font-mono text-[15px] shadow-card focus:border-brand focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!consent || busy}
                aria-describedby="start-hint"
                className="h-14 shrink-0 rounded-lg bg-brand px-7 text-base font-semibold text-white shadow-card hover:bg-brand-dark disabled:cursor-not-allowed disabled:bg-line disabled:text-mist disabled:shadow-none"
              >
                {busy ? 'Starting…' : 'Start test'}
              </button>
            </div>
            <p id="start-hint" className={`mt-2 text-sm ${consent ? 'text-accent' : 'text-mist'}`}>
              {consent ? 'Ready. Press Start test.' : 'Tick “I own or am authorized to test this app” to enable Start test.'}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Example addresses">
              <span className="text-xs font-semibold uppercase tracking-wide text-mist">Try</span>
              {presets.map((preset) => {
                const selected = baseUrl === preset.url;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setBaseUrl(preset.url)}
                    className={`rounded-full border px-3 py-1 text-sm font-medium ${
                      selected ? 'border-brand bg-brand/10 text-accent' : 'border-line bg-card text-ink hover:bg-sunk'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-5 px-5 py-6 sm:px-8">
            <fieldset>
              <legend className="text-sm font-semibold text-ink">How careful should the test be?</legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <ModeCard
                  name="mode"
                  value="safe"
                  selected={mode === 'safe'}
                  onSelect={() => setMode('safe')}
                  title="Safe"
                  badge="Recommended"
                  body="Skips delete, pay, and anything that changes or removes data."
                />
                <ModeCard
                  name="mode"
                  value="standard"
                  selected={mode === 'standard'}
                  onSelect={() => setMode('standard')}
                  title="Standard"
                  body="Same safety rules. Looks through more pages."
                />
              </div>
            </fieldset>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3.5 text-sm ${
                consent ? 'border-brand bg-brand/5' : 'border-line bg-card'
              }`}
            >
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[#1f6b4a]"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                <span className="font-semibold">I own or am authorized to test this app.</span>
                <span className="mt-0.5 block text-mist">Checks are passive. Nothing is exploited, deleted, or paid for.</span>
              </span>
            </label>
          </div>
        </Card>

        <Disclosure title="Test with logins" hint="Two users let it check private pages and whether one person can see another’s data.">
          <div className="grid gap-4 md:grid-cols-2">
            <AccountFields legend="First user" emailId="account-a-email" passwordId="account-a-password" account={accountA} onChange={setAccountA} />
            <AccountFields legend="Second user" emailId="account-b-email" passwordId="account-b-password" account={accountB} onChange={setAccountB} />
          </div>
        </Disclosure>

        <Disclosure title="Advanced" hint="API description, API login header, other allowed sites, and an Anthropic key.">
          <div className="space-y-5">
            <div>
              <p className="text-sm font-semibold">API description (OpenAPI / Swagger)</p>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor="openapi-url" className="text-sm text-mist">
                    Link
                  </label>
                  <input
                    id="openapi-url"
                    className={fieldClass}
                    value={openApiUrl}
                    onChange={(event) => setOpenApiUrl(event.target.value)}
                    placeholder="https://example.com/openapi.json"
                  />
                </div>
                <div>
                  <span className="text-sm text-mist">Or upload a JSON file</span>
                  <div className="mt-1 flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center rounded-md border border-line bg-card px-3 py-2.5 text-sm font-medium hover:bg-sunk">
                      Choose file
                      <input ref={fileInput} type="file" accept=".json,application/json" onChange={onSpecFile} className="sr-only" />
                    </label>
                    {spec ? (
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <span className="truncate font-mono text-xs">{spec.name}</span>
                        <button type="button" onClick={clearSpec} className="rounded px-1.5 text-xs font-semibold text-clay hover:bg-sunk">
                          Remove
                        </button>
                      </span>
                    ) : (
                      <span className="text-sm text-mist">No file</span>
                    )}
                  </div>
                  {specError && <p className="mt-1 text-sm text-clay">{specError}</p>}
                </div>
              </div>
              <p className="mt-1 text-sm text-mist">Optional. If both are blank, the tester looks for /openapi.json on the site.</p>
            </div>

            <div>
              <p className="text-sm font-semibold">API authentication</p>
              <div className="mt-2 grid gap-3 md:grid-cols-[14rem_minmax(0,1fr)]">
                <div>
                  <label htmlFor="auth-header" className="text-sm text-mist">
                    Header
                  </label>
                  <input
                    id="auth-header"
                    list="auth-header-options"
                    className={fieldClass}
                    value={authHeader}
                    onChange={(event) => setAuthHeader(event.target.value)}
                  />
                  <datalist id="auth-header-options">
                    {authHeaders.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="auth-value" className="text-sm text-mist">
                    Value
                  </label>
                  <input
                    id="auth-value"
                    type="password"
                    autoComplete="off"
                    className={fieldClass}
                    value={authValue}
                    onChange={(event) => setAuthValue(event.target.value)}
                    placeholder={authHeader.toLowerCase() === 'authorization' ? 'Bearer eyJ…' : 'value'}
                  />
                </div>
              </div>
              <p className="mt-1 text-sm text-mist">Optional. Sent only on API checks for this run, redacted in evidence, never stored.</p>
            </div>

            <div>
              <label htmlFor="extra-hosts" className="text-sm font-semibold">
                Other sites this test may visit
              </label>
              <input
                id="extra-hosts"
                className={fieldClass}
                value={allowlist}
                onChange={(event) => setAllowlist(event.target.value)}
                placeholder="cdn.example.com, auth.example.com"
              />
              <p className="mt-1 text-sm text-mist">Optional. Separate with commas. Links to any other site are skipped.</p>
            </div>

            <div>
              <label htmlFor="anthropic-key" className="text-sm font-semibold">
                Anthropic API key
              </label>
              <input
                id="anthropic-key"
                className={fieldClass}
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="sk-ant-..."
              />
              <p className="mt-1 text-sm text-mist">
                Optional if the server already has one. Used for this run only and not saved. With a key, Claude chooses what to try, picks edge-case inputs, and judges each result.
              </p>
            </div>
          </div>
        </Disclosure>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
            <p className="font-semibold">The test did not start.</p>
            <p className="mt-1">{error}</p>
          </div>
        )}
      </form>

      <aside className="space-y-4 lg:sticky lg:top-24">
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">AI status</h2>
            {health.isLoading ? (
              <span className="text-xs text-mist">Checking…</span>
            ) : health.isError ? (
              <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">API offline</span>
            ) : aiOn ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-xs font-semibold text-white">
                <SparkIcon className="h-3 w-3" />
                AI on
              </span>
            ) : (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">AI off</span>
            )}
          </div>
          <p className="mt-2 text-sm text-mist">
            {health.isError
              ? 'The tester API is not answering. Start it with make up, then refresh.'
              : aiOn
                ? health.data?.aiConfigured
                  ? 'Using the server key. Claude will plan steps, choose inputs, and judge results.'
                  : 'Using the key you pasted, for this run only.'
                : 'Add a key in Advanced or in .env. Without one, rule-based checks still run.'}
          </p>
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold">How it works</h2>
          <ol className="mt-3 space-y-3">
            {[
              ['Connect', 'Paste a URL. Add logins to check private pages.'],
              ['Explore', 'Claude picks what to try. A real browser does it and keeps proof.'],
              ['Decide', 'A score, ship / caution / block, and tickets a developer can act on.'],
            ].map(([title, body], index) => (
              <li key={title} className="flex gap-3">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand text-xs font-bold text-white">{index + 1}</span>
                <span className="text-sm text-mist">
                  <span className="font-semibold text-ink">{title}.</span> {body}
                </span>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold">Recent runs</h2>
          <ul className="mt-2 divide-y divide-line">
            {(runs.data ?? []).length === 0 && <li className="py-2 text-sm text-mist">No tests yet. Paste a URL to run the first one.</li>}
            {(runs.data ?? []).slice(0, 8).map((run) => {
              const tone = recommendationTone(run.recommendation);
              return (
                <li key={run.id}>
                  <Link to={`/runs/${run.id}`} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 hover:bg-sunk">
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-sm font-bold tabular-nums ${
                        run.healthScore === null ? 'bg-sunk text-mist' : tone.chip
                      }`}
                    >
                      {run.healthScore ?? '…'}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-mono text-xs text-ink">{run.targetUrl}</span>
                      <span className="text-xs text-mist">
                        {run.status === 'complete' ? recommendationLabel(run.recommendation) : statusLabel(run.status)} ·{' '}
                        {new Date(run.startedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </aside>
    </main>
  );
}

function statusLabel(status: string): string {
  if (status === 'complete') return 'Done';
  if (status === 'running') return 'In progress';
  if (status === 'failed') return 'Failed';
  return status;
}

function Disclosure({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <details className="group rounded-card border border-line bg-card shadow-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:px-8">
        <span>
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-sm text-mist">{hint}</span>
        </span>
        <span aria-hidden="true" className="text-mist transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="border-t border-line px-5 py-5 sm:px-8">{children}</div>
    </details>
  );
}

function ModeCard({
  name,
  value,
  selected,
  onSelect,
  title,
  badge,
  body,
}: {
  name: string;
  value: string;
  selected: boolean;
  onSelect: () => void;
  title: string;
  badge?: string;
  body: string;
}) {
  return (
    <label
      className={`block cursor-pointer rounded-lg border px-4 py-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand ${
        selected ? 'border-brand bg-brand/5 ring-1 ring-brand' : 'border-line bg-card hover:bg-sunk'
      }`}
    >
      <input type="radio" name={name} value={value} checked={selected} onChange={onSelect} className="sr-only" />
      <span className="flex items-center gap-2 text-sm font-semibold">
        {title}
        {badge && <span className="rounded bg-brand px-1.5 py-0.5 text-[11px] font-semibold text-white">{badge}</span>}
      </span>
      <span className="mt-1 block text-sm text-mist">{body}</span>
    </label>
  );
}

function AccountFields({
  legend,
  emailId,
  passwordId,
  account,
  onChange,
}: {
  legend: string;
  emailId: string;
  passwordId: string;
  account: { username: string; password: string };
  onChange: (next: { username: string; password: string }) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-semibold">{legend}</legend>
      <label htmlFor={emailId} className="mt-2 block text-sm text-mist">
        Email
      </label>
      <input
        id={emailId}
        className={fieldClass}
        autoComplete="off"
        value={account.username}
        onChange={(event) => onChange({ ...account, username: event.target.value })}
      />
      <label htmlFor={passwordId} className="mt-2 block text-sm text-mist">
        Password
      </label>
      <input
        id={passwordId}
        type="password"
        autoComplete="off"
        className={fieldClass}
        value={account.password}
        onChange={(event) => onChange({ ...account, password: event.target.value })}
      />
    </fieldset>
  );
}
