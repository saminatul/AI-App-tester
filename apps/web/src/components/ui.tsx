import type { ReactNode } from 'react';
import type { AiDecision, Finding, RunReport } from '@ai-tester/shared';

/** Small shared building blocks so every report section looks the same. */

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card border border-line bg-card shadow-card ${className}`}>{children}</div>;
}

export function SectionTitle({ title, lead, action }: { title: string; lead?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-2xl font-bold tracking-tight sm:text-[28px]">{title}</h2>
        {lead && <p className="mt-1 max-w-2xl text-mist">{lead}</p>}
      </div>
      {action}
    </div>
  );
}

const chipBase = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold';

const severityTone: Record<Finding['severity'], string> = {
  critical: 'bg-red-700 text-white dark:bg-red-600',
  high: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  medium: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  low: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
};

export function SeverityChip({ severity }: { severity: Finding['severity'] }) {
  return <span className={`${chipBase} capitalize ${severityTone[severity]}`}>{severity}</span>;
}

export function TypeChip({ type }: { type: Finding['type'] }) {
  return type === 'bug' ? (
    <span className={`${chipBase} border border-red-200 text-red-800 dark:border-red-900 dark:text-red-200`}>Bug</span>
  ) : (
    <span className={`${chipBase} border border-sky-200 text-sky-800 dark:border-sky-900 dark:text-sky-200`}>Improvement</span>
  );
}

export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'warn' | 'bad' | 'good' }) {
  const tones = {
    neutral: 'bg-sunk text-mist',
    brand: 'bg-brand/10 text-accent',
    warn: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
    bad: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
    good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  } as const;
  return <span className={`${chipBase} ${tones[tone]}`}>{children}</span>;
}

export const verdictTone: Record<NonNullable<AiDecision['verdict']>, 'bad' | 'warn' | 'good'> = {
  bug: 'bad',
  improvement: 'warn',
  fine: 'good',
};

const kindLabel: Record<AiDecision['kind'], string> = {
  plan: 'Chose next step',
  inputs: 'Picked test inputs',
  review: 'Reviewed page',
  verdict: 'Judged result',
  risks: 'Wrote risks',
};

/** One line of the model's reasoning, used live and in the summary. */
export function AiDecisionRow({ decision, compact = false }: { decision: AiDecision; compact?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-brand px-1.5 text-[11px] font-bold uppercase tracking-wide text-white">
        <SparkIcon className="h-3 w-3" />
        Claude
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-mist">
          {kindLabel[decision.kind]}
          {decision.verdict && <Chip tone={verdictTone[decision.verdict]}>{decision.verdict}</Chip>}
          {decision.url && !compact && <span className="truncate font-mono normal-case tracking-normal">{pathOf(decision.url)}</span>}
        </p>
        <p className="mt-0.5 text-sm leading-snug text-ink">{decision.message}</p>
      </div>
    </div>
  );
}

export function Table({ headers, rows, mono = [] }: { headers: string[]; rows: ReactNode[][]; mono?: number[] }) {
  return (
    <div className="max-h-[70vh] overflow-auto rounded-card border border-line bg-card shadow-card">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 z-10 bg-sunk">
          <tr>
            {headers.map((header) => (
              <th key={header} className="whitespace-nowrap border-b border-line px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-mist">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className="px-3 py-6 text-center text-mist" colSpan={headers.length}>
                Nothing recorded for this run.
              </td>
            </tr>
          )}
          {rows.map((row, index) => (
            <tr key={index} className="odd:bg-card even:bg-sunk/60">
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={`border-b border-line px-3 py-2 align-top ${mono.includes(cellIndex) ? 'break-all font-mono text-xs' : ''}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StatTile({ label, value, tone }: { label: string; value: ReactNode; tone?: 'bad' | 'warn' | 'good' }) {
  const color = tone === 'bad' ? 'text-clay' : tone === 'warn' ? 'text-gold' : tone === 'good' ? 'text-pine' : 'text-ink';
  return (
    <Card className="px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-mist">{label}</p>
      <p className={`mt-1 text-3xl font-bold tabular-nums tracking-tight ${color}`}>{value}</p>
    </Card>
  );
}

export function recommendationLabel(recommendation: RunReport['recommendation'] | string | null | undefined): string {
  if (recommendation === 'block') return 'Block';
  if (recommendation === 'ship_with_caution') return 'Ship with caution';
  if (recommendation === 'ship') return 'Ship';
  return '—';
}

export function recommendationTone(recommendation: RunReport['recommendation'] | string | null | undefined) {
  if (recommendation === 'block') return { ring: '#b42318', chip: 'bg-red-700 text-white', soft: 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/60 dark:text-red-100' };
  if (recommendation === 'ship') return { ring: '#1f6b4a', chip: 'bg-brand text-white', soft: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100' };
  return { ring: '#b45309', chip: 'bg-amber-600 text-white', soft: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100' };
}

export function pathOf(value: string): string {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`;
  } catch {
    return value;
  }
}

export function Pre({ children }: { children: ReactNode }) {
  return <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#161616] p-3 font-mono text-xs leading-relaxed text-[#f5f6f7]">{children}</pre>;
}

/* Inline icons. Stroke icons inherit currentColor. */
type IconProps = { className?: string };
const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export function SparkIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
      <path d="M12 2l2.2 6.3L20.5 10.5l-6.3 2.2L12 19l-2.2-6.3L3.5 10.5l6.3-2.2z" />
    </svg>
  );
}

export function CheckIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...stroke}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function CrossIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...stroke}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function DashIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...stroke}>
      <path d="M6 12h12" />
    </svg>
  );
}

export function DownloadIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...stroke}>
      <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
    </svg>
  );
}

export function GlobeIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...stroke}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

export function SunIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...stroke}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

export function MoonIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...stroke}>
      <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
    </svg>
  );
}

export function LogoMark({ className = 'h-8 w-8' }: IconProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1f6b4a" />
      <path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24" cy="24" r="3" fill="#bfe7d2" />
    </svg>
  );
}
