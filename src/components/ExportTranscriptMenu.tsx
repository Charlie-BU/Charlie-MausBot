import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Share } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { cn } from "@/lib/cn";
import { useMenuMotion } from "./MenuMotion";
import { t } from "@/lib/i18n";
import {
  copyTranscriptToClipboard,
  downloadMarkdownTranscript,
  formatTranscriptMarkdown,
  slugifyTranscriptFilename,
} from "@/lib/export-transcript";
import type { Message } from "@/state/store";
import { MENU_HEADING, MENU_ITEM, MENU_SHEET } from "./menu-recipe";

export interface ExportTranscriptMenuProps {
  title: string;
  messages: readonly Message[];
  botName?: string;
  isGroup?: boolean;
  className?: string;
}

export function ExportTranscriptMenu({
  title,
  messages,
  botName,
  isGroup = false,
  className,
}: ExportTranscriptMenuProps) {
  const [open, setOpen] = useState(false);
  const motion = useMenuMotion(open);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
  }, []);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const hasMessages = messages && messages.length > 0;

  const handleCopy = async () => {
    if (!hasMessages) return;
    const markdown = formatTranscriptMarkdown({
      title,
      messages,
      botName,
      isGroup,
    });
    const success = await copyTranscriptToClipboard(markdown);
    setCopyFailed(!success);
    if (success) {
      setCopied(true);
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(false), 2_000);
    }
  };

  const handleDownload = () => {
    if (!hasMessages) return;
    const markdown = formatTranscriptMarkdown({
      title,
      messages,
      botName,
      isGroup,
    });
    const filename = slugifyTranscriptFilename(title);
    downloadMarkdownTranscript(filename, markdown);
    setOpen(false);
  };

  return (
    <div className="relative" ref={menuRef}>
      <BuiButton
        variant="ghost"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t("chat.export.label")}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex size-8 items-center justify-center rounded-full p-0 transition-colors hover:bg-bui-hover",
          open ? "text-bui-brand" : "text-bui-muted hover:text-bui-ink",
          className,
        )}
        title={t("chat.export.title")}
      >
        <Share size={18} />
      </BuiButton>

      {motion.shown && (
        <div
          role="menu"
          aria-label={t("chat.export.options")}
          className={cn("absolute end-0 top-full z-40 mt-1 w-[220px] overflow-hidden", MENU_SHEET, motion.className)} {...motion.exitProps}
        >
          <div className={MENU_HEADING}>
            {t("chat.export.menuTitle")}
          </div>

          {!hasMessages ? (
            <div className="px-2 py-1.5 text-[12px] text-bui-muted">
              {t("chat.export.empty")}
            </div>
          ) : (
            <>
              <BuiButton
                variant="ghost"
                role="menuitem"
                onClick={() => void handleCopy()}
                className={cn(MENU_ITEM, "h-auto font-normal text-bui-ink")}
              >
                {copied ? (
                  <Check size={16} className="shrink-0 text-bui-success" />
                ) : (
                  <Copy size={16} className="shrink-0 text-bui-muted" />
                )}
                <span className="flex-1 truncate">
                  {t(copied ? "chat.export.copiedToClipboard" : "chat.export.copy")}
                </span>
              </BuiButton>

              {copyFailed && (
                <div role="status" className="px-2 py-1.5 text-[12px] text-bui-muted">
                  {t("chat.export.clipboardUnavailable")}
                </div>
              )}

              <BuiButton
                variant="ghost"
                role="menuitem"
                onClick={handleDownload}
                className={cn(MENU_ITEM, "h-auto font-normal text-bui-ink")}
              >
                <Download size={16} className="shrink-0 text-bui-muted" />
                <span className="flex-1 truncate">{t("chat.export.download")}</span>
              </BuiButton>
            </>
          )}
        </div>
      )}
    </div>
  );
}
