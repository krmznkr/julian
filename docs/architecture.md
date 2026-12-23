# Architecture

Julian is a browser-rendered Effect UI application served by a Cloudflare Worker.
The browser talks directly to Google Calendar after
authentication; the Worker is deliberately small and exists to protect the
static site and keep the confidential OAuth client secret out of the bundle.

## System context

```mermaid
flowchart LR
  user["Browser"]

  subgraph edge["Cloudflare edge"]
    worker["Julian Worker<br/>security gateway + OAuth proxy"]
    assets["Static assets<br/>marketing pages + app"]
    siteLimit["Site rate limiter"]
    oauthLimit["OAuth rate limiter"]
  end

  googleAuth["Google OAuth"]
  calendar["Google Calendar API"]
  sentry["Sentry<br/>production browser errors + 5% traces"]
  posthog["PostHog EU<br/>production page views + leaves"]

  user -->|"HTML, JS, CSS, /api/oauth/*"| worker
  worker --> siteLimit
  worker --> assets
  worker --> oauthLimit
  worker -->|"token exchange / refresh<br/>with server-held secret"| googleAuth
  user -->|"authorization navigation"| googleAuth
  user -->|"Bearer token"| calendar
  user -->|"minimized errors + timing"| sentry
  user -->|"static page categories, temporary ID"| posthog

  classDef client fill:#dbeafe,stroke:#2563eb,color:#172554,stroke-width:2px
  classDef edgeNode fill:#ede9fe,stroke:#7c3aed,color:#3b0764
  classDef external fill:#fef3c7,stroke:#d97706,color:#78350f
  class user client
  class worker,assets,siteLimit,oauthLimit edgeNode
  class googleAuth,calendar,sentry,posthog external
```

There is no application database, server session, queue, KV namespace, or
durable object. Calendar data remains in Google; the browser keeps OAuth tokens
and UI preferences in local storage.

## Edge request pipeline

`assets.run_worker_first` ensures static files cannot bypass the Worker.

```mermaid
flowchart TD
  request["Incoming request"]
  bot{"Allowed User-Agent?"}
  site{"Within 240 requests / 60s<br/>for this client IP?"}
  oauth{"Path starts /api/oauth/?"}
  origin{"POST, allowed Origin,<br/>body within limit?"}
  oauthRate{"Within 12 OAuth requests / 60s?"}
  endpoint{"Endpoint"}
  google["Google token endpoint"]
  site{"Path"}
  asset["ASSETS.fetch<br/>SPA fallback enabled"]
  root{"julian_session<br/>cookie?"}
  headers["Add CSP, HSTS, noindex,<br/>frame and content-type protections"]

  request --> bot
  bot -->|"no"| deny["403"]
  bot -->|"yes"| site
  site -->|"no"| limited["429"]
  site -->|"yes"| oauth
  oauth -->|"no"| site
  site -->|"/"| root
  root -->|"yes"| year["302 /{yyyy}"] --> headers
  root -->|"no"| asset
  site -->|"/year/*"| legacy["301 to /{yyyy}…"] --> headers
  site -->|"/demo/{route}"| demo["ASSETS.fetch /demo<br/>same URL, demo share tags"] --> headers
  site -->|"anything else"| asset --> headers
  oauth -->|"yes"| origin
  origin -->|"no"| reject["4xx JSON response"]
  origin -->|"yes"| oauthRate
  oauthRate -->|"no"| oauthLimited["429"]
  oauthRate -->|"yes"| endpoint
  endpoint -->|"/token or /refresh"| google --> headers
  endpoint -->|"unknown"| missing["404"] --> headers
  deny --> headers
  limited --> headers
  reject --> headers
  oauthLimited --> headers
```

Every exit path receives the same security headers. See
[`security.md`](security.md) for the exact allowlists, rate limits, headers,
verification commands, and accepted token-storage risk.

## OAuth authorization and refresh

