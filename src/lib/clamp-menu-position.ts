/** Clamps a fixed popover menu inside the viewport without overlapping a docked side rail. */
export function clampMenuPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  padding = 8,
): { left: number; top: number } {
  const rail =
    typeof document !== "undefined" && typeof getComputedStyle === "function"
      ? Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rail-beside")) || 0
      : 0;
  const minLeft = padding + rail;
  const maxLeft = Math.max(minLeft, window.innerWidth - width - padding);
  const maxTop = Math.max(padding, window.innerHeight - height - padding);
  return {
    left: Math.min(Math.max(x, minLeft), maxLeft),
    top: Math.min(Math.max(y, padding), maxTop),
  };
}
