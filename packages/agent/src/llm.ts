import Anthropic from '@anthropic-ai/sdk';
import {
  decisionSchema,
  formPlanSchema,
  formVerdictSchema,
  judgementSchema,
  pageReviewSchema,
  redact,
  type AiDecision,
  type AiSummary,
} from '@ai-tester/shared';

/** Anything with Zod's safeParse; avoids a direct zod dependency in this package. */
interface Schema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export interface LlmLimits {
  maxCalls: number;
  maxTokens: number;
}

const SYSTEM = `You are a careful QA tester exploring a web app that its owner has authorised you to test.
You never see the browser directly: the harness shows you captured evidence and runs only the safe actions you pick.
Rules:
- Reply with one JSON object only, no prose, matching the shape you are given.
- Never claim something you cannot point to. Every finding needs evidenceQuote: an exact substring copied from the evidence text you were given.
- A bug is something broken or unsafe. An improvement is something that works but could be clearer, kinder or more robust. Keep them separate.
- Do not report what automatic checks already catch (HTTP status codes, uncaught JS errors, broken links, missing alt text or labels, cookie flags, security headers, CORS, slow requests). Focus on what a human tester would notice: wrong data, data shown to the wrong person, confusing copy, missing feedback, broken logic, leaked internals.
- If nothing is wrong, say "fine". Saying "fine" is better than guessing.`;

/**
 * Claude never touches the browser. It sees captured evidence, picks from actions
 * we already decided are safe, proposes form inputs that Playwright types in, and
 * judges what came back. Every reply is JSON checked with Zod; a finding is kept
 * only if its quote appears verbatim in the evidence. With no key, or once the
 * call/token budget is spent, every method returns null and the rule-based
 * explorer carries on alone.
 */
