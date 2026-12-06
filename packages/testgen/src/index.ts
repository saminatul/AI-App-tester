import type { Coverage, Finding, TestCase, TestCaseType } from '@ai-tester/shared';

export function reproSnippet(finding: Pick<Finding, 'id' | 'title' | 'location' | 'category' | 'expected'>, baseUrl: string): string {
  const target = finding.location.startsWith('http') ? finding.location : new URL(finding.location, baseUrl).toString();
  const title = finding.title.replace(/'/g, "\\'");
  if (finding.category === 'accessibility') {
    return `import { test, expect } from '@playwright/test';

test('${finding.id} ${title}', async ({ page }) => {
  await page.goto('${target}');
  // Generated from an axe finding. Assert the specific element once you add a selector.
  await expect(page.locator('body')).toBeVisible();
});
`;
  }
  return `import { test, expect } from '@playwright/test';

test('${finding.id} ${title}', async ({ page }) => {
  const response = await page.request.get('${target}');
  expect(response.status(), ${JSON.stringify(finding.expected)}).toBeLessThan(400);
});
`;
}

export function playwrightConfig(): string {
  return `import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  use: { headless: true },
});
`;
}

function caseType(finding: Finding): TestCaseType {
  if (finding.category === 'accessibility') return 'accessibility';
  if (finding.category === 'api') return 'api';
  if (finding.category === 'auth' || finding.category === 'session') return 'security';
  if (/long|boundary|character/i.test(finding.title)) return 'boundary';
  if (finding.category === 'reliability') return 'negative';
  return 'functional';
}

function priority(finding: Finding): TestCase['priority'] {
  if (finding.severity === 'critical' || finding.severity === 'high') return 'P1';
  if (finding.severity === 'medium') return 'P2';
  return 'P3';
}

function moduleOf(location: string): string {
  try {
    const parts = new URL(location).pathname.split('/').filter(Boolean);
    return parts[0] || 'home';
  } catch {
    return 'app';
  }
}

/** One test case per finding, plus a passing smoke case for each healthy page. */
export function generateTestCases(findings: Finding[], coverage: Coverage): TestCase[] {
  const cases: TestCase[] = findings.map((finding) => ({
    id: '',
    title: finding.title,
    module: moduleOf(finding.location),
    type: caseType(finding),
    priority: priority(finding),
    preconditions: coverage.roles.length > 0 ? `Accounts used: ${coverage.roles.join(', ')}` : 'Anonymous visitor',
    testData: finding.evidence.requestResponse || finding.evidence.networkExcerpt || 'See finding evidence',
    steps: finding.stepsToReproduce,
    expected: finding.expected,
    actual: finding.actual,
    status: finding.verified ? 'fail' : 'blocked',
    findingIds: [finding.id],
    requirement: finding.location,
  }));

  const failingLocations = new Set(findings.map((finding) => {
    try {
      return new URL(finding.location).pathname;
    } catch {
      return finding.location;
    }
  }));

  for (const page of coverage.pages) {
    let pathname = page.url;
    try {
      pathname = new URL(page.url).pathname;
    } catch {
      /* keep raw */
    }
    if ([...failingLocations].some((location) => location === pathname || location === page.url)) continue;
    if (page.status >= 400) continue;
    cases.push({
      id: '',
      title: `Smoke: ${page.title || pathname} loads`,
      module: moduleOf(page.url),
      type: 'functional',
      priority: 'P2',
      preconditions: 'Anonymous or the session used during the crawl',
      testData: page.url,
      steps: [`Open ${page.url}.`],
      expected: 'The page returns HTTP 2xx and shows a title.',
      actual: `HTTP ${page.status}, title “${page.title}”.`,
      status: 'pass',
      findingIds: [],
      requirement: page.url,
    });
  }

  return cases.map((testCase, index) => ({
    ...testCase,
    id: `TC-${String(index + 1).padStart(3, '0')}`,
  }));
}

export function postmanCollection(baseUrl: string, testCases: TestCase[]): Record<string, unknown> {
  const items = testCases
    .filter((testCase) => testCase.type === 'api' || testCase.type === 'security')
    .map((testCase) => ({
      name: `${testCase.id} ${testCase.title}`,
      request: {
        method: 'GET',
        header: [],
        url: testCase.requirement.startsWith('http') ? testCase.requirement : baseUrl,
        description: `${testCase.expected}\n\nActual: ${testCase.actual}`,
      },
    }));
  return {
    info: {
      name: 'AI App Tester — generated API checks',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: items,
  };
}
