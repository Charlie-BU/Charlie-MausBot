import { Reply, X } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { cn } from "@/lib/cn";
import { peerLine } from "@/lib/peer-message";
import { replyAuthor, replySnippet } from "@/lib/replies";
import { t } from "@/lib/i18n";
import type { Message } from "@/state/store";

export function ReplyQuote({
  message,
  fallbackName,
  onJump,
  onClear,
  compact = false,
  inverse = false,
}: {
  message: Message;
  fallbackName?: string;
  onJump?: () => void;
  onClear?: () => void;
  compact?: boolean;
  inverse?: boolean;
}) {
  const name = replyAuthor(message, fallbackName);
  const body = (
    <>
      <Reply size={compact ? 14 : 15} strokeWidth={1.5} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />
      <span className="sr-only">{t("chat.reply.replyingTo", { name })}: </span>
      <span aria-hidden="true" className={cn("shrink-0 font-medium", !inverse && "text-bui-ink")}>{name}</span>
      <span dir="auto" className="min-w-0 flex-1 truncate">{replySnippet(peerLine(message)?.body ?? message.text ?? "")}</span>
    </>
  );
  return (
    <div data-reply-quote className={cn(
      "flex min-w-0 items-center gap-2 rounded-2xl",
      inverse ? "bg-[rgb(255_255_255/0.16)] text-[rgb(255_255_255)]" : "bg-bui-hover text-bui-muted",
      compact ? "py-1 ps-2.5 pe-2 text-[13px] leading-5" : "py-1.5 ps-3 pe-1.5 text-[13px] leading-5",
    )}>
      {onJump ? (
        <BuiButton variant="text" onClick={onJump} className={cn("flex min-w-0 flex-1 items-center justify-start gap-2 rounded-xl text-start text-[13px] font-normal hover:no-underline", inverse ? "text-[rgb(255_255_255)]" : "text-bui-muted hover:text-bui-ink")} title={t("chat.reply.jump")}>
          {body}
        </BuiButton>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2">{body}</div>
      )}
      {onClear && (
        <BuiButton variant="ghost" size="xs" onClick={onClear} aria-label={t("chat.reply.cancel")} className="size-6 shrink-0 rounded-full p-0 text-bui-faint hover:text-bui-ink">
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </BuiButton>
      )}
    </div>
  );
}

export function ComposerReplyStrip({
  message,
  fallbackName,
  onClear,
}: {
  message: Message;
  fallbackName?: string;
  onClear?: () => void;
}) {
  const who = t("chat.reply.replyingTo", { name: replyAuthor(message, fallbackName) });
  const excerpt = replySnippet(peerLine(message)?.body ?? message.text ?? "");
  return (
    <div
      role="group"
      aria-label={who}
      title={who}
      data-composer-reply=""
      className="mb-[var(--composer-reply-gap,6px)] flex min-w-0 items-center gap-2 rounded-2xl bg-bui-hover py-1.5 ps-3 pe-1.5 text-[13px] leading-5 text-bui-muted"
    >
      <Reply size={15} strokeWidth={1.5} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />
      <span className="sr-only">{who}: </span>
      <span dir="auto" className="min-w-0 flex-1 truncate">{excerpt}</span>
      {onClear && (
        <BuiButton
          variant="ghost"
          size="xs"
          onClick={onClear}
          aria-label={t("chat.reply.cancel")}
          title={t("chat.reply.cancel")}
          className="size-6 shrink-0 rounded-full p-0 text-bui-faint hover:text-bui-ink"
        >
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </BuiButton>
      )}
    </div>
  );
}
