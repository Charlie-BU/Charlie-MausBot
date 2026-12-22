import { BuiDivider } from "@/beautiful";
import { t } from "@/lib/i18n";
import { UNREAD_DIVIDER_FADE_MS } from "@/lib/unread-divider";
import { cn } from "@/lib/cn";

export function NewMessagesDivider({ fading, inGap = true }: { fading: boolean; inGap?: boolean }) {
  return (
    <div
      role="separator"
      aria-label={t("chat.newMessagesAria")}
      data-unread-divider
      className={cn(
        "grid ease-out transition-[grid-template-rows,opacity,margin-bottom] motion-reduce:transition-none",
        fading
          ? cn("grid-rows-[0fr] opacity-0", inGap ? "-mb-3" : "mb-0")
          : cn("grid-rows-[1fr] opacity-100", !inGap && "mb-3"),
      )}
      style={{ transitionDuration: `${UNREAD_DIVIDER_FADE_MS}ms` }}
    >
      <div className="min-h-0 overflow-hidden">
        <BuiDivider aria-hidden="true" className="animate-msg-in" labelClassName="font-medium text-bui-ink">
          {t("chat.newMessages")}
        </BuiDivider>
      </div>
    </div>
  );
}
