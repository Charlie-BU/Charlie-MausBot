import { BuiButton, useBuiScope } from "@/beautiful";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Check } from "lucide-react";
import type { Message } from "@/state/store";
import { describeRun } from "@/lib/activity-runs";
import { t } from "@/lib/i18n";

export function ActivityRun({
  messages,
  forceOpen = false,
  children,
}: {
  messages: Message[];
  forceOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(forceOpen);

  const summary = describeRun(messages);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  return (
    <div {...useBuiScope("flex min-w-0 flex-col items-start gap-1")}>
      <BuiButton size="sm" className="min-w-0 max-w-full gap-2"
        onClick={() => setOpen(!open)} aria-expanded={open}
        data-bui-hint={open ? summary : t("chat.run.showSteps")}
      >
        {!open && <Check size={13} aria-hidden className="shrink-0 text-bui-success" />}
        <span className="min-w-0 max-w-[480px] truncate font-medium leading-5">{summary}</span>
        {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
      </BuiButton>
      {open && <div className="flex w-full min-w-0 flex-col gap-1">{children}</div>}
    </div>
  );
}
