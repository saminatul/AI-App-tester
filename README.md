# AI App Tester

Point it at a running web app. It opens the pages, tries the forms, checks the APIs, and comes back with a release decision: **Ship**, **Ship with caution**, or **Block**.

Every finding has evidence. Bugs and improvements are kept separate. The same run produces the executive summary, the defect list, the generated tests, and the CI exports.

## Run it for the presentation (Docker)

You need Docker Desktop and a `.env` file.

```bash
cp .env.example .env
# Optional: put an Anthropic key in .env if you want Claude to choose steps.
make up
```

Then open:

- Tester: [http://localhost:8080](http://localhost:8080)
- Buggy demo app: [http://localhost:3001](http://localhost:3001)

On the form, leave the URL as `http://demo-app:3001`. That name only exists on the Docker network, which is what the scanner uses. Tick **I own or am authorized to test this app**, then **Start testing**. The seeded accounts are already filled in.

`make down` stops it.

## Run it on your machine (hot reload)

Node 20 or newer, and pnpm 9.

```bash
pnpm install
pnpm exec playwright install chromium
pnpm --filter @ai-tester/api exec prisma migrate deploy
pnpm dev
```

- UI: [http://localhost:5173](http://localhost:5173)
- API: [http://localhost:4000/health](http://localhost:4000/health)
- Demo app: [http://localhost:3001](http://localhost:3001)

Use `http://localhost:3001` as the target. The API is on your machine, so localhost works.

## What a run produces

One stored run feeds every report. In the UI, use the left-hand list. **Download all** gives a zip with:

| Report | Formats |
| --- | --- |
| Executive summary | HTML, Markdown |
| Findings | HTML (search and filter), JSON |
| Coverage, including what was not tested | HTML |
| Generated test cases | HTML, Markdown, CSV, JSON, Playwright zip, Postman |
| Test execution summary (IEEE 829 style, print to PDF) | HTML |
| Traceability | HTML, CSV |
| Defect backlog | Markdown, CSV, JSON |
| Run comparison | HTML |
| Security posture (passive, mapped to OWASP) | HTML, Markdown |
| API | HTML, JSON |
| Performance and accessibility | HTML |
| Risk register | HTML, CSV |
| Release gate | HTML |
| CI | JUnit XML, SARIF |

The CLI exits 1 when the gate fails:

```bash
pnpm --filter @ai-tester/api cli -- --url http://localhost:3001
```

## Tests

```bash
pnpm test          # scoring, fingerprints, reporters
pnpm test:e2e      # full scan of the seeded demo app
```

## Docs

- [User guide](docs/USER_GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [5-minute demo script](docs/DEMO_SCRIPT.md)
- [One-page write-up](docs/WRITE_UP.md)
- [Detection accuracy](docs/DETECTION_ACCURACY.md)
- [Slides](docs/presentation.html) — open in a browser, use the arrow keys
- [Speaker notes and likely questions](docs/SPEAKER_NOTES.md)

## Safety

Safe mode is the default. The crawler will not click delete, pay, or other destructive controls. It will not leave the domain allowlist. Tokens and passwords are redacted in evidence and are not written to the database. An Anthropic key, if you paste one, is used for that run only.
