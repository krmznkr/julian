export type KeyboardCell = {
  month: number;
  day: number;
};

export function daysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

export function clampCell(cell: KeyboardCell, year: number): KeyboardCell {
  const month = Math.min(11, Math.max(0, cell.month));
  return {
    month,
    day: Math.min(daysInMonth(year, month), Math.max(1, cell.day)),
  };
}

export function cellDomId(year: number, month: number, day: number) {
  return `year-grid-cell-${year}-${month}-${day}`;
}

export function isActivationKey(event: Pick<KeyboardEvent, "key" | "code">) {
  return event.key === "Enter" || event.key === " " || event.code === "Space";
}

/** A control in the top bar or banner, outside the grid. */
export function isAppChromeTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && target.closest("[data-app-chrome]") !== null;
}

export function moveCellByMonths(cell: KeyboardCell, delta: number, year: number): KeyboardCell {
  const month = Math.min(11, Math.max(0, cell.month + delta));
  return {
    month,
    day: Math.min(cell.day, daysInMonth(year, month)),
  };
}

type ArrowMoveStep = {
  verticalDays: number;
  horizontalMonths: number;
};

const ACROSS: Readonly<Record<string, string>> = {
  ArrowUp: "ArrowLeft",
  ArrowDown: "ArrowRight",
  ArrowLeft: "ArrowUp",
  ArrowRight: "ArrowDown",
};

/**
 * The arrow a key means when months are rows: days run sideways and months run
 * down, so the two axes swap.
 */
export function arrowForLayout(key: string, rows: boolean) {
  return rows ? (ACROSS[key] ?? key) : key;
}

export function resolveArrowMoveStep(
  event: Pick<KeyboardEvent, "key" | "shiftKey">,
): ArrowMoveStep | null {
  const isVertical = event.key === "ArrowUp" || event.key === "ArrowDown";
  const isHorizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
  if (!isVertical && !isHorizontal) return null;

  const direction = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;

  if (event.shiftKey && isVertical) {
    return { verticalDays: direction * 7, horizontalMonths: 0 };
  }

  if (event.shiftKey && isHorizontal) {
    return { verticalDays: 0, horizontalMonths: direction * 3 };
  }

  if (isVertical) {
    return { verticalDays: direction, horizontalMonths: 0 };
  }

  return { verticalDays: 0, horizontalMonths: direction };
}

export function applyArrowMoveStep(
  cell: KeyboardCell,
  step: ArrowMoveStep,
  year: number,
): KeyboardCell {
  const afterDays = step.verticalDays !== 0 ? moveCellByDays(cell, step.verticalDays, year) : cell;
  const next =
    step.horizontalMonths !== 0
      ? moveCellByMonths(afterDays, step.horizontalMonths, year)
      : afterDays;
  return next;
}

export function moveCellByDays(cell: KeyboardCell, delta: number, year: number): KeyboardCell {
  const date = new Date(year, cell.month, cell.day + delta);
  return clampCell({ month: date.getMonth(), day: date.getDate() }, date.getFullYear());
}

export function firstDayOfMonth(cell: KeyboardCell): KeyboardCell {
  return { month: cell.month, day: 1 };
}

export function lastDayOfMonth(cell: KeyboardCell, year: number): KeyboardCell {
  return { month: cell.month, day: daysInMonth(year, cell.month) };
}

/**
 * Physical digit (0–9) for a key, read from `event.code` so it survives the
 * Shift modifier — Shift+1 reports `key: "!"` but `code: "Digit1"`. Used for
 * Shift+number month navigation. Returns null for non-digit keys.
 */
export function digitFromKeyboardCode(code: string): string | null {
  const match = /^(?:Digit|Numpad)(\d)$/.exec(code);
  return match ? match[1]! : null;
}

type DayTypeaheadResult = {
  nextBuffer: string;
  commitDay: number | null;
  pendingDay: number | null;
};

