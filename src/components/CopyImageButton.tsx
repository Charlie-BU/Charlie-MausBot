import { Check, Copy } from "lucide-react";
import { BuiButton } from "@/beautiful";
import type { CopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export function CopyImageButton({ name, state, copy, supported, mac }: {
  name: string; state: CopyFeedback; copy: () => void; supported: boolean; mac: boolean;
}) {
  const label = state === "copied"
    ? t("attach.imageCopied")
    : state === "failed"
      ? t("attach.copyImageFailed")
      : t("attach.copyImage");
  return (
    <BuiButton
      variant="ghost"
      role="menuitem"
      data-glide-row=""
      onClick={copy}
      disabled={!supported}
      className="bui-menu-item"
      aria-label={state === "idle" ? t("attach.copyImageAria", { name }) : label}
      aria-keyshortcuts={mac ? "Meta+C" : "Control+C"}
      title={label}
    >
      {state === "copied" ? <Check size={15} className="shrink-0 text-bui-success" /> : <Copy size={15} className="shrink-0 text-bui-muted" />}
      <span className="min-w-0 flex-1 truncate" aria-live="polite">{label}</span>
      <kbd aria-hidden="true" className="bui-kbd ms-auto">{mac ? "⌘C" : "Ctrl+C"}</kbd>
    </BuiButton>
  );
}
