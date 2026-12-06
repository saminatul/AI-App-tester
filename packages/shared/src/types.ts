export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FINDING_TYPES = ['bug', 'improvement'] as const;
export type FindingType = (typeof FINDING_TYPES)[number];

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

export const FINDING_STATUSES = ['new', 'confirmed', 'dismissed', 'not_a_bug'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export const CATEGORIES = [
  'functional',
  'reliability',
  'performance',
  'auth',
  'api',
  'session',
  'accessibility',
  'ux',
] as const;
export type Category = (typeof CATEGORIES)[number];

export type TestCaseType =
  | 'functional'
  | 'negative'
  | 'boundary'
  | 'security'
  | 'accessibility'
  | 'api';

export type TestStatus = 'pass' | 'fail' | 'blocked' | 'not_run';

/** How to repeat a finding. HTTP checks are run twice; axe checks quote the rule id. */
export interface FindingCheck {
  url: string;
  method: 'GET' | 'POST';
  statusClass?: '2xx' | '4xx' | '5xx';
  bodyIncludes?: string;
  cookieProblem?: 'httponly' | 'secure' | 'samesite' | 'csrf' | 'cors';
  axeRule?: string;
  /** Repeat the call with no cookie, or with a deliberately invalid bearer token. */
  auth?: 'none' | 'invalid_token';
  /** Re-open the page and listen for the same uncaught exception. */
  pageError?: boolean;
  /** Repeat the request and require it to take at least this long. */
  minDurationMs?: number;
}

export interface FindingEvidence {
  screenshot?: string;
  consoleExcerpt?: string;
  networkExcerpt?: string;
  requestResponse?: string;
}

export interface Finding {
  id: string;
  fingerprint: string;
  type: FindingType;
  category: Category;
  severity: Severity;
  confidence: Confidence;
  status: FindingStatus;
  title: string;
  /** One sentence a non-engineer can read aloud. */
  plainEnglish: string;
  location: string;
  stepsToReproduce: string[];
  expected: string;
  actual: string;
  evidence: FindingEvidence;
  suggestedFix: string;
  reproSnippet: string;
  owasp: string[];
  wcag?: string;
  verified: boolean;
  check?: FindingCheck;
  /** Who raised it: a deterministic analyzer, or Claude reviewing captured evidence. */
  source?: 'analyzer' | 'ai';
}

export interface TestCase {
  id: string;
  title: string;
  module: string;
  type: TestCaseType;
  priority: 'P1' | 'P2' | 'P3';
  preconditions: string;
  testData: string;
  steps: string[];
  expected: string;
  actual: string;
  status: TestStatus;
  findingIds: string[];
  requirement: string;
}

export interface Coverage {
  pages: { url: string; title: string; status: number; loadMs: number }[];
  flows: string[];
  endpoints: { method: string; url: string; statuses: number[] }[];
  forms: { page: string; action: string; modes: string[] }[];
  roles: string[];
}

export interface ApiScenario {
  name: string;
  expected: string;
  received: number;
  ok: boolean;
  durationMs: number;
  bodySnippet: string;
}

export interface EndpointReport {
  method: string;
  path: string;
  scenarios: ApiScenario[];
  schemaNote: string;
  latencyMs: number[];
}

export interface PageVital {
  url: string;
  loadMs: number;
  ttfbMs: number;
  fcpMs: number | null;
}

export interface SlowRequest {
  url: string;
  method: string;
  durationMs: number;
  status: number;
}

export interface Risk {
  id: string;
  title: string;
  likelihood: number;
  impact: number;
  score: number;
  owner: string;
  mitigation: string;
  findingId: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  status: 'pass' | 'fail' | 'na';
  detail: string;
}

export interface ComparisonItem {
  fingerprint: string;
  title: string;
  severity: Severity;
}

export interface RunComparison {
  previousRunId: string | null;
  previousScore: number | null;
  scoreTrend: { runId: string; finishedAt: string; healthScore: number }[];
  newFindings: ComparisonItem[];
  fixedFindings: ComparisonItem[];
  recurringFindings: ComparisonItem[];
  regressedFindings: ComparisonItem[];
}

export interface RunReport {
  id: string;
  targetUrl: string;
  targetHost: string;
  mode: 'safe' | 'standard';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  healthScore: number;
  scoreFormula: string;
  recommendation: 'ship' | 'ship_with_caution' | 'block';
  recommendationReasons: string[];
  counts: {
    bugs: number;
    improvements: number;
    bySeverity: Record<Severity, number>;
  };
  topRisks: string[];
  findings: Finding[];
  testCases: TestCase[];
  coverage: Coverage;
  notTested: string[];
  endpoints: EndpointReport[];
  performance: { pages: PageVital[]; slowRequests: SlowRequest[] };
  accessibility: { rule: string; impact: string; wcag: string; pages: string[]; count: number }[];
  comparison: RunComparison;
  readiness: ChecklistItem[];
  gatePassed: boolean;
  risks: Risk[];
  ai: AiSummary;
  environment: { browser: string; safeMode: boolean; accounts: string[] };
}

/** One thing the model decided during a run. Shown live and kept in the report. */
export interface AiDecision {
  kind: 'plan' | 'inputs' | 'review' | 'verdict' | 'risks';
  message: string;
  url?: string;
  verdict?: 'bug' | 'improvement' | 'fine';
}

export interface AiSummary {
  used: boolean;
  model?: string;
  tokens: number;
  calls: number;
  note: string;
  decisions: AiDecision[];
}

export type ScanEvent =
  | { type: 'step'; step: number; message: string; url?: string; screenshot?: string }
  | { type: 'log'; message: string }
  | { type: 'ai'; decision: AiDecision }
  | { type: 'finding'; finding: Pick<Finding, 'id' | 'title' | 'severity' | 'type' | 'category'> }
  | { type: 'done'; healthScore: number; recommendation: RunReport['recommendation'] }
  | { type: 'error'; message: string };

export interface Account {
  username: string;
  password: string;
}

export interface CreateRunInput {
  baseUrl: string;
  consent: true;
  mode: 'safe' | 'standard';
  allowlist: string[];
  accountA?: Account;
  accountB?: Account;
  openApiUrl?: string;
  openApiDocument?: string;
  apiAuth?: ApiAuth;
  anthropicApiKey?: string;
}

/** How to authenticate API calls: one header such as Authorization, X-API-Key, Cookie or X-CSRF-Token. */
export interface ApiAuth {
  header: string;
  value: string;
}

export interface PreviousRunSnapshot {
  id: string;
  finishedAt: string;
  healthScore: number;
  findings: { fingerprint: string; title: string; severity: Severity }[];
}

/** Plain observations. Analyzers turn these into findings; they never touch the browser. */
export interface AxeHit {
  id: string;
  impact: string;
  description: string;
  help: string;
  helpUrl: string;
  wcag: string;
  selector: string;
  html: string;
  nodeCount: number;
}

export interface PageEvidence {
  url: string;
  title: string;
  status: number;
  loadMs: number;
  ttfbMs: number;
  fcpMs: number | null;
  text: string;
  links: { href: string; text: string; status?: number }[];
  headers: Record<string, string>;
  setCookies: string[];
  consoleErrors: string[];
  pageErrors: string[];
  forms: { action: string; method: string; html: string; hasPassword: boolean }[];
  buttons: string[];
  axe: AxeHit[];
  /** Image URLs that finished loading with no pixels (404 or corrupt). */
  brokenImages?: string[];
  screenshot?: string;
  loggedInAs?: string;
}

export interface FormExperiment {
  pageUrl: string;
  action: string;
  /** 'ai' means Claude chose the values for this submit. */
  mode: 'empty' | 'special' | 'long' | 'ai';
  /** What the inputs were meant to probe, when Claude chose them. */
  intent?: string;
  httpStatus: number;
  bodyText: string;
  invalidFieldCount: number;
  alertCount: number;
  hasCsrfField: boolean;
  screenshot?: string;
  /** True when a second submit produced the same failure. */
  reproduced?: boolean;
}

export interface ApiProbe {
  method: string;
  url: string;
  scenario: 'anonymous' | 'invalid_token' | 'expired_token' | 'authenticated' | 'custom_auth' | 'captured';
  status: number;
  durationMs: number;
  bodySnippet: string;
  responseHeaders: Record<string, string>;
  sensitive: boolean;
}

export interface IdorProbe {
  url: string;
  accountA: string;
  accountB: string;
  statusAsB: number;
  bodySnippet: string;
  leaked: boolean;
}

export interface EvidenceBundle {
  baseUrl: string;
  pages: PageEvidence[];
  forms: FormExperiment[];
  apiProbes: ApiProbe[];
  idor: IdorProbe[];
  flows: string[];
  skipped: string[];
  roles: string[];
  refreshBack: { url: string; status: number; pageError?: string }[];
  rateLimit: { url: string; statuses: number[] } | null;
}
