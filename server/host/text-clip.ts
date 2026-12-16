import { textPrefix } from "../../shared/text-prefix.ts";

/** Cut to `max` UTF-16 units, the widget validator's own count, never inside a surrogate pair. Newlines stay. */
export function clip(text: string, max: number): string {
  const value = text.trim();
  if (value.length <= max) return value;
  return `${textPrefix(value, max - 1).trimEnd()}…`;
}

/** `clip` after every run of whitespace, newlines included, becomes one space. */
export const oneLine = (value: string, max: number): string => clip(value.replace(/\s+/g, " "), max);
