import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Message } from "./model";

export type Builder = Html.H<Message>;
/** A node a view helper takes as a child. */
export type Content = View.Content<Message>;
export const act = (action: Parameters<typeof Message.ClickedAction>[0]["action"]) =>
  Message.ClickedAction({ action });
const longMonth = new Intl.DateTimeFormat("en", { month: "long" });
const shortMonth = new Intl.DateTimeFormat("en", { month: "short" });
const dayFormat = new Intl.DateTimeFormat("en", { month: "long", day: "numeric" });
export const monthName = (month: number, short = false) =>
  (short ? shortMonth : longMonth).format(new Date(2026, month, 1));
export const dateLabel = (date: string) => dayFormat.format(new Date(`${date}T00:00:00`));
/** `March 10, 2026`, or `March 10 – April 2, 2026` for several days. */
export const daysLabel = (first: string, last: string) => {
  const year = (date: string) => `, ${date.slice(0, 4)}`;
  return first === last
    ? `${dateLabel(first)}${year(first)}`
    : `${dateLabel(first)}${first.slice(0, 4) === last.slice(0, 4) ? "" : year(first)} – ${dateLabel(last)}${year(last)}`;
};
