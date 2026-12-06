const BEARER = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const SECRET_ASSIGN =
  /((?:password|passwd|token|api[_-]?key|secret|authorization|cookie)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s&"',}]+)/gi;
const COOKIE_VALUE = /((?:session|auth|jwt|sid)=)[^;\s"]+/gi;

/** Strip secrets before they land in a report, a log line, or a ticket. */
const JSON_SECRET = /("(?:api[_-]?key|password|passwd|token|secret)"\s*:\s*")[^"]*(")/gi;

export function redact(input: string): string {
  return input
    .replace(BEARER, 'Bearer [REDACTED]')
    .replace(JSON_SECRET, '$1[REDACTED]$2')
    .replace(SECRET_ASSIGN, '$1[REDACTED]')
    .replace(COOKIE_VALUE, '$1[REDACTED]');
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (/authorization|cookie|set-cookie|x-api-key|x-csrf/i.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redact(value);
    }
  }
  return out;
}
