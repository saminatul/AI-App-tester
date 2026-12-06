export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function csv(rows: string[][]): string {
  return rows
    .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} — AI App Tester</title>
  <style>
    :root { --ink:#161616; --muted:#5c656c; --line:#e3e6e8; --paper:#f5f6f7; --card:#ffffff; --pine:#1f6b4a; --clay:#9a3b2f; }
    * { box-sizing: border-box; }
    body { margin: 0; font: 15px/1.5 "DM Sans", "Segoe UI", system-ui, sans-serif; color: var(--ink); background: var(--paper); }
    header { padding: 28px 40px 12px; }
    h1 { font-size: 32px; line-height: 1.15; margin: 0 0 6px; }
    h2 { font-size: 20px; margin: 28px 0 8px; }
    p, li { max-width: 70ch; }
    main { padding: 8px 40px 48px; }
    .meta { color: var(--muted); font-family: "Avenir Next", "Segoe UI", sans-serif; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; background: var(--card); font-family: "Avenir Next", "Segoe UI", sans-serif; font-size: 13px; }
    th, td { border-bottom: 1px solid var(--line); text-align: left; padding: 8px 10px; vertical-align: top; }
    th { font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
    .pill { display: inline-block; border-radius: 999px; padding: 2px 8px; font-family: "Avenir Next", "Segoe UI", sans-serif; font-size: 12px; background: #eef1f2; }
    .block { background: #fde8e4; color: var(--clay); }
    .ship { background: #e5f4ee; color: var(--pine); }
    .caution { background: #fbf0d4; color: #854d0e; }
    .score { font-size: 64px; line-height: 1; margin: 8px 0; }
    pre { white-space: pre-wrap; background: #161616; color: #f5f6f7; padding: 12px; border-radius: 8px; font-size: 12px; }
    a { color: var(--pine); }
    .filters { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0; }
    input, select { font: inherit; padding: 6px 8px; border: 1px solid var(--line); background: white; border-radius: 6px; }
    @media print {
      body { background: white; }
      header, main { padding-left: 0; padding-right: 0; }
      a { color: black; text-decoration: none; }
      .noprint { display: none; }
    }
  </style>
</head>
<body>
  <header>
    <div class="meta">AI App Tester</div>
    <h1>${escapeHtml(title)}</h1>
  </header>
  <main>${body}</main>
</body>
</html>`;
}

export function recommendationClass(value: string): string {
  if (value === 'block') return 'pill block';
  if (value === 'ship') return 'pill ship';
  return 'pill caution';
}

export function recommendationLabel(value: string): string {
  if (value === 'ship_with_caution') return 'Ship with caution';
  if (value === 'block') return 'Block';
  return 'Ship';
}
