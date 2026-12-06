import { redact, type Finding } from '@ai-tester/shared';

/**
 * The hallucination guard: an AI finding is kept only if its quote appears,
 * word for word, in the text we captured. Otherwise it is dropped.
 */
export function acceptAiFinding(
  item: {
    type: Finding['type'];
    category: Finding['category'];
    severity: Finding['severity'];
    title: string;
    plainEnglish: string;
    expected: string;
    actual: string;
    suggestedFix: string;
    evidenceQuote: string;
  },
  capturedText: string,
  location: string,
  steps: string[],
  screenshot?: string,
): Finding | null {
  const squash = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
  if (item.evidenceQuote.trim().length < 4 || !squash(capturedText).includes(squash(item.evidenceQuote))) return null;
  return {
    id: '',
    fingerprint: '',
    type: item.type,
    category: item.category,
    // AI judgement alone never blocks a release; critical needs a rule-based check.
    severity: item.severity === 'critical' ? 'high' : item.severity,
    confidence: 'medium',
    status: 'new',
    title: item.title,
    plainEnglish: item.plainEnglish,
    location,
    stepsToReproduce: steps,
    expected: item.expected,
    actual: item.actual,
    evidence: { screenshot, requestResponse: `Quoted from the page: “${redact(item.evidenceQuote)}”` },
    suggestedFix: item.suggestedFix,
    reproSnippet: '',
    owasp: [],
    verified: true,
    source: 'ai',
  };
}

export function formFieldNames(html: string): string[] {
  const names = new Set<string>();
  for (const match of html.matchAll(/<(input|textarea|select)\b[^>]*>/gi)) {
    const tag = match[0];
    const name = tag.match(/\bname=["']([^"']+)["']/i)?.[1];
    const type = tag.match(/\btype=["']([^"']+)["']/i)?.[1]?.toLowerCase() ?? '';
    if (!name || ['hidden', 'submit', 'button', 'password', 'file', 'checkbox', 'radio'].includes(type)) continue;
    names.add(name);
  }
  return [...names].slice(0, 12);
}
