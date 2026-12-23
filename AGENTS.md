# Julian

Julian shows a Google Calendar year on one screen: twelve month rows (columns on
phones and in print), events laid out in lanes, Google Tasks on their due dates.
Scrolling runs on into earlier and later years. It is keyboard-first, works
on phones, and prints the year on one landscape page.

These are defaults, not laws. The maintainer's instructions in a task win.

## What must not regress

- **Calendar data stays private.** The browser calls Google directly with its
  own token. There is no database and no server-side copy of anyone's calendar.
  Telemetry goes through the allowlists in `packages/observability`; calendar
  content, OAuth values and personal state never leave the browser by any other
  path.
- **The client secret never reaches the browser.** Only the edge Worker holds
  `GOOGLE_CLIENT_SECRET`. CI fails a build whose `apps/web/dist` contains a
  `GOCSPX-` string. Never add the secret to a `VITE_*` variable.
- **The demo runs the real app.** `/demo` plugs an in-memory store into the
  same year view through the ports in
  `apps/web/src/year-view/year-view-ports.ts`. A feature that only
  works signed in, or only in the demo, is unfinished.
- **Keyboard, screen reader, phone and print.** Every interaction needs a key,
  an accessible name, a touch layout and a sane print style. The e2e suite runs
  axe and fails on serious violations.
- **Dates are correct in every time zone.** Date logic lives in
  `packages/domain` and runs under five time zones in CI.

## Layout

| Path                     | What lives there                                               |
| ------------------------ | -------------------------------------------------------------- |
| `apps/web`               | The calendar app: one Effect UI component on Vite              |
| `apps/marketing`         | Static home, privacy and terms pages, prerendered to HTML      |
| `apps/edge`              | Cloudflare Worker: assets, OAuth proxy, rate limits, headers   |
| `apps/e2e`               | Playwright, axe and Lighthouse against the production build    |
| `packages/domain`        | Pure date and lane-layout logic. No React, no I/O              |
| `packages/google`        | Effect services for Google OAuth, Calendar and Tasks           |
| `packages/security`      | CSP and hardening headers, shared by the Worker and the build  |
| `packages/observability` | Sentry and PostHog wrappers with payload allowlists            |
| `packages/release`       | Version, channel and commit metadata for each build            |
| `infra`                  | Cloudflare resources as code (Alchemy); renders wrangler.jsonc |

Deeper docs live in `docs/`: `architecture.md`, `development.md`,
`security.md`, `observability.md`, `releasing.md`, `infrastructure.md`.

## Commands

Bun is the package manager and script runner; Vite, Vitest, wrangler and
Playwright run on Node. Always use `bun run <script>`: plain `bun build` and
`bun test` are Bun's own commands and skip this repo's scripts.

| Command                                 | Use it for                                         |
| --------------------------------------- | -------------------------------------------------- |
| `bun install`                           | Install; also installs the prek pre-commit hook    |
| `bun run dev`                           | Vite dev server on `http://127.0.0.1:3000`         |
| `bun run --cwd <dir> test:run`          | One package's unit tests                           |
| `bun run --cwd <dir> typecheck`         | One package's TypeScript and Effect diagnostics    |
| `bun run quality:static`                | oxlint, oxfmt, fallow and every typecheck          |
| `bun run test:coverage`                 | All unit tests with coverage thresholds            |
| `bun run test:tz:dates`                 | Domain date tests in five time zones               |
| `bun run build` then `test:e2e`         | Playwright and axe; CI runs the full suite         |
| `bun run --cwd infra wrangler:generate` | Rewrite `apps/edge/wrangler.jsonc` from the config |

## Verifying a change

Run the narrowest check that covers what you touched: the package's
`test:run` and `typecheck`, and `bunx oxlint <files>`. Run `test:tz:dates` when
you touch date code. When you touch the year view, keyboard handling or layout,
build and run the Playwright specs that cover it:

