import { z } from 'zod';

const accountSchema = z.object({
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(200),
});

const optionalAccount = z
  .object({
    username: z.string().optional().default(''),
    password: z.string().optional().default(''),
  })
  .optional()
  .transform((value) => {
    if (!value?.username || !value.password) return undefined;
    return { username: value.username, password: value.password };
  });

/** Every run starts from this payload. Consent is a hard gate, not a hint. */
export const createRunSchema = z.object({
  baseUrl: z.string().url(),
  consent: z.literal(true, {
    errorMap: () => ({ message: 'Confirm you are allowed to test this app.' }),
  }),
  mode: z.enum(['safe', 'standard']).default('safe'),
  allowlist: z.array(z.string().min(1).max(200)).max(20).default([]),
  accountA: optionalAccount,
  accountB: optionalAccount,
  openApiUrl: z
    .string()
    .url()
    .optional()
    .or(z.literal(''))
    .transform((value) => value || undefined),
  /** Pasted or uploaded OpenAPI/Swagger JSON, used when there is no URL to fetch it from. */
  openApiDocument: z
    .string()
    .max(500_000)
    .optional()
    .transform((value) => (value?.trim() ? value : undefined)),
  /** One auth header for API checks, e.g. Authorization: Bearer … or X-API-Key: … */
  apiAuth: z
    .object({
      header: z.string().max(80).optional().default(''),
      value: z.string().max(4000).optional().default(''),
    })
    .optional()
    .transform((value) => {
      const header = value?.header.trim();
      const secret = value?.value.trim();
      if (!header || !secret) return undefined;
      if (!/^[A-Za-z0-9-]+$/.test(header)) return undefined;
      return { header, value: secret };
    }),
  anthropicApiKey: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
});

export const findingStatusSchema = z.object({
  status: z.enum(['new', 'confirmed', 'dismissed', 'not_a_bug']),
});

export const decisionSchema = z.object({
  actionIndex: z.number().int().min(0),
  reason: z.string().min(1).max(400),
});

const aiFindingSchema = z.object({
  type: z.enum(['bug', 'improvement']),
  category: z.enum(['functional', 'reliability', 'performance', 'auth', 'api', 'session', 'accessibility', 'ux']),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
  title: z.string().min(4).max(140),
  plainEnglish: z.string().min(8).max(280),
  expected: z.string().min(1).max(300),
  actual: z.string().min(1).max(300),
  suggestedFix: z.string().min(1).max(300),
  evidenceQuote: z.string().min(4).max(400),
});

/** Claude's look at one page: a verdict plus findings that must quote the captured page. */
export const pageReviewSchema = z.object({
  verdict: z.enum(['bug', 'improvement', 'fine']),
  summary: z.string().min(1).max(300),
  findings: z.array(aiFindingSchema).max(3).default([]),
});

/** Inputs Claude wants to try in one form. Keys are field names from the form HTML. */
export const formPlanSchema = z.object({
  cases: z
    .array(
      z.object({
        intent: z.string().min(3).max(200),
        values: z.record(z.string(), z.string().max(3000)),
      }),
    )
    .min(1)
    .max(2),
});

/** Claude's judgement of what happened after one form submit. */
export const formVerdictSchema = z.object({
  verdict: z.enum(['bug', 'improvement', 'fine']),
  summary: z.string().min(1).max(300),
  finding: aiFindingSchema.nullable().optional(),
});

export const judgementSchema = z.object({
  risks: z.array(z.string().min(8).max(280)).min(1).max(3),
  extraFindings: z
    .array(
      z.object({
        type: z.enum(['bug', 'improvement']),
        category: z.enum([
          'functional',
          'reliability',
          'performance',
          'auth',
          'api',
          'session',
          'accessibility',
          'ux',
        ]),
        severity: z.enum(['critical', 'high', 'medium', 'low']),
        title: z.string().min(4).max(140),
        plainEnglish: z.string().min(8).max(280),
        location: z.string().min(1).max(300),
        expected: z.string().min(1).max(300),
        actual: z.string().min(1).max(300),
        suggestedFix: z.string().min(1).max(300),
        evidenceQuote: z.string().min(8).max(400),
      }),
    )
    .max(3)
    .default([]),
});

export const ticketRequestSchema = z.object({
  provider: z.enum(['github', 'jira', 'markdown']),
  findingIds: z.array(z.string()).min(1),
  dryRun: z.boolean().default(true),
  github: z
    .object({
      repo: z.string().min(3),
      token: z.string().min(1),
    })
    .optional(),
  jira: z
    .object({
      baseUrl: z.string().url(),
      email: z.string().email(),
      token: z.string().min(1),
      projectKey: z.string().min(1).max(12),
    })
    .optional(),
});

export const confluenceRequestSchema = z.object({
  dryRun: z.boolean().default(true),
  baseUrl: z.string().url().optional(),
  email: z.string().email().optional(),
  token: z.string().optional(),
  spaceKey: z.string().min(1).max(20).optional(),
});

export { accountSchema };
