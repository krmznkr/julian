// The year aggregation over the real Google service graph and a stubbed fetch.
import { describe, expect } from "vitest";
import { it } from "@effect/vitest";
import { Effect, Ref } from "effect";
import { TestClock } from "effect/testing";
import * as TestEnv from "@julian/google/testing";
import { loadCalendarSources, loadCalendarYear } from "@/lib/effect/calendar-year";

const loadYear = (year: number) =>
  Effect.flatMap(loadCalendarSources, (sources) => loadCalendarYear(year, sources));

const validToken = TestEnv.validTokenStorage();

const withEnv = (options: {
  readonly responses: ReadonlyArray<Response | (() => Response)>;
  readonly storage?: Readonly<Record<string, string>>;
}) => TestEnv.makeTestEnv(options);

describe("loadCalendarYear", () => {
  it.effect("reports a failed task list while keeping tasks from other lists", () =>
    Effect.gen(function* () {
      const env = yield* withEnv({
        storage: validToken,
        responses: [
          TestEnv.jsonResponse({ items: [] }),
          TestEnv.jsonResponse({
            items: [
              { id: "good", title: "Good" },
              { id: "bad", title: "Bad" },
            ],
          }),
          TestEnv.jsonResponse({
            items: [{ id: "t1", title: "Pay rent", due: "2026-09-01T00:00:00Z" }],
          }),
          TestEnv.jsonResponse({ error: "forbidden" }, 403),
        ],
      });
      const data = yield* loadYear(2026).pipe(Effect.provide(env.layer));
      expect(data.events.map((event) => event.title)).toEqual(["Pay rent"]);
      expect(data.failures).toEqual([
        { source: "task-list:bad", message: "Failed to fetch tasks from list bad" },
      ]);
    }),
  );
  it.effect("keeps the year usable when one calendar fails, and reports the failure", () =>
    Effect.gen(function* () {
      let call = 0;
      const env = yield* withEnv({
        storage: validToken,
        responses: [
          () => {
            call += 1;
            // 1: calendar list. 2: task lists. 3/4: per-calendar events.
            if (call === 1) {
              return TestEnv.jsonResponse({
                items: [
                  { id: "good", summary: "Good" },
                  { id: "bad", summary: "Bad" },
                ],
              });
            }
            if (call === 3) {
              return TestEnv.jsonResponse({
                items: [
                  {
                    id: "e1",
                    summary: "Works",
                    start: { date: "2026-03-01" },
                    end: { date: "2026-03-02" },
                  },
                ],
              });
            }
            if (call === 4) return TestEnv.jsonResponse({ error: "boom" }, 500);
            return TestEnv.jsonResponse({ items: [] });
          },
        ],
      });

      const data = yield* loadYear(2026).pipe(Effect.provide(env.layer));

      // The working calendar still renders...
      expect(data.events.length).toBeGreaterThanOrEqual(1);
      // ...and the broken one is reported rather than silently empty.
      expect(data.failures.length).toBeGreaterThanOrEqual(1);
      expect(data.calendars.map((calendar) => calendar.id)).toContain("good");
    }),
  );
  it.effect("fails the year when Google never answers, rather than showing it empty", () =>
    Effect.gen(function* () {
      const sources = { calendars: [{ id: "cal", summary: "Cal" }], tasks: [], failures: [] };
      const offline = yield* withEnv({
        storage: validToken,
        responses: [
          () => {
            throw new TypeError("Failed to fetch");
          },
        ],
      });
      const load = loadCalendarYear(2026, sources);
      const error = yield* Effect.flip(load.pipe(Effect.provide(offline.layer)));
      expect(error.message).toBe("Failed to fetch events from calendar cal");
      // A refusal is an answer: the year loads and names the calendar.
      const refused = yield* withEnv({
        storage: validToken,
        responses: [() => TestEnv.jsonResponse({ error: "forbidden" }, 403)],
      });
      const data = yield* load.pipe(Effect.provide(refused.layer));
      expect(data.failures).toMatchObject([{ source: "calendar:cal" }]);
    }).pipe(TestClock.withLive),
  );
  it.effect("loads exactly the calendar year asked for", () =>
    Effect.gen(function* () {
      const env = yield* withEnv({
        storage: validToken,
        responses: [
          TestEnv.jsonResponse({ items: [{ id: "cal", summary: "Cal" }] }),
          TestEnv.jsonResponse({ items: [{ id: "list", title: "List" }] }),
          TestEnv.jsonResponse({
            items: [
              { id: "t1", title: "Last year", due: "2025-12-31T00:00:00Z" },
              { id: "t2", title: "First day", due: "2026-01-01T00:00:00Z" },
              { id: "t3", title: "Last day", due: "2026-12-31T00:00:00Z" },
              { id: "t4", title: "Next year", due: "2027-01-01T00:00:00Z" },
            ],
          }),
          TestEnv.jsonResponse({ items: [] }),
        ],
      });
      const data = yield* loadYear(2026).pipe(Effect.provide(env.layer));
      expect(data.events.map((event) => event.title)).toEqual(["First day", "Last day"]);
      const requests = yield* Ref.get(env.fetch.requests);
      const events = new URL(requests.find((request) => request.url.includes("/events"))!.url);
      expect(new Date(events.searchParams.get("timeMin")!)).toEqual(new Date(2026, 0, 1));
      expect(new Date(events.searchParams.get("timeMax")!)).toEqual(new Date(2027, 0, 1));
    }),
  );
});
