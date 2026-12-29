import { useEffect, useRef, useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { BuiButton, BuiDropdown } from "@/beautiful";
import type { Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { peerLine } from "@/lib/peer-message";
import { citationPreviewText } from "@/lib/citations";
import { plainPreviewText } from "@/lib/plain-preview";

export type PinnedPreview = { id: string; sender: string; text: string };

export function pinnedPreview(messages: readonly Message[], pinnedId: string | undefined, botName: string, peers = true): PinnedPreview[] {
  const pinned = pinnedId ? messages.find((message) => message.id === pinnedId) : undefined;
  if (!pinned || pinned.kind !== "text") return [];
  const peer = peers ? peerLine(pinned) : null;
  const sender = pinned.role === "user" ? (peer?.name ?? t("chat.you")) : (pinned.from?.name ?? botName);
  const text = plainPreviewText(citationPreviewText(peer?.body ?? pinned.text ?? ""));
  return text ? [{ id: pinned.id, sender, text }] : [];
}

export function PinnedMessagesMenu({ pins, onJump, onUnpin, triggerClassName }: {
  pins: readonly PinnedPreview[];
  onJump: (messageId: string) => void;
  onUnpin?: (messageId: string) => void;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const empty = pins.length === 0;
  useEffect(() => {
    if (empty) setOpen(false);
  }, [empty]);
  if (empty) return null;

  const unpin = (messageId: string) => {
    if (pins.length === 1) {
      setOpen(false);
      const here = root.current;
      const beside = [...(here?.parentElement?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])]
        .filter((button) => !here?.contains(button) && button.checkVisibility?.() !== false);
      const comesAfter = (button: HTMLElement) => Boolean(here && here.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
      (beside.find(comesAfter) ?? beside.findLast((button) => !comesAfter(button)) ?? trigger.current)?.focus();
    }
    onUnpin?.(messageId);
  };

  return (
    <BuiDropdown
      open={open}
      onOpenChange={setOpen}
      rootRef={root}
      rootDataAttributes={{ "data-pinned-menu": "" }}
      align="end"
      menuWidth={320}
      initialFocus="first"
      menuLabel={t("chat.pinnedMessages")}
      menu={
        <>
          <div className="bui-menu-heading">{t("chat.pinnedMessages")}</div>
          {pins.map((pin) => (
            <div key={pin.id} className="flex items-start gap-1">
              <BuiButton
                variant="ghost"
                role="menuitem"
                data-glide-row=""
                data-pinned-jump={pin.id}
                title={t("chat.pinnedJump")}
                onClick={() => { close(); onJump(pin.id); }}
                className="bui-menu-item flex-1 flex-col items-start gap-0.5 py-1.5"
              >
                <span className="bui-action-detail truncate max-w-full">{pin.sender}</span>
                <span dir="auto" className="line-clamp-2 w-full [overflow-wrap:anywhere]">{pin.text}</span>
              </BuiButton>
              {onUnpin && (
                <BuiButton
                  variant="ghost"
                  role="menuitem"
                  data-glide-row=""
                  aria-label={t("chat.unpinMessage")}
                  title={t("chat.unpin")}
                  onClick={() => unpin(pin.id)}
                  className="bui-menu-item flex size-[30px] min-h-[30px] w-[30px] shrink-0 items-center justify-center p-0 text-bui-muted hover:text-bui-ink touch:size-10"
                >
                  <PinOff size={15} className="text-current" />
                </BuiButton>
              )}
            </div>
          ))}
        </>
      }
    >
      <BuiButton
        variant="ghost"
        ref={trigger}
        onClick={() => setOpen((shown) => !shown)}
        aria-label={t("chat.pinnedMessages")}
        title={t("chat.pinnedMessages")}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn("flex size-8 items-center justify-center rounded-full p-0 text-bui-muted hover:text-bui-ink aria-expanded:text-bui-brand", triggerClassName)}
      >
        <Pin size={16} />
      </BuiButton>
    </BuiDropdown>
  );
}
