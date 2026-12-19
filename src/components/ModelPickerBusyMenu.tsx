import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { EffortRow } from "./ModelPicker";

export function BusyModelMenu({ bot, threadId, variants }: { bot: Bot; threadId?: string; variants: boolean }) {
  return (
    <div data-model-busy className="bui-scroll flex min-h-0 flex-col overflow-y-auto px-4 py-3">
      <EffortRow
        compact
        bot={bot}
        threadId={threadId}
        className="pb-2"
        label={<span className="text-[13px] leading-[18px] text-bui-ink">{variants ? t("model.simple.reasoning") : t("model.section.effort")}</span>}
      />
      <div role="status" className="space-y-1 border-t border-dashed border-bui-line pt-2 text-[12px] leading-4 text-bui-muted">
        <p>{t("model.reasoningNextTurn")}</p>
        <p>{t(threadId ? "model.threadBusy" : "model.busy")}</p>
      </div>
    </div>
  );
}