```sh
bun run --cwd apps/e2e playwright install --only-shell chromium
bun run build
bun run --cwd apps/e2e test:e2e src/<name>.spec.ts --workers=2
```

The install is instant when the browser is already there. Without it every spec
fails.

Then push and open the PR, as a draft if work remains. **CI runs the full
end-to-end, coverage and static checks, so don't run the whole suites locally
first.** CI takes a few minutes; a busy machine takes longer and times out tests
that are fine. The PR is ready to merge only when CI is green.

- **Keep the load low.** Use at most 2 Playwright workers, and don't run browser
  tests alongside other heavy checks.
- **Rerun a failed test once, alone.** If it passes, let CI decide. If it fails
  again, read the error and fix the cause before running it again.
- **Run anything that may take over a minute in the background**, so you can
  still answer the maintainer.

Say which checks you ran and which you left to CI.

## Things that cause real damage

1. **Deploying by hand.** Never run `wrangler deploy`, `wrangler versions
   deploy`, `wrangler secret put`, `alchemy deploy` or `scripts/deploy-web.sh`.
   Releases go through CI: previews per PR, nightly from `main`, stable from a
   release tag with a 10% canary.
2. **Editing generated or release-owned files.** `apps/edge/wrangler.jsonc` is
   generated from `infra/src/config.ts`. `CHANGELOG.md`, the root `version` and
   `.release-please-manifest.json` belong to release-please.
3. **Committing secrets.** `.env`, `.dev.vars` and anything under `.wrangler/`
   stay local.
4. **Killing processes by pattern.** Kill only a PID you started.

## Code conventions

- **Effect UI for the app.** `apps/web/src/app` holds one `Html.component`
  (`component.ts`): a Schema Model and `UiSchema.TaggedEnum` Messages
  (`model.ts`), pure transitions (`app.ts`), pure HTML views, side effects as
  Commands (`commands.ts`), browser events as Subscriptions
  (`subscriptions.ts`) and per-element DOM work as Mounts (`dialogs.ts`).
  Focus and scroll Commands start from element refs (`refs.ts`). The
  Effect guides ship with the package: start at
  `apps/web/node_modules/effect/AGENTS.md`, which links the Effect UI guides in
  `ai-docs/src/90_ui`. The module map is in `docs/architecture.md`, under
  "Frontend composition".
- **Effect for I/O and concurrency.** Services are `Context.Service`s with live
  and test layers; failures are tagged errors. Commands run as scoped fibers.
  `LoadYear` runs in `switch` mode: a newer load interrupts the one in
  flight, and load IDs still reject stale completions.
- **Effect rules fail the typecheck.** `effect-tsgo tsc` checks types and the
  Effect rules in one pass, suggestions included. The rules, and the unstable
  Effect modules the app may import, are set in
  `packages/config/tsconfig.base.json`. Inside an Effect, read the time from
  `Clock` or `DateTime`, parse JSON with `Schema`, and never call `runSync`.
- **Functional core.** oxlint enforces `functional/no-let`,
  `no-loop-statements`, `no-classes` and `immutable-data` in source files.
  Classes are allowed only where Effect requires them (tagged errors and
  service keys). Prefer `map`, `reduce` and spreads over mutation.
- **New lint suppressions say why**, after `--`:
  `// oxlint-disable-next-line functional/no-classes -- Effect tagged errors require a class.`
  Unused suppressions fail CI.
- **Boundaries.** `packages/domain` stays pure. In `apps/web`, update and views
  stay pure too: network, storage, DOM, focus and timers run through Commands,
  subscriptions, or scoped Mount effects.
- **Tests.** Coverage thresholds sit just under the current numbers and only go
  up. Use `TestClock` and fake timers, not real waits.

## Pull requests

- Titles follow Conventional Commits (`feat(web): …`, `fix(edge): …`,
  `build: …`); CI checks them and release-please builds the changelog from them.
- PRs are squash-merged. Fill in the template in
  `.github/pull_request_template.md`, including how you verified the change.
- Update `docs/` and the README when behavior, setup, security or operations
  change.
