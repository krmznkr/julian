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
