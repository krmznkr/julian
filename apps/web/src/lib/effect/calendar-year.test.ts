// The year aggregation over the real Google service graph and a stubbed fetch.
import { describe, expect } from "vitest";
import { it } from "@effect/vitest";
import { Effect, Ref } from "effect";
import { TestClock } from "effect/testing";
import * as TestEnv from "@julian/google/testing";
import { GoogleCalendarApi } from "@julian/google/google-calendar-api";
import { loadCalendarYear } from "@/lib/effect/calendar-year";

const loadYear = (year: number) =>
  Effect.gen(function* () {
    const calendars = yield* (yield* GoogleCalendarApi).listCalendars;
    return yield* loadCalendarYear(year, calendars);
  });

const validToken = TestEnv.validTokenStorage();

const withEnv = (options: {
  readonly responses: ReadonlyArray<Response | (() => Response)>;
  readonly storage?: Readonly<Record<string, string>>;
}) => TestEnv.makeTestEnv(options);

describe("loadCalendarYear", () => {
  it.effect("keeps the year usable when one calendar fails, and reports the failure", () =>
    Effect.gen(function* () {
      let call = 0;
      const env = yield* withEnv({
        storage: validToken,
        responses: [
          () => {
            call += 1;
            // 1: calendar list. 2/3: per-calendar events.
            if (call === 1) {
              return TestEnv.jsonResponse({
                items: [
                  { id: "good", summary: "Good" },
                  { id: "bad", summary: "Bad" },
                ],
              });
            }
            if (call === 2) {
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
            if (call === 3) return TestEnv.jsonResponse({ error: "boom" }, 500);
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
      const calendars = [{ id: "cal", summary: "Cal" }];
      const offline = yield* withEnv({
        storage: validToken,
        responses: [
          () => {
            throw new TypeError("Failed to fetch");
          },
        ],
      });
      const load = loadCalendarYear(2026, calendars);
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
          TestEnv.jsonResponse({ items: [] }),
        ],
      });
      yield* loadYear(2026).pipe(Effect.provide(env.layer));
      const requests = yield* Ref.get(env.fetch.requests);
      const events = new URL(requests.find((request) => request.url.includes("/events"))!.url);
      expect(new Date(events.searchParams.get("timeMin")!)).toEqual(new Date(2026, 0, 1));
      expect(new Date(events.searchParams.get("timeMax")!)).toEqual(new Date(2027, 0, 1));
    }),
  );
});
