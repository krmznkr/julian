import type { Renderer } from "effect/ui";
import { Html } from "effect/ui/html";

// Elements the Commands reach after a render: focus targets and the scrollers.
export const YearApplication = Html.ref("YearApplication", "div");
export const TimelineScroller = Html.ref("TimelineScroller", "div");
export const TimelineBar = Html.ref("TimelineBar", "button");
export const MainContent = Html.ref("MainContent", "main");
export const EventSearch = Html.ref("EventSearch", "input");
export const EventTitle = Html.ref("EventTitle", "input");
export const MoveDate = Html.ref("MoveDate", "input");
export const ConfirmDelete = Html.ref("ConfirmDelete", "button");
export const CommandSearch = Html.ref("CommandSearch", "input");
export const DrawerConnect = Html.ref("DrawerConnect", "button");
export const DialogClose = Html.ref("DialogClose", "button");

/** An element focus can move to. */
export type FocusTarget =
  | Renderer.Ref<HTMLDivElement>
  | Renderer.Ref<HTMLElement>
  | Renderer.Ref<HTMLInputElement>
  | Renderer.Ref<HTMLButtonElement>;
