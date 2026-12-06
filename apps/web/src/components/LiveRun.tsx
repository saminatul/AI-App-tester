import type { ScanEvent } from '@ai-tester/shared';
import { AiDecisionRow, Card, CheckIcon, GlobeIcon, SeverityChip, TypeChip } from './ui';

export type Phase = 'connect' | 'explore' | 'decide';

export function currentPhase(events: ScanEvent[], hasReport: boolean, status?: string): Phase {
  if (hasReport || status === 'complete' || events.some((event) => event.type === 'done')) return 'decide';
  if (events.some((event) => event.type === 'step' || event.type === 'finding' || event.type === 'ai')) return 'explore';
  return 'connect';
}

const phases: { id: Phase; title: string; body: string }[] = [
  { id: 'connect', title: 'Connect', body: 'Open a real browser and reach the URL.' },
  { id: 'explore', title: 'Explore', body: 'Claude picks what to try. The browser does it and keeps proof.' },
  { id: 'decide', title: 'Decide', body: 'Score it: ship, ship with caution, or block.' },
];

export function PhaseBar({ phase, running }: { phase: Phase; running: boolean }) {
  const order: Phase[] = ['connect', 'explore', 'decide'];
  const here = order.indexOf(phase);
  return (
    <ol className="grid gap-3 sm:grid-cols-3" aria-label="How this test works">
      {phases.map((item, index) => {
        const state = index < here || (!running && index === here) ? 'done' : index === here ? 'live' : 'wait';
        return (
          <li
            key={item.id}
            className={`rounded-card border bg-card px-4 py-3 shadow-card ${
              state === 'live' ? 'phase-live border-brand' : state === 'done' ? 'border-brand/40' : 'border-line'
            }`}
          >
            <p className="flex items-center gap-2 text-sm font-semibold">
              <span
                className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${
                  state === 'wait' ? 'bg-sunk text-mist' : 'bg-brand text-white'
                }`}
              >
                {state === 'done' ? <CheckIcon className="h-3.5 w-3.5" /> : index + 1}
              </span>
              {item.title}
              {state === 'live' && (
                <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                  <span className="live-dot h-2 w-2 rounded-full bg-brand" />
                  Working
                </span>
              )}
            </p>
            <p className="mt-1 text-sm text-mist">{item.body}</p>
          </li>
        );
      })}
    </ol>
  );
}

/** The live view: model reasoning and browser actions on the left, the browser on the right. */
export function LiveRun({ runId, phase, events }: { runId: string; phase: Phase; events: ScanEvent[] }) {
  const feed = events.filter((event) => event.type === 'step' || event.type === 'log' || event.type === 'ai').slice(-40).reverse();
  const findings = events.filter((event): event is Extract<ScanEvent, { type: 'finding' }> => event.type === 'finding');
  const lastStep = [...events].reverse().find((event): event is Extract<ScanEvent, { type: 'step' }> => event.type === 'step');
  const shot = [...events].reverse().find((event): event is Extract<ScanEvent, { type: 'step' }> => event.type === 'step' && Boolean(event.screenshot));
  const stepCount = events.reduce((max, event) => (event.type === 'step' ? Math.max(max, event.step) : max), 0);
  const aiCount = events.filter((event) => event.type === 'ai').length;

  const headline =
    phase === 'connect' ? 'Connecting to the app' : phase === 'explore' ? 'Exploring the live app' : 'Deciding whether this can ship';

  return (
    <section className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{headline}</h1>
            <p className="mt-1 text-mist">Every issue needs proof captured from the browser before it counts.</p>
          </div>
          <div className="flex gap-2">
            <Counter label="Steps" value={stepCount} />
            <Counter label="AI calls" value={aiCount} />
            <Counter label="Issues" value={findings.length} />
          </div>
        </div>

        <Card className="mt-4">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">What the AI is doing</h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
              <span className="live-dot h-2 w-2 rounded-full bg-brand" />
              Live
            </span>
          </div>
          <ol className="max-h-[480px] divide-y divide-line overflow-auto" aria-live="polite">
            {feed.length === 0 && <li className="px-4 py-4 text-sm text-mist">Starting a browser…</li>}
            {feed.map((event, index) => (
              <li key={`${feed.length - index}`} className={`px-4 py-3 ${index === 0 ? 'feed-in' : ''} ${event.type === 'ai' ? 'bg-brand/[0.04]' : ''}`}>
                {event.type === 'ai' ? (
                  <AiDecisionRow decision={event.decision} />
                ) : (
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[11px] font-bold uppercase tracking-wide ${
                        event.type === 'step' ? 'bg-sunk text-ink' : 'text-mist'
                      }`}
                    >
                      {event.type === 'step' ? (event.step > 0 ? `Step ${event.step}` : 'Step') : 'Note'}
                    </span>
                    <p className="min-w-0 text-sm leading-snug">{event.type === 'step' || event.type === 'log' ? event.message : ''}</p>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="min-w-0 space-y-4">
        <Card className="overflow-hidden">
          <div className="flex items-center gap-3 border-b border-line bg-sunk px-3 py-2">
            <span className="flex gap-1.5" aria-hidden="true">
              <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
              <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
              <span className="h-3 w-3 rounded-full bg-[#28c840]" />
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-card px-3 py-1 font-mono text-xs text-mist">
              <GlobeIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{lastStep?.url || shot?.url || 'about:blank'}</span>
            </span>
          </div>
          {shot?.screenshot ? (
            <img src={`/api/runs/${runId}/screenshots/${shot.screenshot}`} alt="Latest page the tester opened" className="block w-full" />
          ) : (
            <div className="flex aspect-[16/10] flex-col items-center justify-center gap-2 px-6 text-center text-mist">
              <span className="live-dot h-3 w-3 rounded-full bg-brand" />
              <span className="text-sm font-medium text-ink">Waiting for the first page</span>
              <span className="text-sm">A live screenshot appears as soon as a page loads.</span>
            </div>
          )}
          {lastStep && <p className="border-t border-line px-4 py-2.5 text-sm text-mist">{lastStep.message}</p>}
        </Card>

        <Card>
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Found so far</h2>
          {findings.length === 0 ? (
            <p className="px-4 py-4 text-sm text-mist">Issues appear here after they are scored. Each one needs evidence first.</p>
          ) : (
            <ul className="divide-y divide-line">
              {findings.map((event, index) => (
                <li key={`${event.finding.id}-${index}`} className="feed-in flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                  <SeverityChip severity={event.finding.severity} />
                  <TypeChip type={event.finding.type} />
                  <span className="min-w-0 flex-1 font-medium">{event.finding.title}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  );
}

function Counter({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-1.5 text-center shadow-card">
      <p className="text-xl font-bold tabular-nums leading-tight">{value}</p>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-mist">{label}</p>
    </div>
  );
}
