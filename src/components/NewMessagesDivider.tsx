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
        <div aria-hidden="true" className="animate-msg-in flex items-center gap-3 py-0.5">
          <span className="h-px flex-1 bg-linear-to-r from-transparent to-bui-brand/60 rtl:bg-linear-to-l" />
          <span className="text-[11px] font-medium leading-4 tracking-[0.04em] text-bui-brand-ink">
            {t("chat.newMessages")}
          </span>
          <span className="h-px flex-1 bg-linear-to-l from-transparent to-bui-brand/60 rtl:bg-linear-to-r" />
        </div>
      </div>
    </div>
  );
}
