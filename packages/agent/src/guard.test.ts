import { pageReviewSchema } from '@ai-tester/shared';
import { describe, expect, it } from 'vitest';
import { acceptAiFinding, formFieldNames } from './guard';

const base = {
  type: 'bug' as const,
  category: 'auth' as const,
  severity: 'high' as const,
  title: 'Account page shows another customer',
  plainEnglish: 'A logged-out visitor can read a customer address.',
  expected: 'Login required.',
  actual: 'Address shown.',
  suggestedFix: 'Require a session.',
};

describe('AI evidence guard', () => {
  const page = 'My account\nMaya Vale\n12   Rose Lane, Bristol\nOrders';

  it('keeps a finding whose quote is on the page (whitespace and case tolerant)', () => {
    const finding = acceptAiFinding({ ...base, evidenceQuote: '12 rose lane, Bristol' }, page, 'http://shop/account', ['Open it.']);
    expect(finding).not.toBeNull();
    expect(finding?.source).toBe('ai');
    expect(finding?.verified).toBe(true);
  });

  it('drops a finding whose quote was invented', () => {
    expect(acceptAiFinding({ ...base, evidenceQuote: 'Credit card 4242 4242' }, page, 'http://shop/account', [])).toBeNull();
  });

  it('never lets AI judgement alone mark something critical', () => {
    const finding = acceptAiFinding({ ...base, severity: 'critical', evidenceQuote: 'Maya Vale' }, page, 'http://shop/account', []);
    expect(finding?.severity).toBe('high');
  });

  it('rejects a model reply that does not match the schema', () => {
    expect(pageReviewSchema.safeParse({ verdict: 'maybe', summary: 'x' }).success).toBe(false);
    expect(pageReviewSchema.safeParse({ verdict: 'fine', summary: 'Looks right.' }).success).toBe(true);
  });
});

describe('formFieldNames', () => {
  it('lists fields Claude may fill and skips hidden, password and submit', () => {
    const html = '<form><input name="address"><input type="hidden" name="_csrf"><input type="password" name="pw"><textarea name="note"></textarea><button type="submit">Go</button></form>';
    expect(formFieldNames(html)).toEqual(['address', 'note']);
  });
});
