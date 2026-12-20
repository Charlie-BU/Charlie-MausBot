import { BuiButton, BuiCard, BuiSkeleton, GlideMenu } from "@/beautiful";
import { useState } from "react";
import { ChevronRight, Circle, ListChecks, Network, ShieldCheck, Sparkles } from "lucide-react";

import type { BotOverview } from "@/lib/bot-overview-types";
import { t } from "@/lib/i18n";
import { whenLabel } from "@/lib/schedule-label";
import { overviewLineText, overviewRoutineText, recentChangeText } from "@/lib/bot-overview-text";
import type { BotSettingsSection } from "@/state/store";
import { PromptPreview, type PromptPreviewData } from "./PromptPreview";

export function OverviewSection({
  overview,
  refreshError,
  prompt,
  promptError,
  onOpen,
  onSetup,
}: {
  overview: BotOverview | null;
  refreshError?: boolean;
  prompt: PromptPreviewData | null;
  promptError?: boolean;
  onOpen: (section: BotSettingsSection) => void;
  onSetup?: () => void;
}) {
  const [promptOpen, setPromptOpen] = useState(false);

  if (!overview) {
    return <BuiSkeleton label={t("botOverview.loading")} />;
  }

  const setup = overview.setup ?? [];
  const remaining = setup.filter((step) => !step.done);
  const setupLabel = (id: string, fallback: string) => t(`botOverview.setup.${id}` as never) || fallback;

  return (
    <div className="flex flex-col gap-4">
      {refreshError && (
        <div className="rounded-bui-control bg-bui-inset px-3 py-2 text-[13px] text-bui-muted">
          {t("botOverview.refreshError")}
        </div>
      )}

      {remaining.length > 0 && (
        <BuiCard>
          <div className="text-[14px] font-semibold text-bui-ink">{t("botSetup.ideas")}</div>
          <p className="mt-1 text-[13px] text-bui-muted">{t("botSetup.optional")}</p>
          <GlideMenu><ul className="mt-2 flex flex-col gap-1">
            {remaining.map((step) => (
              <li key={step.id}>
                {!step.section ? (
                  <div className="flex items-center gap-2.5 px-1 py-1 text-[13px] text-bui-ink">
                    <Circle aria-hidden="true" size={14} className="shrink-0 text-bui-muted" />
                    <span>{setupLabel(step.id, step.label)}</span>
                  </div>
                ) : (
                  <BuiButton data-glide-row="" variant="ghost"
                    onClick={() => onOpen(step.section!)}
                    className="bui-menu-item gap-2.5 px-1"
                  >
                    <Circle aria-hidden="true" size={14} className="shrink-0 text-bui-muted" />
                    <span className="flex-1">{setupLabel(step.id, step.label)}</span>
                    <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-bui-muted rtl:-scale-x-100" />
                  </BuiButton>
                )}
              </li>
            ))}
          </ul></GlideMenu>
          {onSetup && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-bui-soft pt-3">
              <BuiButton variant="primary" size="sm"
                onClick={onSetup}
              >
                <Sparkles size={14} /> {t("botSetup.withBot")}
              </BuiButton>
              <span className="min-w-0 flex-1 basis-36 text-[12px] text-bui-muted">{t("botSetup.help")}</span>
            </div>
          )}
        </BuiCard>
      )}

      <BuiCard bodyClassName="divide-y divide-bui-soft p-0">
        <div className="p-3.5">
          <div className="text-[14px] font-semibold text-bui-ink">{overview.who.name}</div>
          {overview.who.title && <div className="mt-0.5 text-[13px] text-bui-muted">{overview.who.title}</div>}
          {overview.who.blurb && <p className="mt-2 text-[13px] leading-relaxed text-bui-ink">{overview.who.blurb}</p>}
          {overview.who.soulLead && (
            <div className="mt-3 rounded-bui-control bg-bui-inset px-3 py-2.5">
              <p className="text-[13px] leading-relaxed text-bui-muted">{overview.who.soulLead}</p>
              <BuiButton variant="text"
                onClick={() => onOpen("soul")}
                className="mt-1.5 rounded-bui-chip text-[12px] font-medium text-bui-link hover:underline"
              >
                {t("botOverview.readAll")}
              </BuiButton>
            </div>
          )}
        </div>

        <div className="p-3.5">
          <h4 className="flex items-center gap-2 text-[13px] font-semibold"><ListChecks size={15} aria-hidden className="text-bui-muted" />{t("botOverview.does")}</h4>
          {overview.does.length === 0 ? (
            <p className="mt-1 ps-[23px] text-[13px] text-bui-muted">{t("botOverview.doesEmpty")}</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1 ps-[23px] text-[13px] leading-relaxed text-bui-muted">
              {overview.does.map((line, i) => (
                <li key={i}>{overviewRoutineText(overview.doesRoutines?.[i]) ?? overviewLineText(line)}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-3.5">
          <h4 className="flex items-center gap-2 text-[13px] font-semibold"><Network size={15} aria-hidden className="text-bui-muted" />{t("botOverview.canReach")}</h4>
          {overview.reaches.length === 0 ? (
            <p className="mt-1 ps-[23px] text-[13px] text-bui-muted">{t("botOverview.reachEmpty")}</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1 ps-[23px] text-[13px] leading-relaxed text-bui-muted">
              {overview.reaches.map((line, i) => (
                <li key={i}>{overviewLineText(line, overview.managedSections)}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-3.5">
          <h4 className="flex items-center gap-2 text-[13px] font-semibold"><ShieldCheck size={15} aria-hidden className="text-bui-muted" />{t("botOverview.wont")}</h4>
          <ul className="mt-2 flex flex-col gap-1 ps-[23px] text-[13px] leading-relaxed text-bui-muted">
            {overview.wont.map((line, i) => (
              <li key={i}>{overviewLineText(line, overview.managedSections)}</li>
            ))}
          </ul>
        </div>
      </BuiCard>

      <PromptPreview
        data={prompt}
        error={promptError}
        open={promptOpen}
        onToggle={() => setPromptOpen((current) => !current)}
      />

      <BuiCard>
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-[14px] font-semibold text-bui-ink">{t("botOverview.recentChanges")}</div>
          <BuiButton variant="text"
            onClick={() => onOpen("history")}
            className="shrink-0 text-[12px] text-bui-muted hover:text-bui-ink"
          >
            {t("botOverview.viewAll")} <ChevronRight size={14} aria-hidden="true" className="inline align-[-2px] rtl:-scale-x-100" />
          </BuiButton>
        </div>
        {overview.recent.length === 0 ? (
          <p className="mt-2 text-[13px] text-bui-muted">{t("botOverview.recentEmpty")}</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5 text-[13px] text-bui-ink">
            {overview.recent.map((entry, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{recentChangeText(entry.summary)}</span>
                <span className="shrink-0 text-[12px] text-bui-muted">· {whenLabel(entry.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </BuiCard>
    </div>
  );
}
