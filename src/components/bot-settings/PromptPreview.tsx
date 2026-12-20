import { BuiButton, BuiCard, BuiDisclosure } from "@/beautiful";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";

export interface PromptPreviewData {
  sections: Array<{ id: string; label: string; text: string; bytes: number }>;
  totalBytes: number;
  approxTokens: number;
  note: string;
}

export function PromptPreview({
  data,
  error,
  open,
  onToggle,
}: {
  data: PromptPreviewData | null;
  error?: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <BuiCard>
      <BuiButton data-glide-row="" variant="ghost"
        onClick={onToggle}
        aria-expanded={open}
        className="bui-menu-item flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="text-[14px] font-semibold text-bui-ink">
          {data
            ? t("botOverview.promptPreviewCount", { bytes: data.totalBytes.toLocaleString(intlLocale()), tokens: data.approxTokens.toLocaleString(intlLocale()) })
            : t("botOverview.promptPreview")}
        </span>
        <ChevronDown size={16} className={cn("shrink-0 text-bui-muted transition-transform", open && "rotate-180")} />
      </BuiButton>

      {open && !data && error && (
        <div className="mt-3 text-[13px] text-bui-muted">{t("botOverview.promptError")}</div>
      )}

      {open && !data && !error && <div className="mt-3 text-[13px] text-bui-muted">{t("botOverview.loading")}</div>}

      {open && data && (
        <div className="mt-3 flex flex-col gap-2">
          {data.sections.map((section) => (
            <BuiDisclosure key={section.id} className="rounded-bui-control border border-bui-line bg-bui-inset px-3 py-2" triggerClassName="w-full" summary={<span className="flex items-center justify-between gap-3 text-bui-ink"><span>{section.label}</span>
                <span className="shrink-0 tabular-nums text-bui-muted">{t("botOverview.bytes", { count: section.bytes.toLocaleString(intlLocale()) })}</span></span>}>
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-bui-ink">
                {section.text}
              </pre>
            </BuiDisclosure>
          ))}
          {data.note && <div className="text-[11px] text-bui-muted">{data.note}</div>}
        </div>
      )}
    </BuiCard>
  );
}
