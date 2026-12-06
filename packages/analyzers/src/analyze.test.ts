import { describe, expect, it } from 'vitest';
import type { EvidenceBundle } from '@ai-tester/shared';
import { analyze, parseCookie } from './index';

function bundle(partial: Partial<EvidenceBundle>): EvidenceBundle {
  return {
    baseUrl: 'http://app.test',
    pages: [],
    forms: [],
    apiProbes: [],
    idor: [],
    flows: [],
    skipped: [],
    roles: [],
    refreshBack: [],
    rateLimit: null,
    ...partial,
  };
}

describe('analyzers', () => {
  it('flags an admin page shown to an anonymous visitor', () => {
    const { findings } = analyze(
      bundle({
        pages: [
          {
            url: 'http://app.test/admin',
            title: 'Admin',
            status: 200,
            loadMs: 100,
            ttfbMs: 20,
            fcpMs: 40,
            text: 'Users alice@fieldnotes.test bob@fieldnotes.test',
            links: [],
            headers: {},
            setCookies: [],
            consoleErrors: [],
            pageErrors: [],
            forms: [],
            buttons: ['Delete all users'],
            axe: [],
          },
        ],
      }),
    );
    expect(findings.some((f) => f.category === 'auth' && f.type === 'bug')).toBe(true);
  });

  it('flags a cookie with no HttpOnly flag', () => {
    const parsed = parseCookie('session=abc; Path=/');
    expect(parsed.httpOnly).toBe(false);
    const { findings } = analyze(
      bundle({
        pages: [
          {
            url: 'http://app.test/',
            title: 'Home',
            status: 200,
            loadMs: 80,
            ttfbMs: 10,
            fcpMs: 20,
            text: 'Welcome',
            links: [],
            headers: {},
            setCookies: ['session=abc; Path=/'],
            consoleErrors: [],
            pageErrors: [],
            forms: [],
            buttons: [],
            axe: [],
          },
        ],
      }),
    );
    expect(findings.some((f) => /HttpOnly/.test(f.title))).toBe(true);
  });

  it('keeps bugs and improvements distinct', () => {
    const { findings } = analyze(
      bundle({
        forms: [
          {
            pageUrl: 'http://app.test/notes/new',
            action: 'http://app.test/notes',
            mode: 'empty',
            httpStatus: 200,
            bodyText: 'Save note',
            invalidFieldCount: 0,
            alertCount: 0,
            hasCsrfField: true,
          },
        ],
      }),
    );
    const ux = findings.find((f) => f.category === 'ux');
    expect(ux?.type).toBe('improvement');
  });
});
