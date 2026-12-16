/** Keep at most max UTF-16 units without splitting a supplementary Unicode character. */
export function textPrefix(value: string, max: number): string {
  const prefix = value.slice(0, Math.max(0, max));
  const last = prefix.charCodeAt(prefix.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? prefix.slice(0, -1) : prefix;
}
