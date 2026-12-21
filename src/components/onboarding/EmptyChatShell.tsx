import { Mic, Plus } from "lucide-react";
import { t } from "@/lib/i18n";

/** The app's chat area while the first run's Chief step is up: nothing in it yet, and nothing to press. */
export function EmptyChatShell() {
  return (
    <main inert aria-hidden="true" data-empty-chat="" className="relative flex h-full min-w-0 flex-1 flex-col bg-bui-canvas">
      <div className="absolute inset-x-4 bottom-4 mx-auto flex h-11 max-w-[var(--chat-column-max,46rem)] items-center gap-2 rounded-[22px] bg-bui-elevated px-2 shadow-bui-hairline">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-bui-inset text-bui-muted"><Plus size={16} /></span>
        <span className="min-w-0 flex-1 truncate text-[14px] text-bui-faint">{t("onboarding.shell.placeholder")}</span>
        <span className="flex size-7 shrink-0 items-center justify-center text-bui-muted"><Mic size={16} /></span>
      </div>
    </main>
  );
}