export function resolveDayTypeaheadInput({
  buffer,
  key,
  maxDay,
}: {
  buffer: string;
  key: string;
  maxDay: number;
}): DayTypeaheadResult | null {
  if (!/^\d$/.test(key)) return null;

  const digit = Number(key);
  if (buffer === "" && digit === 0) return null;

  if (buffer !== "") {
    const combined = Number(`${buffer}${key}`);
    if (combined >= 1 && combined <= maxDay) {
      return { nextBuffer: "", commitDay: combined, pendingDay: null };
    }

    const previous = Number(buffer);
    if (previous < 1 || previous > maxDay) return null;

    if (digit === 0) {
      return { nextBuffer: "", commitDay: previous, pendingDay: null };
    }

    const canStartNextNumber = digit <= 3 && digit * 10 <= maxDay;
    return {
      nextBuffer: canStartNextNumber ? key : "",
      commitDay: previous,
      pendingDay: canStartNextNumber ? digit : null,
    };
  }

  const couldBecomeTwoDigitDay = digit <= 3 && digit * 10 <= maxDay;
  return couldBecomeTwoDigitDay
    ? { nextBuffer: key, commitDay: null, pendingDay: digit }
    : { nextBuffer: "", commitDay: digit, pendingDay: null };
}

/** The browser's platform string, or "" where there is no `navigator` (tests, SSR). */
export function currentPlatform() {
  return typeof navigator === "undefined" ? "" : navigator.platform;
}

/** Apple platforms label the Command key. Deleting also accepts Ctrl there. */
function isMacPlatform(platform: string) {
  return /Mac|iPhone|iPod|iPad/.test(platform);
}

/**
 * Rows of the keyboard shortcuts dialog. Labels only: the handlers accept
 * both Ctrl and Meta on every platform, so `platform` just picks the names
 * people see on their keyboard. `rows` says whether months are rows of days.
 */
export function yearGridShortcuts(platform: string, rows = false) {
  const mac = isMacPlatform(platform);
  const alt = mac ? "Option" : "Alt";
  return [
    { keys: "↑ ↓ ← →", action: "Move by day and month" },
    { keys: rows ? "Shift ← →" : "Shift ↑ ↓", action: "Move one week" },
    { keys: rows ? "Shift ↑ ↓" : "Shift ← →", action: "Move three months" },
    { keys: `${alt} ↑ ↓`, action: "Previous / next event" },
    { keys: `Shift ${alt} ↑ ↓`, action: "Move one year" },
    { keys: "Home / End", action: "First / last day of month" },
    { keys: "1-31", action: "Jump to day in active month" },
    { keys: "Shift 1-12", action: "Jump to month (keeps the active day)" },
    { keys: "T", action: "Jump to today" },
    { keys: "G", action: "Go to a date" },
    { keys: "Enter", action: "Open day details, or open selected event when details are open" },
    { keys: "Space", action: "Toggle day details" },
    { keys: "↑ ↓", action: "Choose an event (in day details)" },
    { keys: "← →", action: "Previous / next day (in day details)" },
    { keys: "Escape", action: "Close day details" },
    { keys: "N", action: "Create an event on the active day" },
    { keys: "E", action: "Edit the selected event (in day details)" },
    { keys: "M", action: "Move the selected all-day event to another day (in day details)" },
    {
      keys: mac ? "⌘⌫" : "Ctrl Backspace",
      action: "Delete the selected event (in day details)",
    },
    { keys: "Shift Enter", action: "Open day in Google Calendar" },
    { keys: "/", action: "Search events (Enter opens a match, Escape clears)" },
    { keys: "C", action: "Show or hide calendars (then 1-9)" },
    { keys: "R", action: "Refresh events" },
    { keys: "S", action: "Settings" },
    { keys: "Shift T", action: "Toggle theme" },
    { keys: "K", action: "Open command palette" },
    { keys: "?", action: "Show keyboard shortcuts dialog" },
  ];
}
