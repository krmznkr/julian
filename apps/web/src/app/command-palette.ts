import type { Model } from "./model";
import type { act } from "./html";

type Choice = Readonly<{ name: string; hint?: string; action: Parameters<typeof act>[0] }>;

const commandChoices = (model: Model): readonly Choice[] => [
  { name: "Jump to today", hint: "T", action: "today" },
  { name: "Go to date", hint: "G", action: "go-to-date" },
  { name: "New event", hint: "N", action: "create" },
  { name: "Show or hide calendars", hint: "C", action: "calendars" },
  { name: "Refresh events", hint: "R", action: "refresh" },
  { name: "Show keyboard shortcuts", hint: "?", action: "help" },
  { name: "Toggle theme", hint: "Shift T", action: "theme" },
  { name: "Settings", hint: "S", action: "settings" },
  { name: "Previous year", hint: "Shift Alt ↑", action: "previous-year" },
  { name: "Next year", hint: "Shift Alt ↓", action: "next-year" },
  model.page === "calendar"
    ? { name: "Disconnect Google Calendar", action: "logout" }
    : { name: "Connect Google Calendar", action: "connect" },
];

// The update resolves Enter against the latest query, so a fast Enter after
// typing never runs a command from a stale render.
export const commandMatches = (model: Model) =>
  commandChoices(model).filter((choice) =>
    choice.name.toLowerCase().includes(model.commandQuery.trim().toLowerCase()),
  );
