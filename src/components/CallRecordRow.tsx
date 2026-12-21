import { OverlayPresence } from "@/components/ModalPresence";
import { useMemo, useState } from "react";
import { AudioLines, ChevronRight } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { formatCallDuration } from "../../shared/live-call";
import { callRecordIsPartial, callRecordLines } from "@/lib/call-record";
import { intlLocale, t } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { CallLineItem, CallSheet } from "./CallSheet";

export function CallRecordRow({ message, transcript, botName, threadId, busy, hasMore }: {
  message: Message;
  transcript: readonly Message[];
  botName: string;
  threadId?: string;
  busy: boolean;
  hasMore: boolean;
}) {
  const [open, setOpen] = useState(false);
  const call = message.call;
  const callId = call?.callId;
  const lines = useMemo(() => (callId === undefined ? [] : callRecordLines(transcript, callId)), [transcript, callId]);
  if (!call) return null;
  const title = call.title?.trim() || t("chat.callRecord.title", { name: botName });
  const duration = formatCallDuration(call.seconds);
  const partial = callRecordIsPartial(transcript, call, hasMore);
  // A labelled group, not a <section>: a named section is a landmark, and every call would add one.
  // The title line is the button a keyboard reaches, since a list cannot sit inside a button.
  return (
    <>
      <div
        role="group"
        data-testid="call-record"
        aria-label={t("chat.callRecord.label", { title, duration })}
        title={new Date(call.endedAt).toLocaleString(intlLocale())}
        onClick={() => setOpen(true)}
        className="mx-auto flex w-fit max-w-[min(32rem,90%)] cursor-pointer flex-col items-center gap-1 rounded-2xl border border-bui-line bg-bui-surface px-4 py-2 text-[13px] text-bui-muted transition-colors hover:border-bui-strong interaction:bg-bui-hover"
      >
        <BuiButton
          variant="text"
          aria-haspopup="dialog"
          aria-label={t("chat.callRecord.open", { title })}
          className="flex h-auto max-w-full items-center gap-2 rounded-md p-0 text-[13px] font-normal text-bui-muted shadow-none hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bui-brand"
        >
          <AudioLines size={14} aria-hidden="true" className="shrink-0 text-bui-brand" />
          <span className="min-w-0 truncate font-medium text-bui-ink">{title}</span>
          <span className="shrink-0 tabular-nums">{`· ${duration}`}</span>
          <ChevronRight size={13} aria-hidden="true" className="-me-1 shrink-0 text-bui-faint" />
        </BuiButton>
        {lines.length > 0 && (
          <ul className="flex max-w-full min-w-0 flex-col gap-0.5 text-[13px]">
            {lines.map((line) => <CallLineItem key={line.id} line={line} busy={busy} />)}
          </ul>
        )}
        {partial && <p className="max-w-full text-center text-[12px] text-bui-faint">{t("chat.callRecord.partial")}</p>}
      </div>
      <OverlayPresence>{open && (
        <CallSheet
          message={message}
          transcript={transcript}
          botName={botName}
          threadId={threadId}
          busy={busy}
          partial={partial}
          onClose={() => setOpen(false)}
        />
      )}</OverlayPresence>
    </>
  );
}