```mermaid
sequenceDiagram
  actor Person
  participant Browser
  participant Google as Google OAuth
  participant Worker as Julian Worker
  participant Storage as localStorage

  Person->>Browser: Connect Google Calendar
  Browser->>Browser: Generate PKCE verifier, challenge, and state
  Browser->>Storage: Save verifier and state
  Browser->>Google: Navigate to authorization URL
  Google->>Person: Consent prompt
  Google-->>Browser: /auth/callback?code&state
  Browser->>Storage: Validate and remove state
  Browser->>Worker: POST /api/oauth/token<br/>code + verifier + redirect URI
  Worker->>Worker: Check origin, redirect URI, size, and rate limit
  Worker->>Google: Exchange code with client ID + secret
  Google-->>Worker: Access token + refresh token
  Worker-->>Browser: Token response
  Browser->>Storage: Save tokens and expiry

  Note over Browser,Storage: Before API calls, refresh 60 seconds before expiry
  Browser->>Worker: POST /api/oauth/refresh
  Worker->>Google: Refresh with server-held client secret
  Google-->>Worker: New access token
  Worker-->>Browser: Forward token response
```

The Worker never stores a token. It adds the confidential client secret to a
same-origin exchange and forwards Google's response. `state` protects the
callback, and PKCE binds the authorization code to the browser that started the
flow.

## Calendar data flow

```mermaid
flowchart LR
  auth["Valid access token"]
  calendars["List calendars"]
  events["Fetch each calendar's year,<br/>then the years around it"]
  map["Map Google payloads to<br/>CalendarSummary + CalendarEvent"]
  selection["Apply persisted hidden-calendar selection"]
  segment["Group events by year,<br/>split across months, assign lanes"]
  render["Virtualized grid, 1970 to 2100"]

  auth --> calendars --> events --> map
  map --> selection --> segment --> render
```

Event fetch failures are isolated per calendar. A partial year can therefore
render even when one calendar fails. Each isolated failure is recorded in the load result's
`failures`, carried through the data port into view state, and reported by the
top bar's failure badge — so a partially loaded year is visibly partial rather than
looking like an empty one. Creating, renaming, and deleting events call the
Calendar API directly, then update the immutable Model.

Moving an all-day event is optimistic: `update` in `app/app.ts` moves it
at once, the `MoveEvent` Command PATCHes its dates through
`YearViewEventApi.moveEvent` as a fiber, and a failed or interrupted write moves it back and shows an alert.
Moves run independently, so a second drag never cancels the first one's write.
Writable all-day chips are Effect UI drag sources and each month a drop
target; `M` in day
details, or "Move to another day" in the details pane on touch, opens a dialog
with a date field instead.

Search filters the visible events by title, description and calendar name
before month segmentation (`visibleEvents` in `app/model.ts`), and the
chips wrap matches in `<mark>`. `/` focuses the field, and the button at its
end opens the commands; Escape clears it
and returns focus to the grid.

The grid has two layouts, chosen by `usesRows` in `app/model.ts`. From 1024px
each month is a row (`app/row-view.ts`): 37 day columns, so weekends line up
down the year, and twelve rows share the window's height through container
units. `rowLayout` in `year-view/month-row-layout.ts` gives each day three
lines. An event takes a line for its own days, and its title runs on over the
free days after it. When every line is taken, a short event lies on top of a
longer one. Events that still find no line are counted beside the date ("+2")
and listed in the day details. The arrow keys follow the screen, so left
and right move by a day and up and down by a month (`arrowForLayout`).

Narrower screens and print keep one column per month. `chipPlacements` in
`year-view/month-grid-layout.ts` places the chips of such a month. An event fills the column from the day it starts, later starters lie on
top of it with an indent, and only events that start on the same day share the
width. Titles sit on an event's first row, so no chip covers another's title.
Timed events that run midnight to midnight read "All day" (`coversWholeDays` in
`packages/domain`).

The top bar shows sync state only when a calendar fails to load. Theme, text
size, density, the Google connection, the version and the shortcut list are in the
Settings dialog. The Calendars button (or `C`) opens the panel that shows and hides
calendars, lists load failures and offers Retry. It reads "4/5" when some are hidden.

