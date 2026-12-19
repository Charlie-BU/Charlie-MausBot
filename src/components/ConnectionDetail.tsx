import { BuiAction, BuiButton } from "@/beautiful";
import { useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export const addressPreview = (value: string): string => {
  if (value.length <= 3) return "…";
  if (value.length < 10) return `${value.slice(0, 3)}…`;
  if (value.length < 17) return `${value.slice(0, 4)}…${value.slice(-3)}`;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
};

export function ConnectionDetail({ label, value }: { label: string; value: string }) {
  const [revealed, setRevealed] = useState(false);
  const { state: copyState, copy } = useCopyFeedback(value);

  return (
    <div className="flex items-center gap-3 rounded-bui-control bg-bui-inset px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-medium uppercase tracking-wide text-bui-muted">{label}</div>
        <div className="mt-0.5 truncate font-mono text-[12px] text-bui-ink">
          {revealed ? value : addressPreview(value)}
        </div>
      </div>
      <BuiButton size="sm"
        onClick={() => setRevealed((current) => !current)}
        className="shrink-0"
      >
        {t(revealed ? "connectionDetail.hide" : "connectionDetail.reveal")}
      </BuiButton>
      <BuiAction kind="icon"
        onClick={copy}
        aria-label={copyState === "failed" ? t("common.copyFailed") : t("connectionDetail.copy", { label })}
      >
        {copyState === "copied" ? <Check size={13} className="text-bui-success" /> : copyState === "failed" ? <X size={13} className="text-bui-danger" /> : <Copy size={13} />}
      </BuiAction>
    </div>
  );
}
