import { ArrowUp } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { cn } from "@/lib/cn";

export function ComposerSendButton({ label, title, disabled, onSend }: {
  label: string;
  title: string;
  disabled: boolean;
  onSend: () => void;
}) {
  return (
    <BuiButton
      variant="primary"
      onClick={onSend}
      disabled={disabled}
      aria-label={label}
      title={title}
      className={cn(
        "touch-hit size-8 shrink-0 rounded-full p-0 max-md:size-9",
        "enabled:active:scale-95 disabled:cursor-default disabled:opacity-35",
      )}
    >
      <ArrowUp size={16} strokeWidth={1.75} absoluteStrokeWidth />
    </BuiButton>
  );
}
