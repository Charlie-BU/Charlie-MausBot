import { BuiDivider } from "@/beautiful";
import { dayLabel } from "@/lib/transcript-derivations";
import { formatTime } from "@/state/store";

export function DaySeparator({ at, today }: { at: number; today?: number }) {
  return (
    <BuiDivider className="py-2" labelClassName="tabular-nums">
      {dayLabel(at, today)} {formatTime(at)}
    </BuiDivider>
  );
}
