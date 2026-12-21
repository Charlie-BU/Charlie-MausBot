import { Code, Eye } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ACTION_ICON } from "@/components/MessageActions";

export interface RawToggleActionProps {
  active: boolean;
  onToggle: () => void;
  className?: string;
}

export function RawToggleAction({ active, onToggle, className }: RawToggleActionProps) {
  const label = t(active ? "chat.showRenderedMarkdown" : "chat.showRawMarkdown");
  return (
    <BuiButton
      variant="ghost"
      size="xs"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        "size-7 rounded-md p-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100",
        active
          ? "bg-bui-hover text-bui-brand opacity-100"
          : "text-bui-muted opacity-0 hover:bg-bui-hover hover:text-bui-ink",
        className,
      )}
    >
      {active ? <Eye {...ACTION_ICON} aria-hidden="true" /> : <Code {...ACTION_ICON} aria-hidden="true" />}
    </BuiButton>
  );
}

export interface RawMarkdownViewProps {
  text: string;
  className?: string;
}

/** Security: React escapes the source. */
export function RawMarkdownView({ text, className }: RawMarkdownViewProps) {
  return (
    <pre
      dir="auto"
      data-testid="raw-markdown-view"
      tabIndex={0}
      className={cn(
        "max-h-[36rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-bui-line bg-bui-inset p-3 font-mono text-[13px] leading-relaxed text-bui-ink select-text",
        className,
      )}
    >
      {text}
    </pre>
  );
}
