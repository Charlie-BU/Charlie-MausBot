import { BuiAction, BuiBadge, BuiButton } from "@/beautiful";
import { useState } from "react";
import { ArrowUpRight, Check, Copy, Eye, MessageSquare, Settings2, Trash2 } from "lucide-react";

import type { PublishedApp } from "../../../shared/published-apps";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { relativeTime } from "@/lib/memory";
import { ConfirmDialog } from "../ConfirmDialog";
import { SiteThumb } from "./SiteThumb";

const ACCESS: Record<PublishedApp["access"], LocaleKey | null> = {
  public: "publishedApps.access.public", "netlify-team": "publishedApps.access.netlifyTeam", link: "publishedApps.access.link", unknown: null,
};

const SOURCE: Record<PublishedApp["source"], LocaleKey> = {
  included: "publishedApps.source.included", netlify: "publishedApps.source.netlify", page: "publishedApps.source.page",
};
const STATUS: Record<NonNullable<PublishedApp["status"]>, LocaleKey> = { taken_down: "publishedApps.status.takenDown", not_live: "publishedApps.status.notLive" };

export type DeleteProblem = { text: string; manageUrl?: string };

export function PublishedAppCard({ app, onOpen, onPreview, onAsk, onDelete }: {
  app: PublishedApp;
  onOpen: (url: string) => void;
  onPreview: () => void;
  /** Absent when the bot is gone. */
  onAsk?: () => void;
  /** Resolves with what went wrong, or null once the app is deleted. */
  onDelete: () => Promise<DeleteProblem | null>;
}) {
  const { state: copied, copy } = useCopyFeedback(app.url);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<DeleteProblem | null>(null);
  const access = ACCESS[app.access];
  const online = !app.status && Boolean(app.url);
  const facts = [app.bot.name, relativeTime(app.publishedAt)].filter(Boolean).join(" · ");
  const confirmDelete = async () => {
    setDeleting(true);
    const failed = await onDelete();
    setDeleting(false);
    setConfirming(false);
    setProblem(failed);
  };
  return (
    <li data-published-app={app.id} data-source={app.source} className="flex flex-col overflow-hidden rounded-bui-card bg-bui-surface shadow-bui-card">
      {online ? (
        <BuiAction kind="custom" onClick={onPreview} aria-label={t("publishedApps.card.previewOf", { name: app.title })} className="block w-full border-b border-bui-line text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bui-brand">
          <SiteThumb url={app.url} title={app.title} loginOnly={app.access === "netlify-team"} />
        </BuiAction>
      ) : (
        <div className="border-b border-bui-line"><SiteThumb url="" title={app.title} loginOnly /></div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3.5">
        <div className="min-w-0">
          <h2 dir="auto" className="truncate text-[15px] font-semibold text-bui-ink" title={app.title}>{app.title}</h2>
          <p dir="auto" className="mt-0.5 truncate text-[13px] text-bui-muted">{facts}</p>
          <p className="mt-1.5 flex flex-wrap gap-1.5">
            <BuiBadge data-app-source={app.source}>{t(SOURCE[app.source])}</BuiBadge>
            {app.status ? <BuiBadge data-app-status={app.status} tone={app.status === "taken_down" ? "red" : "orange"}>{t(STATUS[app.status])}</BuiBadge>
              : access && <BuiBadge data-app-access={app.access}>{t(access)}</BuiBadge>}
          </p>
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
          {online && <BuiButton variant="primary" size="sm" onClick={onPreview}><Eye size={14} aria-hidden="true" />{t("publishedApps.card.preview")}</BuiButton>}
          {online && <BuiButton size="sm" onClick={() => onOpen(app.url)}><ArrowUpRight size={14} aria-hidden="true" />{t("chat.page.open")}</BuiButton>}
          <span className="ms-auto flex items-center">
            {online && (
              <BuiAction kind="icon" onClick={copy} aria-label={t("chat.page.copyLink")} title={t(copied === "copied" ? "chat.page.copied" : "chat.page.copyLink")}>
                {copied === "copied" ? <Check size={15} /> : <Copy size={15} />}
              </BuiAction>
            )}
            {onAsk && <BuiAction kind="icon" onClick={onAsk} aria-label={t("publishedApps.card.ask", { bot: app.bot.name })} title={t("publishedApps.card.ask", { bot: app.bot.name })}><MessageSquare size={15} /></BuiAction>}
            {app.manageUrl && <BuiAction kind="icon" onClick={() => onOpen(app.manageUrl!)} aria-label={t("publishedApps.card.manage")} title={t("publishedApps.card.manage")}><Settings2 size={15} /></BuiAction>}
            {app.canDelete && <BuiAction kind="icon" className="hover:text-bui-danger" onClick={() => { setProblem(null); setConfirming(true); }} aria-label={t("publishedApps.card.delete", { name: app.title })} title={t("common.delete")}><Trash2 size={15} /></BuiAction>}
          </span>
        </div>
        {problem && (
          <p role="alert" className="text-[12px] leading-snug text-bui-danger">
            {problem.text}{" "}
            {problem.manageUrl && <BuiAction kind="link" onClick={() => onOpen(problem.manageUrl!)}>{t("publishedApps.card.manage")}</BuiAction>}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title={t("publishedApps.delete.title", { name: app.title })}
        body={t("publishedApps.delete.body")}
        confirmLabel={t("common.delete")}
        pending={deleting}
        onCancel={() => { if (!deleting) setConfirming(false); }}
        onConfirm={() => void confirmDelete()}
      />
    </li>
  );
}
