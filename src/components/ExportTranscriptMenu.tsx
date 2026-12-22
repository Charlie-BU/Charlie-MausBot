import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Share } from "lucide-react";
import { BuiButton, BuiDropdown } from "@/beautiful";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  copyTranscriptToClipboard,
  downloadMarkdownTranscript,
  formatTranscriptMarkdown,
  slugifyTranscriptFilename,
} from "@/lib/export-transcript";
import type { Message } from "@/state/store";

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
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
  }, []);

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
    <BuiDropdown
      open={open}
      onOpenChange={setOpen}
      align="end"
      menuWidth={220}
      menuLabel={t("chat.export.options")}
      menu={
        <>
          <div className="bui-menu-heading">
            {t("chat.export.menuTitle")}
          </div>

          {!hasMessages ? (
            <div className="bui-menu-empty">
              {t("chat.export.empty")}
            </div>
          ) : (
            <>
              <BuiButton
                variant="ghost"
                role="menuitem"
                data-glide-row=""
                onClick={() => void handleCopy()}
                className="bui-menu-item"
              >
                {copied ? (
                  <Check size={15} className="shrink-0 text-bui-success" />
                ) : (
                  <Copy size={15} className="shrink-0 text-bui-muted" />
                )}
                <span className="flex-1 truncate">
                  {t(copied ? "chat.export.copiedToClipboard" : "chat.export.copy")}
                </span>
              </BuiButton>

              {copyFailed && (
                <div role="status" className="px-2.5 py-1.5 text-[12px] text-bui-muted">
                  {t("chat.export.clipboardUnavailable")}
                </div>
              )}

              <BuiButton
                variant="ghost"
                role="menuitem"
                data-glide-row=""
                onClick={handleDownload}
                className="bui-menu-item"
              >
                <Download size={15} className="shrink-0 text-bui-muted" />
                <span className="flex-1 truncate">{t("chat.export.download")}</span>
              </BuiButton>
            </>
          )}
        </>
      }
    >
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
    </BuiDropdown>
  );
}
