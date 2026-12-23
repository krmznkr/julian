// The sample year drawn on the landing page, rendered to static HTML at build
// time. It uses the app's own row layout idea: one row per month, starting on
// the month's real weekday, so weekends line up down the page.

const YEAR = 2026;
/** Up to six empty days before the 1st, then 31 days. */
const COLUMNS = 37;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

type Kind = "trip" | "work" | "family" | "personal";
type Bar = {
  /** One-based. */
  readonly month: number;
  readonly from: number;
  readonly to: number;
  readonly line: 1 | 2;
  readonly kind: Kind;
  readonly title: string;
};

const bar = (
  month: number,
  from: number,
  to: number,
  line: 1 | 2,
  kind: Kind,
  title: string,
): Bar => ({ month, from, to, line, kind, title });

export const BARS: ReadonlyArray<Bar> = [
  bar(1, 1, 31, 1, "personal", "Dry January"),
  bar(1, 13, 16, 2, "work", "Kickoff week"),
  bar(2, 10, 15, 1, "trip", "Lisbon with the team"),
  bar(2, 23, 27, 1, "work", "Hiring loop"),
  bar(3, 3, 31, 1, "personal", "Marathon training"),
  bar(3, 23, 27, 2, "work", "Launch week"),
  bar(4, 1, 12, 1, "personal", "Marathon training"),
  bar(4, 4, 13, 2, "trip", "Kyoto, cherry blossoms"),
  bar(4, 20, 30, 1, "family", "School holidays"),
  bar(5, 6, 8, 1, "work", "Q2 planning"),
  bar(5, 14, 17, 1, "family", "Grandma visits"),
  bar(5, 22, 25, 1, "trip", "Coast by bike"),
  bar(6, 8, 19, 1, "work", "Research sprint"),
  bar(6, 20, 21, 2, "family", "Sarah’s wedding"),
  bar(7, 11, 27, 1, "trip", "Sicily, the old house"),
  bar(7, 29, 31, 1, "family", "Cousins here"),
  bar(8, 3, 14, 1, "work", "Summer freeze"),
  bar(8, 16, 18, 1, "family", "Grandma’s 80th"),
  bar(8, 24, 30, 1, "personal", "Painting the flat"),
  bar(9, 9, 12, 1, "work", "Berlin conference"),
  bar(9, 14, 25, 1, "personal", "Swimming course"),
  bar(10, 1, 9, 1, "work", "Version 2"),
  bar(10, 17, 31, 1, "family", "Autumn break"),
  bar(10, 20, 26, 2, "trip", "Dordogne"),
  bar(11, 3, 13, 1, "work", "Deep work"),
  bar(11, 18, 20, 1, "family", "Papa’s birthday"),
  bar(11, 26, 29, 1, "trip", "Copenhagen"),
  bar(12, 1, 11, 1, "work", "Roadmap"),
  bar(12, 19, 31, 1, "family", "Christmas at home"),
  bar(12, 27, 31, 2, "trip", "Cabin"),
];

const range = (length: number) => Array.from({ length }, (_, index) => index);
const daysIn = (month: number) => new Date(Date.UTC(YEAR, month, 0)).getUTCDate();
/** Empty columns before the 1st, with Monday first. */
const offsetOf = (month: number) => (new Date(Date.UTC(YEAR, month - 1, 1)).getUTCDay() + 6) % 7;

const monthRow = (month: number) => {
  const offset = offsetOf(month);
  const days = range(daysIn(month))
    .map((day) => `<i style="grid-column:${offset + day + 1}">${day + 1}</i>`)
    .join("");
  const bars = BARS.filter((item) => item.month === month)
    .map(
      ({ from, to, line, kind, title }) =>
        `<b class="${kind}" style="grid-column:${offset + from}/${offset + to + 1};grid-row:${line + 1}"><span>${title}</span></b>`,
    )
    .join("");
  return `<div class="row"><strong>${MONTHS[month - 1]}</strong><div class="days">${days}${bars}</div></div>`;
};

/** The hero's year: twelve rows of days with the bars laid over them. */
export const renderBoard = () => {
  const weekdays = range(COLUMNS)
    .map((column) => `<i>${WEEKDAYS[column % 7]}</i>`)
    .join("");
  const rows = range(12)
    .map((month) => monthRow(month + 1))
    .join("\n");
  return `<div class="board" role="img" aria-label="A sample year in Julian: twelve rows, one per month, with trips, work, family and personal events as colored bars.">
<div class="row head"><strong></strong><div class="days">${weekdays}</div></div>
${rows}
</div>`;
};

const SHEET = { left: 8, top: 14, column: 23, day: 5 };

/** The same year as it prints: twelve columns on one landscape sheet. */
export const renderSheet = () => {
  const { left, top, column, day } = SHEET;
  const months = MONTHS.map((name, index) => {
    const x = left + index * column;
    const lines = BARS.filter((item) => item.month === index + 1)
      .map(
        ({ from, to, line, kind }) =>
          `<rect class="${kind}" x="${x + (line - 1) * 9}" y="${top + (from - 1) * day}" width="${line === 1 ? 19 : 10}" height="${(to - from + 1) * day - 1}" rx="1" />`,
      )
      .join("");
    return `<text x="${x}" y="${top - 4}">${name}</text><rect class="page" x="${x}" y="${top}" width="19" height="${daysIn(index + 1) * day}" />${lines}`;
  }).join("\n");
  return `<svg class="sheet" viewBox="0 0 288 178" role="img" aria-label="The same year printed as twelve columns on one landscape page.">
${months}
</svg>`;
};
