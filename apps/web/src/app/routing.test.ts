import { describe, expect, it } from "vitest";
import { appHref, calendarHref, resolveRoute } from "./routing";

describe("routes", () => {
  it("drops the OAuth callback query from app URLs but keeps others whole", () => {
    expect(appHref(new URL("https://j.test/auth/callback?code=secret#main-content"))).toBe(
      "/auth/callback#main-content",
    );
    expect(appHref(new URL("https://j.test/demo/2026?month=3#x"))).toBe("/demo/2026?month=3#x");
  });
  it.each([
    ["/", false, "demo", 2026, "2026-03-10"],
    ["/", true, "calendar", 2026, "2026-03-10"],
    ["/demo", false, "demo", 2026, "2026-03-10"],
    ["/demo/2028/02?day=31", false, "demo", 2028, "2028-02-29"],
    ["/2026/07", false, "signed-out", 2026, "2026-07-01"],
    ["/year/2026?month=5&day=2", true, "calendar", 2026, "2026-05-02"],
    ["/2025", true, "calendar", 2025, "2025-01-01"],
    ["/1900", false, "not-found", 2026, "2026-03-10"],
    ["/demo/2026/99", false, "not-found", 2026, "2026-03-10"],
    ["/demo/2026/03/extra", false, "not-found", 2026, "2026-03-10"],
    ["/auth/callback?code=example", false, "callback", 2026, "2026-03-10"],
  ] as const)("resolves %s", (href, connected, page, year, date) => {
    expect(resolveRoute(href, "2026-03-10", connected)).toMatchObject({ page, year, date });
  });
  it("opens old timeline links in the grid and drops the parameter", () => {
    const route = resolveRoute("/demo/2026?month=5&day=2&view=timeline", "2026-03-10", false);
    expect(route).toMatchObject({ page: "demo", date: "2026-05-02" });
    if (route.page !== "demo") throw new Error("expected the demo");
    expect(calendarHref(route)).toBe("/demo/2026?month=5&day=2&details=false");
  });
  it("round-trips focus and details", () => {
    const href = calendarHref({
      page: "demo",
      year: 2026,
      date: "2026-10-27",
      details: true,
    });
    expect(resolveRoute(href, "2026-03-10", false)).toMatchObject({
      page: "demo",
      date: "2026-10-27",
      details: true,
    });
    expect(
      calendarHref({
        page: "calendar",
        year: 2026,
        date: "2026-01-02",
        details: false,
      }),
    ).toBe("/2026?month=1&day=2&details=false");
  });
});