export function createLlm(apiKey: string | undefined, model: string, limits: LlmLimits) {
  const decisions: AiDecision[] = [];
  const summary: AiSummary = {
    used: false,
    model: apiKey ? model : undefined,
    tokens: 0,
    calls: 0,
    note: apiKey
      ? `Claude (${model}) reviewed pages, chose what to test next, invented form inputs and judged the results. Findings still need captured evidence.`
      : 'AI was off: no Anthropic API key was set, so a rule-based explorer chose the steps. Findings still come from captured evidence.',
    decisions,
  };
  const client = apiKey ? new Anthropic({ apiKey, maxRetries: 1, timeout: 45_000 }) : null;
  let failures = 0;

  function budgetLeft(): boolean {
    return Boolean(client) && summary.calls < limits.maxCalls && summary.tokens < limits.maxTokens && failures < 3;
  }

  /** One request. Thinking is on by default on current models, so max_tokens leaves room for it. */
  async function ask<T>(schema: Schema<T>, content: Anthropic.MessageParam['content']): Promise<T | null> {
    if (!client || !budgetLeft()) return null;
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content }];
    // One retry: if the reply is not valid JSON for the schema, say so and ask again.
    for (let attempt = 0; attempt < 2 && budgetLeft(); attempt += 1) {
      summary.calls += 1;
      try {
        const message = await client.messages.create({
          model,
          max_tokens: 8000,
          system: SYSTEM,
          messages,
          ...effortFor(model),
        } as Anthropic.MessageCreateParamsNonStreaming);
        summary.used = true;
        summary.tokens += (message.usage?.input_tokens ?? 0) + (message.usage?.output_tokens ?? 0);
        if (message.stop_reason === 'refusal') return null;
        const text = message.content
          .filter((block): block is Anthropic.TextBlock => block.type === 'text')
          .map((block) => block.text)
          .join('\n');
        const parsed = schema.safeParse(safeJson(text));
        if (parsed.success) return parsed.data;
        messages.push({ role: 'assistant', content: text || '{}' });
        messages.push({ role: 'user', content: 'That was not valid JSON for the requested shape. Reply again with the JSON object only.' });
      } catch (error) {
        failures += 1;
        summary.note = `Claude could not be reached (${error instanceof Error ? error.message.slice(0, 120) : 'request failed'}). The rule-based explorer continued.`;
        return null;
      }
    }
    return null;
  }

  function record(decision: AiDecision): AiDecision {
    decisions.push(decision);
    return decision;
  }

  return {
    summary,
    record,
    enabled: () => budgetLeft(),

    /** Pick the next safe action. The list is built by the harness; Claude only chooses an index. */
    async choose(actions: string[], context: string): Promise<{ index: number; reason: string } | null> {
      if (actions.length < 2) return null;
      const result = await ask(
        decisionSchema,
        `Pick the single most useful NEXT action for finding bugs. Prefer pages that hold personal data or staff tools, forms not yet tried, and flows a customer depends on.
What we have seen so far:
${context.slice(0, 1500)}

Actions (choose by number, do not invent new ones):
${actions.map((action, index) => `${index}. ${action}`).join('\n')}

Reply: {"actionIndex": number, "reason": "one short sentence a non-engineer understands"}`,
      );
      if (!result || result.actionIndex >= actions.length) return null;
      return { index: result.actionIndex, reason: result.reason };
    },

    /** Look at one page (screenshot + text) and say bug, improvement or fine. */
    async reviewPage(input: { url: string; title: string; status: number; text: string; screenshot?: Buffer; signedInAs?: string }) {
      const text = redact(input.text).slice(0, 3500);
      const content: Anthropic.ContentBlockParam[] = [];
      if (input.screenshot) {
        content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: input.screenshot.toString('base64') } });
      }
      content.push({
        type: 'text',
        text: `Review this page like a human tester would.
URL: ${input.url}
Title: ${input.title}
HTTP status: ${input.status}
Visitor: ${input.signedInAs ? `signed in as ${input.signedInAs}` : 'NOT signed in (anonymous)'}
Visible page text:
"""
${text}
"""
Reply: {"verdict":"bug"|"improvement"|"fine","summary":"one plain sentence","findings":[{"type":"bug"|"improvement","category":"functional"|"reliability"|"performance"|"auth"|"api"|"session"|"accessibility"|"ux","severity":"critical"|"high"|"medium"|"low","title":"...","plainEnglish":"...","expected":"...","actual":"...","suggestedFix":"...","evidenceQuote":"exact text copied from the visible page text above"}]}
At most 3 findings. Use an empty array when the verdict is fine.`,
      });
      return ask(pageReviewSchema, content);
    },

    /** Invent edge-case values for a form. Field names come from the form HTML. */
    async planForm(input: { url: string; formHtml: string; fieldNames: string[] }) {
      if (input.fieldNames.length === 0) return null;
      return ask(
        formPlanSchema,
        `You are testing a form at ${input.url}. Design up to 2 test cases most likely to expose a bug: boundary values, wrong types, unusual characters, very long text, negative or zero numbers, emoji, HTML or script tags, leading/trailing spaces.
Do not use real personal data. Do not try anything destructive. Values are typed into text fields as-is.
Field names: ${input.fieldNames.join(', ')}
Form HTML:
${input.formHtml.slice(0, 2500)}

Reply: {"cases":[{"intent":"what this case probes, in plain words","values":{"<fieldName>":"<value>"}}]}`,
      );
    },

    /** Judge what happened after one submit. */
    async judgeForm(input: { url: string; intent: string; values: Record<string, string>; status: number; bodyText: string; validationShown: boolean }) {
      return ask(
        formVerdictSchema,
        `A form at ${input.url} was submitted to test: ${input.intent}
Values sent: ${JSON.stringify(input.values).slice(0, 800)}
HTTP status: ${input.status}
Browser showed a validation message or invalid field: ${input.validationShown ? 'yes' : 'no'}
Page text after submit:
"""
${redact(input.bodyText).slice(0, 2500)}
"""
Was the app's response correct? A 5xx, a stack trace, accepting clearly invalid data, or echoing unescaped markup is a bug. Accepting odd input with no feedback is an improvement. A clear validation message is fine.
Reply: {"verdict":"bug"|"improvement"|"fine","summary":"one plain sentence","finding":null | {"type":...,"category":...,"severity":...,"title":...,"plainEnglish":...,"expected":...,"actual":...,"suggestedFix":...,"evidenceQuote":"exact text copied from the page text above"}}`,
      );
    },

    /** Final pass: top risks in plain English, written from the findings list. */
    async risks(findingSummaries: string[]) {
      if (findingSummaries.length === 0) return null;
      const result = await ask(
        judgementSchema,
        `Write exactly 3 release risks for a non-engineer manager, most serious first, based only on these confirmed findings. One sentence each, no jargon, say who is affected.
${findingSummaries.slice(0, 30).join('\n')}

Reply: {"risks":["...","...","..."],"extraFindings":[]}`,
      );
      return result?.risks ?? null;
    },
  };
}

export type Llm = ReturnType<typeof createLlm>;

/**
 * Current models think by default. Low effort keeps each step fast enough for a
 * live run; older models that reject the field get nothing extra.
 */
function effortFor(model: string): Record<string, unknown> {
  if (/claude-(opus|sonnet|fable|mythos)-(5|4-[678])/.test(model)) return { output_config: { effort: 'low' } };
  return {};
}

function safeJson(text: string): unknown {
  try {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const raw = fenced?.[1] ?? text;
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}
