import { dayLabel } from "@/lib/transcript-derivations";
import { formatTime } from "@/state/store";

export function DaySeparator({ at, today }: { at: number; today: number }) {
  return (
    <div className="py-3 text-center text-[12.5px] tabular-nums text-bui-muted">
      {dayLabel(at, today)} {formatTime(at)}
    </div>
  );
}
