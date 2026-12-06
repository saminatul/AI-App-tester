import { createHash } from 'node:crypto';
import type { Finding } from './types';

export function normaliseLocation(location: string): string {
  try {
    const url = new URL(location);
    return `${url.pathname.replace(/\/$/, '') || '/'}`.toLowerCase();
  } catch {
    return location.split('?')[0].replace(/\/$/, '').toLowerCase() || location.toLowerCase();
  }
}

export function fingerprintOf(input: { category: string; location: string; title: string }): string {
  const title = input.title
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
  const raw = `${input.category}|${normaliseLocation(input.location)}|${title}`;
  return createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

const SEVERITY_RANK = { low: 1, medium: 2, high: 3, critical: 4 } as const;

function rank(finding: Finding): number {
  const severity = SEVERITY_RANK[finding.severity];
  const typeBoost = finding.type === 'bug' ? 10 : 0;
  const verified = finding.verified ? 2 : 0;
  return severity + typeBoost + verified;
}

/** Same fingerprint on one run collapses to the strongest copy. */
export function dedupeFindings(findings: Finding[]): Finding[] {
  const map = new Map<string, Finding>();
  for (const finding of findings) {
    const existing = map.get(finding.fingerprint);
    if (!existing || rank(finding) > rank(existing)) map.set(finding.fingerprint, finding);
  }
  return [...map.values()];
}

export function assignFindingIds(findings: Finding[]): Finding[] {
  const sorted = [...findings].sort((a, b) => rank(b) - rank(a) || a.title.localeCompare(b.title));
  return sorted.map((finding, index) => ({
    ...finding,
    id: `F-${String(index + 1).padStart(3, '0')}`,
  }));
}
