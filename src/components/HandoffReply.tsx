import { ArrowUpRight, Check, ChevronDown } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { BuiButton, BuiCard, BuiCollapse } from "@/beautiful";
import type { Bot, Message } from "@/state/store";
import { handoffResult, stripMarkdownPreview } from "@/lib/handoff-result";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { BotAvatar } from "./Avatar";
import { MessageAttachmentGallery } from "./AttachmentGallery";
import { ChatMarkdown } from "./ChatMarkdown";

interface HandoffHeader {
  avatar: ReactNode;
  label: string;
  title: string;
  onOpen: () => void;
  failed?: boolean;
  buttonProps?: Record<`data-${string}`, string>;
}

/** The files a hand-off passed to a teammate, or a teammate returned with its result, under the row that says so. */
function HandoffFiles({ message, threadId }: { message: Message; threadId?: string }) {
  if (!threadId || !message.attachments?.some((attachment) => attachment.kind !== "audio")) return null;
  return <div data-handoff-files className="max-w-[min(38rem,100%)] px-1"><MessageAttachmentGallery text="" attachments={message.attachments} message={{ threadId, messageId: message.id }} className="mb-0" /></div>;
}

export function HandoffReply({ message, threadId, header }: {
  message: Message;
  threadId?: string;
  header: HandoffHeader;
}) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const bodyId = useId();
  const files = <HandoffFiles message={message} threadId={threadId} />;
  const result = handoffResult(message);
  const doneWhen = message.doneWhen?.trim();
  const markdownMessage = threadId ? { threadId, messageId: message.id } : undefined;

  if (doneWhen) {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <div className="w-fit max-w-[min(38rem,100%)] overflow-hidden rounded-bui-card bg-bui-inset shadow-bui-hairline">
          <BuiButton
            variant="ghost"
            size="sm"
            {...header.buttonProps}
            onClick={header.onOpen}
            title={header.title}
            className={cn(
              "flex h-auto w-full items-center justify-start gap-2 rounded-none px-3 py-2 text-start text-[12.5px] font-normal text-bui-muted shadow-none hover:bg-bui-hover hover:text-bui-ink",
              header.failed && "text-bui-danger hover:text-bui-danger",
            )}
          >
            {header.avatar}
            <span className={cn("min-w-0 truncate font-medium", header.failed ? "text-bui-danger" : "text-bui-ink")}>{header.label}</span>
            <ArrowUpRight size={12} aria-hidden="true" className="ms-auto shrink-0 text-bui-faint rtl:-scale-x-100" />
          </BuiButton>
          <div className="flex items-center gap-1.5 border-t border-dashed border-bui-line px-3 py-1.5 text-[12px] text-bui-muted">
            <Check size={11} aria-hidden="true" className="shrink-0 text-bui-faint" />
            <p data-handoff-done-when className="min-w-0 truncate" title={doneWhen}>
              {t("chat.handoffDoneWhen", { criteria: doneWhen })}
            </p>
          </div>
        </div>
        {files}
      </div>
    );
  }

  if (!result) {
    const row = (
      <BuiButton
        variant="ghost"
        size="sm"
        {...header.buttonProps}
        onClick={header.onOpen}
        title={header.title}
        className={cn(
          "inline-flex h-auto max-w-full items-center gap-2 rounded-bui-control px-2.5 py-1.5 text-[12.5px] font-normal shadow-bui-hairline",
          header.failed
            ? "bg-bui-red-tint text-bui-danger shadow-[0_0_0_1px_color-mix(in_oklch,var(--b-red)_28%,transparent)] hover:bg-bui-red-tint hover:text-bui-danger"
            : "bg-bui-inset text-bui-muted hover:bg-bui-hover hover:text-bui-ink",
        )}
      >
        {header.avatar}
        <span className="max-w-[480px] truncate">{header.label}</span>
        <ArrowUpRight size={12} aria-hidden="true" className="shrink-0 opacity-70 rtl:-scale-x-100" />
      </BuiButton>
    );
    return message.attachments?.length
      ? <div className="flex flex-col items-start gap-1.5">{row}{files}</div>
      : <div className="flex justify-start">{row}</div>;
  }

  const fullBody = message.tool?.output?.trim() || result.preview;
  const cleanPreview = stripMarkdownPreview(result.preview) || result.preview;
  const expandable = result.more !== null;

  return (
    <div className="flex w-full flex-col items-start gap-1.5" data-handoff-reply={message.roomRequest?.id}>
      <BuiCard
        size="sm"
        className={cn(
          "bui-handoff-card overflow-hidden",
          expandable ? "w-[min(38rem,100%)]" : "w-fit max-w-[min(38rem,100%)]",
        )}
        title={
          <>
            {header.avatar}
            <span className={cn("min-w-0 truncate", header.failed ? "text-bui-danger" : "text-bui-ink")}>
              {header.label}
            </span>
          </>
        }
        extra={
          <>
            <BuiButton
              variant="ghost"
              size="xs"
              {...header.buttonProps}
              onClick={header.onOpen}
              title={header.title}
              aria-label={header.title}
              className={cn(
                "h-6 rounded-md px-2 text-[11.5px] font-normal text-bui-muted hover:text-bui-ink",
                header.failed && "text-bui-danger hover:text-bui-danger",
              )}
            >
              <span>{t("chat.page.open")}</span>
              <ArrowUpRight size={11} aria-hidden="true" className="rtl:-scale-x-100" />
            </BuiButton>
            {expandable && (
              <BuiButton
                ref={toggleRef}
                variant="ghost"
                size="xs"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen((value) => !value)}
                className="h-6 rounded-md px-2 text-[11.5px] font-medium text-bui-muted hover:text-bui-ink"
              >
                <span>{open ? t("chat.showLess") : t("usage.page.more")}</span>
                <ChevronDown size={12} aria-hidden="true" className={cn("bui-handoff-chevron", open && "is-open")} />
              </BuiButton>
            )}
          </>
        }
      >
        {!expandable ? (
          <div className="bui-handoff-md px-3 py-2 text-[13px] text-bui-ink">
            <ChatMarkdown text={fullBody} message={markdownMessage} />
          </div>
        ) : (
          <>
            <BuiCollapse open={!open} durationMs={260} className="bui-handoff-preview-collapse">
              <BuiButton
                variant="text"
                onClick={() => {
                  setOpen(true);
                  toggleRef.current?.focus({ preventScroll: true });
                }}
                className="flex h-auto w-full cursor-pointer items-center justify-start rounded-none px-3 py-2.5 text-start text-[13px] font-normal leading-[1.5] text-bui-muted shadow-none hover:bg-bui-hover hover:text-bui-ink hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bui-brand"
              >
                <span dir="auto" className="block min-w-0 flex-1 truncate">{cleanPreview}</span>
              </BuiButton>
            </BuiCollapse>
            <BuiCollapse open={open} id={bodyId} durationMs={260} className="bui-handoff-body-collapse">
              <div className="bui-scroll bui-handoff-md max-h-[26rem] overflow-y-auto px-3.5 py-2.5 text-bui-ink">
                <ChatMarkdown text={fullBody} message={markdownMessage} />
              </div>
            </BuiCollapse>
          </>
        )}
      </BuiCard>
      {files}
    </div>
  );
}

export function HandoffChip({ message, bots, title, onClick, threadId }: { message: Message; bots: readonly Bot[]; title: string; onClick: () => void; threadId?: string }) {
  const comm = message.comm;
  if (!comm || !message.tool) return null;
  const withBot = bots.find((bot) => bot.id === comm.withBotId);
  const avatar = <BotAvatar bot={withBot ?? { name: comm.withName, color: comm.withColor }} state="happy" size={17} animated={false} />;
  return (
    <HandoffReply
      message={message}
      threadId={threadId}
      header={{
        avatar,
        label: message.tool.name,
        title,
        onOpen: onClick,
        failed: message.tool.ok === false,
      }}
    />
  );
}
