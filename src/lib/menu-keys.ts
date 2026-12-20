export const TYPEAHEAD_RESET_MS = 500;

export type Typeahead = { text: string; at: number };

export function typeaheadText(previous: Typeahead | null, key: string, at: number): Typeahead {
  return { text: previous && at - previous.at < TYPEAHEAD_RESET_MS ? previous.text + key : key, at };
}

export function typeaheadMatch(labels: readonly string[], focused: number, text: string): number | null {
  const typed = text.toLowerCase();
  const sameLetter = [...typed].every((letter) => letter === typed[0]);
  const prefix = sameLetter ? typed.slice(0, 1) : typed;
  const from = sameLetter ? focused + 1 : Math.max(focused, 0);
  for (let step = 0; step < labels.length; step++) {
    const index = (from + step) % labels.length;
    if (labels[index]!.trim().toLowerCase().startsWith(prefix)) return index;
  }
  return null;
}

export function isTypeaheadKey(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
}

export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count === 0) return null;
  switch (key) {
    case "ArrowDown": return current < 0 ? 0 : (current + 1) % count;
    case "ArrowUp": return current < 0 ? count - 1 : (current - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}

export function nextChoiceIndex(key: string, current: number, count: number, rtl: boolean, vertical = true): number | null {
  if (!vertical && (key === "ArrowUp" || key === "ArrowDown")) return null;
  const direction = key === "ArrowRight" ? (rtl ? "ArrowUp" : "ArrowDown")
    : key === "ArrowLeft" ? (rtl ? "ArrowDown" : "ArrowUp") : key;
  return nextMenuIndex(direction, current, count);
}
