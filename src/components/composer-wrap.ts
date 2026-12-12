import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * A message past one line takes the composer's full width above the buttons instead of wrapping in the gap
 * between them. `wrapAt` is the length at which the one-row field wrapped; the field goes back beside the buttons
 * only below it, so wider text on its own line cannot flip back and forth.
 */
export function useStackedField(inputRef: RefObject<HTMLElement | null>, on: boolean, text: string): boolean {
  const [wrapAt, setWrapAt] = useState<number | null>(null);
  const stacked = on && (text.includes("\n") || (wrapAt !== null && text.length >= wrapAt));
  const textRef = useRef(text);
  textRef.current = text;

  const measureRef = useRef<() => void>(() => {});
  measureRef.current = () => {
    const input = inputRef.current;
    if (!on || stacked || !input) return;
    const currentText = textRef.current;
    // An empty field's height is its placeholder's, which may wrap; that is not a message. The next message measures afresh.
    if (!currentText) {
      setWrapAt((prev) => (prev === null ? prev : null));
      return;
    }
    const style = getComputedStyle(input);
    const line = parseFloat(style.lineHeight) || 24;
    const content = input.scrollHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
    if (content > line * 1.5) setWrapAt(currentText.length);
  };

  useLayoutEffect(() => {
    measureRef.current();
  }, [on, stacked, text]);

  // Width changes (a resized window, a panel opening) can wrap the one-row field too, so watch its size persistently.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!on || stacked || !input || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureRef.current());
    observer.observe(input);
    return () => observer.disconnect();
  }, [inputRef, on, stacked]);

  return stacked;
}