Printing renders every month (virtualization stands down between
`beforeprint` and `afterprint`) and a print stylesheet shrinks the columns and
rows to fit one A4 landscape page.

## Frontend composition

`apps/web/src/main.ts` mounts one Effect UI component (`app/component.ts`) with
`BrowserHost.mount`. The runtime renders the Schema-defined Model, dispatches
typed Messages to the pure update function, and runs the returned Commands as
scoped Effect fibers. Browser events enter through Subscriptions, which the
runtime releases when the app unmounts. There are no React roots, hooks,
component libraries or TanStack routes.

| Module | Responsibility |
| --- | --- |
| `app/component.ts` | The `Html.component`, its Layers and the step adapter |
| `app/model.ts` | Schema state, Messages and derived event selection |
| `app/app.ts` | Pure transitions, navigation, edits and optimistic rollback |
| `app/routing.ts` | URL validation and canonical calendar links |
| `app/commands.ts` | Loads, writes, OAuth, history, storage, focus and scrolling |
| `app/refs.ts` | Element refs the focus and scroll Commands reach |
| `app/subscriptions.ts` | Keyboard, link, history, resize, scroll, media and print events |
| `app/timeline.ts` | Which events each year and month shows, kept between renders |
| `app/scroll-anchor.ts` | Keeps the same months on screen when they change size |
| `app/view.ts`, `grid-view.ts`, `row-view.ts`, `dialogs.ts` | Pure HTML rendering |
| `app/services.ts` | Browser services and the in-memory demo adapter |

The app owns navigation: a Subscription turns same-origin link clicks and
`popstate` into Messages, and the `Navigate` Command writes history and reports
the new URL back as `ChangedUrl`. The existing year and month validators preserve `/demo`,
`/demo/{year}`, `/{year}`, month shortcuts and legacy `/year/{year}` links.
Focus and open day details round-trip through search
parameters. Back and forward update the same Model. Marketing links perform
a full navigation to their prerendered HTML pages.

### Data and writes

The shared data and event ports remain in
`year-view/year-view-ports.ts`. `CalendarPorts` selects the Google
adapters for signed-in routes and an Effect Ref store for the demo. Google
requests use the service graph in `lib/effect/runtime.ts`, which
`browserPortsLayer` builds once when the component mounts.
Calendar content stays in the browser; no new server or storage is involved.

`LoadYear` runs in Effect UI's `switch` mode: starting a load while another is
in flight interrupts the earlier run, so a year scrolled away from stops calling
Google. Load IDs reject any completion from before a refresh. Partial source failures remain
visible beside the calendar list. Refreshes merge outstanding optimistic
moves instead of overwriting them with an older API response.

Create, rename and delete keep their dialog open on failure so the visitor can
retry. Moves update the Model immediately and retain their original dates by
operation ID. Writes to different events run independently; another move of
the same event waits for its pending save. A failed move rolls back only its
dates, preserving concurrent edits and other events. All loaded years share one
list of events, so a write applies wherever the visitor has scrolled since.

### Keyboard, dialogs and display

The year grid remains a focusable application with an active-descendant date.
Arrows move the active day, and modifiers change how far: Alt with up and down
to the previous or next event (`stepEvent` in `app/app.ts`), Shift+Alt by a week
sideways or a year up and down. Shift alone selects days: `rangeStart` in the Model
is where the selection began and `date` its moving end (`selectedDays` orders them).
Shift+Home, Shift+End and Shift+click extend it too, and any other move or Escape
clears it. The New event form starts from the selection, and its Last day field
gives phones the same reach. Commands use the first letter of their name.
Keyboard navigation, typeahead, search and commands dispatch Messages. Text inputs retain their own keys, chords with Ctrl, Command or Alt stay with the browser (`isBrowserShortcut` in `app/subscriptions.ts` lists the exceptions), and checkbox controls keep global
shortcuts available. The modal calendars panel is the same `<dialog>`, shown
with Effect UI's `.modal(...)`, which traps focus and isolates the page; a
Focus Command restores focus when it closes. Day details
suspend while a modal is open and retain their selection when they resume.

