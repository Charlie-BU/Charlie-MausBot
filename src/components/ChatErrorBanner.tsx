import { BuiButton } from "@/beautiful";
import { ChatNoticeLine } from "./ChatNoticeLine";
import { X } from "lucide-react";
import { t } from "@/lib/i18n";
import { plainErrorLine } from "@/lib/plain-error";
import type { AppState } from "@/state/store";
import { useTeamPeople } from "@/state/team-people";

export function ChatNotice({ notice }: { notice: AppState["notice"] }) {
  if (!notice) return null;
  return (
    <div className="w-full px-5">
      <div role="status" className="mb-2 py-1 font-mono text-[13px] text-bui-muted">
        {notice.kind === "note"
          ? notice.text
          : notice.kind === "bot-gone"
            ? t("thread.botGone")
            : notice.botName ? t("thread.goneShowing", { name: notice.botName }) : t("thread.gone")}
      </div>
    </div>
  );
}

export function ChatErrorBanner({ message, onDismiss }: { message: string | null; onDismiss: () => void }) {
  const member = useTeamPeople()?.admin === false;
  if (!message) return null;
  const plain = plainErrorLine(message) ?? (member && message.startsWith("forbidden:") ? t("serverError.chat.ownerOrAdmin") : undefined);
  return (
    <div className="w-full px-5">
      <div role="alert" className="mb-2 flex items-start gap-2 py-1 font-mono text-[13px] text-danger">
        <div className="min-w-0 flex-1 break-words">
          <ChatNoticeLine headline={plain ?? message} detail={plain ? message : undefined} detailLabel={t("chat.error.details")} />
        </div>
        <BuiButton
          variant="ghost"
          danger
          size="xs"
          onClick={onDismiss}
          aria-label={t("chat.error.dismiss")}
          title={t("chat.error.dismiss")}
          icon={<X size={13} />}
          className="size-6 shrink-0 rounded p-0"
        />
      </div>
    </div>
  );
}
