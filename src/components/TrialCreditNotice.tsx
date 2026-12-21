import { BuiButton } from "@/beautiful";
import { Info } from "lucide-react";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";

/** A turn the trial credit could no longer pay for: a quiet note with the one way on, never an error in the chat. */
export function TrialCreditNotice({ kind }: { kind: "used_up" | "ended" }) {
  const { dispatch } = useStore();
  return (
    <div role="note" data-trial-credit-notice={kind} className="flex justify-start">
      <div className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct))] py-1 text-[13px] text-bui-muted">
        <div className="flex items-start gap-2">
          <Info size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-bui-muted" />
          <span className="min-w-0 break-words">{t(kind === "used_up" ? "engines.trialCreditUsedUp" : "engines.trialCreditEnded")}</span>
        </div>
        <BuiButton
          size="sm"
          onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "engines" })}
          className="mt-2"
        >
          {t("chat.error.connectOwnAi")}
        </BuiButton>
      </div>
    </div>
  );
}