The grid is one timeline of every month from January 1970 to December 2100, and
it scrolls both ways through all of them. A month's `column` is its index in that
timeline (`columnOf` in `packages/domain`), and CSS places it from that number
alone. Nothing is ever prepended, so the scroll position never needs correcting
as months mount or events arrive. Only the months on screen, a few beyond each
edge and the active day's month are mounted.

- **The year in view.** `year` in the Model is the year in the middle of the
  screen. Scrolling updates it, and with it the top bar, the event count and what
  Previous and Next year step from. Year navigation, Today and links scroll to
  that year's January; arrow keys and clicks scroll no further than they must.
- **The active day.** `date` stays put while it is on screen. When scrolling rests
  with it out of view, `SettledScroll` moves it to the same month and day in the
  year in view and replaces the link, so keys, new events and a reload act on what
  is on screen. Open day details or a selection hold it in place.
- **Loading.** Events load by calendar year, one year at a time: those on screen,
  then one ahead on each side (`loadMissing` in `app/app.ts`). A load that
  scrolling asks for waits 150 ms, so years a fast scroll only passes are never
  requested. The calendar list is read once per refresh and shared by
  every year. A failed year on screen shows an error and stays off until the next
  refresh; one loading ahead fails quietly.
- **Refreshing.** A refresh reloads the years on screen and their neighbors. Other
  years keep their events until they are scrolled to again and replaced.
- **Rendering.** `app/timeline.ts` keeps each month's layout until an event in its
  year changes, and rows and columns render through `h.lazy`, so scrolling by a
  month builds only the month it uncovers.
- **Resizing.** Row heights follow the window's height, so `KeepMonthInPlace` in
  `app/scroll-anchor.ts` rescales the scroll position to keep the same months on
  screen.

The print subscription mounts all twelve months and the print
stylesheet fits them on one landscape page. The grid and details use the same
domain segments, including the rule for short events crossing midnight.
Date arithmetic lives in `packages/domain`.

### Demo

The demo uses the same update and view with seeded sample data. Its Ref store
supports creation, renaming, moves and deletion for each visited year. Edits
and hidden-calendar choices survive navigation and refresh within the visit;
Reset demo restores the fixture state. No demo state is persisted to disk.
The tour is a sequence of interruptible timer Commands. It starts only when
asked for, since it opens dialogs over the calendar, and user interaction stops it.

### Privacy at the runtime boundary

Effect UI DevTools and its MCP server are not installed. A root failure shows
the mount's fallback, and crash reporting forwards only the Error to the
existing allowlisted telemetry wrapper. It never forwards the Model or Message.
OAuth callback codes are read inside the callback Effect and are not copied
into a Message or the Model's URL field.

## Browser storage

| Key / family                       | Contents                  | Lifetime                                          |
| ---------------------------------- | ------------------------- | ------------------------------------------------- |
| `google:access_token`              | Google access token       | Until logout, refresh failure, or manual clearing |
| `google:refresh_token`             | Google refresh token      | Until logout, refresh failure, or revocation      |
| `google:expires_at`                | Access-token expiry epoch | Updated after token exchange/refresh              |
| `google:pkce_verifier`             | PKCE verifier             | Removed after successful callback                 |
| `google:oauth_state`               | Anti-forgery state        | Removed when callback is handled                  |
| calendar-selection key             | Hidden calendar IDs       | Persistent UI preference                          |
| theme preference                   | Theme selection           | Managed by the theme provider                     |

No event title, description, or calendar contents are deliberately persisted by
Julian. The OAuth token rows are security-sensitive; the strict script CSP is a
load-bearing control.

## Build and deployment

