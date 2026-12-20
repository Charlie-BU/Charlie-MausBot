import { useBuiScope } from "@/beautiful/provider";
import { SHORTCUT_GROUPS, shortcutKeysForPlatform } from "@/lib/keyboard-shortcuts";

export function shortcutLabel(id: string): string | undefined {
  const item = SHORTCUT_GROUPS.flatMap((group) => group.items).find((entry) => entry.id === id);
  return item ? shortcutKeysForPlatform(item).join(" ") : undefined;
}

export function ShortcutHint({ id }: { id: string }) {
  const label = shortcutLabel(id);
  const scope = useBuiScope("bui-kbd shrink-0");
  if (!label) return null;
  return <kbd aria-hidden="true" {...scope}>{label}</kbd>;
}
