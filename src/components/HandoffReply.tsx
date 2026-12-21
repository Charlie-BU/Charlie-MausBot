import { ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { BuiButton } from "@/beautiful";
import type { Bot, Message } from "@/state/store";
import { handoffResult } from "@/lib/handoff-result";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { BotAvatar } from "./Avatar";
import { MessageAttachmentGallery } from "./AttachmentGallery";

/** The files a hand-off passed to a teammate, or a teammate returned with its result, under the row that says so. */
function HandoffFiles({ message, threadId }: { message: Message; threadId?: string }) {
  if (!threadId || !message.attachments?.some((attachment) => attachment.kind !== "audio")) return null;
  return <div data-handoff-files className="max-w-[min(38rem,100%)] px-1"><MessageAttachmentGallery text="" attachments={message.attachments} message={{ threadId, messageId: message.id }} className="mb-0" /></div>;
}

export function HandoffReply({ message, threadId, children }: { message: Message; threadId?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const files = <HandoffFiles message={message} threadId={threadId} />;
  const result = handoffResult(message);
  const doneWhen = message.doneWhen?.trim();
  if (doneWhen) {
    return (
      <div className="flex flex-col items-start gap-1">
        {children}
        {files}
        <p data-handoff-done-when className="max-w-[min(38rem,100%)] truncate px-3 text-[12px] text-bui-muted" title={doneWhen}>
          {t("chat.handoffDoneWhen", { criteria: doneWhen })}
        </p>
      </div>
    );
  }
  if (!result) return message.attachments?.length ? <div className="flex flex-col items-start gap-1">{children}{files}</div> : <div className="flex justify-start">{children}</div>;
  return (
    <div className="flex flex-col items-start gap-1" data-handoff-reply={message.roomRequest?.id}>
      {children}
      {result.more === null
        ? <p className="max-w-[min(38rem,100%)] rounded-xl border border-bui-line bg-bui-surface px-3 py-1.5 text-[13px] break-words text-bui-muted">{result.preview}</p>
        : (
          <div className={cn("w-fit max-w-full rounded-xl border border-bui-line bg-bui-surface text-[13px]", open && "w-[min(38rem,100%)]")}>
            <BuiButton variant="text" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((value) => !value)}
              className="flex h-auto w-full cursor-pointer items-center justify-start gap-2 rounded-xl px-3 py-1.5 text-start text-[13px] font-normal text-bui-muted shadow-none hover:no-underline interaction:bg-bui-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bui-brand">
              <span className="min-w-0 max-w-[34rem] truncate">{result.preview}</span>
              <ChevronRight size={13} className={cn("ms-auto shrink-0 motion-safe:transition-transform motion-safe:duration-200", open && "rotate-90")} aria-hidden="true" />
            </BuiButton>
            <div id={bodyId} inert={!open} aria-hidden={!open || undefined}
              className={cn("grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200 motion-safe:ease-in-out", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
              <div className="min-h-0 min-w-0 overflow-clip">
                <p className="bui-scroll max-h-80 overflow-auto border-t border-bui-line px-3 py-2 whitespace-pre-wrap break-words text-bui-ink">{result.more}</p>
              </div>
            </div>
          </div>
        )}
      {files}
    </div>
  );
}

/** A row about a teammate's work elsewhere (a chat or a room): a pill with their avatar and the row's name, and their reply under it. */
export function HandoffChip({ message, bots, title, onClick, threadId }: { message: Message; bots: readonly Bot[]; title: string; onClick: () => void; threadId?: string }) {
  const comm = message.comm;
  if (!comm || !message.tool) return null;
  const withBot = bots.find((bot) => bot.id === comm.withBotId);
  return (
    <HandoffReply message={message} threadId={threadId}>
      <BuiButton size="sm" onClick={onClick} title={title} className={cn("rounded-full text-bui-muted", message.tool.ok === false && "text-bui-danger")}>
        <BotAvatar bot={withBot ?? { name: comm.withName, color: comm.withColor }} state="happy" size={16} animated={false} />
        <span className="max-w-[480px] truncate">{message.tool.name}</span>
        <ChevronRight size={13} />
      </BuiButton>
    </HandoffReply>
  );
}