```mermaid
flowchart LR
  pr["Pull request / main push"]
  ci["CI<br/>install → typecheck → tests → build"]
  trigger["PR preview / nightly cron /<br/>release tag"]
  prodBuild["Channel Vite build<br/>public Google client ID + version"]
  secretScan["Fail if dist contains<br/>a GOCSPX client secret"]
  wrangler["Wrangler upload / deploy"]
  worker["Cloudflare Worker<br/>assets + apps/edge/src/pipeline.ts"]

  pr --> ci
  trigger --> prodBuild --> secretScan --> wrangler --> worker
```

`apps/marketing` builds first (Turborepo orders it as a dependency of
`@julian/web`); the web build then copies its pages and `_marketing/` assets
into `apps/web/dist`, the Worker's single assets directory. Workers static
assets serves `home.html` at `/home`, so no second binding or routing table is
needed, and the client-secret scan covers both sites. The web build produces
separate chunks for Effect (with Effect UI) and observability. CI runs type checks, tests, and a build. Each release channel
(preview, nightly, stable) builds again with the public OAuth client ID and its
version metadata, scans the output for a Google client-secret pattern, and only
then uploads or deploys. Channels, gradual rollout and rollback are described in
[`releasing.md`](releasing.md).

### Configuration by phase

| Value                   | Local development                      | GitHub Actions                  | Worker runtime                       |
| ----------------------- | -------------------------------------- | ------------------------------- | ------------------------------------ |
| `VITE_GOOGLE_CLIENT_ID` | `.env` from `.env.example`             | Public value in deploy workflow | Embedded in static JS                |
| `GOOGLE_CLIENT_ID`      | Wrangler variable                      | `infra/src/config.ts`           | Worker binding                       |
| `GOOGLE_CLIENT_SECRET`  | Optional local Wrangler secret         | Never supplied to build         | Encrypted Worker secret              |
| `CLOUDFLARE_API_TOKEN`  | Operator environment for manual deploy | Environment secret              | Consumed by Wrangler, not the Worker |

Stable production pages use Sentry for minimized browser errors and 5% sampled
performance traces, and cookieless PostHog page analytics. Calendar content,
OAuth values and personal state are excluded by payload allowlists shared in
`packages/observability`. The Worker has no telemetry SDK. See
[`observability.md`](observability.md) for the data contract, production gate
and private source-map upload. GitHub Actions and the smoke tests in
[`security.md`](security.md) remain the deployment evidence.

## Failure behavior

| Failure                   | User-visible result                             | Recovery                                 |
| ------------------------- | ----------------------------------------------- | ---------------------------------------- |
| No stored Google token    | Sign-in screen with a demo link       | Start OAuth                              |
| Expired access token      | Automatic refresh through Worker                | Reconnect if refresh fails               |
| Revoked token (401)       | Load or write reports a not-authenticated error | Reconnect                                |
| One calendar fetch fails  | Other calendars still render                    | Retry/reload calendars                   |
| OAuth proxy misconfigured | Callback or refresh reports failure             | Restore Worker secret/config             |
| Mutation fails            | Existing state remains and an error is surfaced | Retry after checking access role/network |
| Move fails                | Event returns to its old day; alert explains    | Retry after checking access role/network |
| Render failure            | Fallback view; Sentry gets the error            | Reload                                   |

## Where to change things

| Concern | Path |
| --- | --- |
| State and user interactions | `apps/web/src/app/model.ts`, `app.ts` |
| Loads, writes and browser effects | `apps/web/src/app/commands.ts`, `services.ts` |
| Routing and keyboard | `apps/web/src/app/routing.ts`, `subscriptions.ts` |
| Calendar rendering and styles | `apps/web/src/app/*view.ts`, `dialogs.ts`, `src/styles/globals.css` |
| Pure dates and lane layout | `packages/domain` |
| Google I/O and OAuth | `packages/google` |
| Build, assets and deployment | `apps/web/vite.config.ts`, `.github/workflows` |

## Related documentation

- [`development.md`](development.md) — local commands and focused workflows.
- [`security.md`](security.md) — threat model, concrete edge controls, and smoke
  tests.
- [`follow-ups.md`](follow-ups.md) — open operational and security items.
