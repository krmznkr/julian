import { describe, expect, it } from "vitest";
import { BARS, renderBoard, renderSheet } from "./year-board";

const count = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].length;

describe("the landing page's sample year", () => {
  it("draws every month and day of the year", () => {
    const html = renderBoard();
    expect(count(html, /<div class="row">/g)).toBe(12);
    expect(count(html, /<i style=/g)).toBe(365);
    // January 1, 2026 is a Thursday, so the 1st sits in the fourth column.
    expect(html).toMatch(/<strong>Jan<\/strong><div class="days"><i style="grid-column:4">1</);
  });

  it("draws each event once on the board and once on the printed sheet", () => {
    expect(count(renderBoard(), /<b class=/g)).toBe(BARS.length);
    expect(count(renderSheet(), /<rect class="(trip|work|family|personal)"/g)).toBe(BARS.length);
  });

  it("keeps events inside their month and off each other", () => {
    BARS.forEach((item, index) => {
      expect(item.from).toBeLessThanOrEqual(item.to);
      expect(item.to).toBeLessThanOrEqual(new Date(2026, item.month, 0).getDate());
      const clash = BARS.slice(index + 1).find(
        (other) =>
          other.month === item.month &&
          other.line === item.line &&
          other.from <= item.to &&
          other.to >= item.from,
      );
      expect(clash).toBeUndefined();
    });
  });
});
