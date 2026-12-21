import { useEffect, useState } from "react";
import { BuiButton, BuiModal } from "@/beautiful";
import { api, type Message } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { replyAuthor } from "@/lib/replies";
import { ReplyQuote } from "../ReplyQuote";
import { ChatMarkdown } from "../ChatMarkdown";

type Source = { message: Message; onActivePath: boolean };

export function UnloadedReplyQuote({ threadId, messageId, botName, inverse, canJump, pending, onJump }: {
  threadId: string; messageId: string; botName: string; inverse: boolean;
  canJump: boolean; pending: boolean; onJump: () => void;
}) {
  const generation = useStoreSelector(state => state.transcriptGeneration[threadId] ?? 0);
  const [loaded, setLoaded] = useState<{ generation: number; source: Source }>();
  const [open, setOpen] = useState(false);
  const source = loaded?.generation === generation ? loaded.source : undefined;
  useEffect(() => {
    const controller = new AbortController();
    void api<Source>(`/api/threads/${threadId}/messages?view=quote&around=${encodeURIComponent(messageId)}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setLoaded({ generation, source: result }); })
      .catch(() => {});
    return () => controller.abort();
  }, [threadId, messageId, generation]);

  if (!source) return canJump && <BuiButton variant="link" disabled={pending}
    className="mb-2 block text-start text-[13px] underline"
    onClick={onJump}>{t("chat.reply.jump")}</BuiButton>;

  const name = replyAuthor(source.message, botName);
  return <div className="mb-2">
    <ReplyQuote message={source.message} fallbackName={botName} compact inverse={inverse} onJump={() => {
      if (source.onActivePath && canJump) {
        if (!pending) onJump();
      } else setOpen(true);
    }} />
    <BuiModal topLayer inline open={open} onClose={() => setOpen(false)} title={name} ariaLabel={t("chat.citation.quoted")} closeLabel={t("common.close")} width={576}>
      <ChatMarkdown text={source.message.text ?? ""} message={{ threadId, messageId }} />
    </BuiModal>
  </div>;
}
