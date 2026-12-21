import { ChatNoticeLine } from "./ChatNoticeLine";
import { RefreshCw } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";

/** A turn whose reply came back but a step it ran failed or wasn't allowed: done in part, not broken. The step's
 * own row still shows its error; the cause stays one click away. */
export function PartlyDoneRow({ cause, onRetry }: { cause: string; onRetry?: () => void }) {
  return (
    <div className="flex justify-start">
      <div className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct))]">
        <ChatNoticeLine warning headline={t("chat.error.partial")} detail={cause} detailLabel={t("chat.error.details")} />
        {onRetry && (
          <BuiButton size="sm" onClick={onRetry} className="mt-1.5 rounded-full border border-bui-orange/30 bg-transparent text-bui-warning shadow-none interaction:bg-bui-orange-tint">
            <RefreshCw size={12} /> {t("chat.retry")}
          </BuiButton>
        )}
      </div>
    </div>
  );
}
