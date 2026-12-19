import { BuiAction, BuiButton } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { useState } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { Plus } from "lucide-react";
import { stoppedAtBotLimit } from "@/lib/bot-limit";
import { BotAvatar } from "./Avatar";
import { NewBotDialog } from "./lazy-screens";
import { READY_BOT_CATEGORIES, READY_BOTS, matchesReadyBot, readyBotCopy, type ReadyBotCategory } from "@/lib/ready-bots";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStore, type Bot } from "@/state/store";

const APP_LABELS: Record<string, string> = {
  gmail: "Gmail", github: "GitHub", discord: "Discord", slack: "Slack", googlecalendar: "Google Calendar",
  notion: "Notion", linear: "Linear", figma: "Figma", gong: "Gong", hubspot: "HubSpot", postiz: "Postiz",
};

const CATEGORY_KEYS: Record<ReadyBotCategory, LocaleKey> = {
  everyday: "readyBots.category.everyday", work: "readyBots.category.work", writing: "readyBots.category.writing",
  design: "readyBots.category.design", sales: "readyBots.category.sales", personal: "readyBots.category.personal",
};

export function ReadyBotGallery({ search, onDialog, onAdded }: {
  search: string;
  /** The New bot dialog is open over Templates, so Templates must leave its keys alone. */
  onDialog: (open: boolean) => void;
  onAdded: (bot: Bot) => void;
}) {
  const [category, setCategory] = useState<ReadyBotCategory | null>(null);
  const { state, dispatch } = useStore();
  const [adding, setAdding] = useState<string | null>(null);
  const open = (id: string | null) => {
    if (id !== null && stoppedAtBotLimit(state)) return;
    // A paired device may not read the host's New bot defaults that the review is filled from.
    if (id !== null && window.ogb?.remoteClient?.active) { dispatch({ type: "newBot", onCreated: onAdded }); return; }
    setAdding(id); onDialog(id !== null);
  };
  const visible = READY_BOTS.filter((bot) => (!category || bot.category === category) && matchesReadyBot(bot, search));
  if (search.trim() && visible.length === 0) return null;
  return <section className="mb-8 @container/ready" aria-labelledby="ready-bots-title">
    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
      <h3 id="ready-bots-title" className="text-[12px] font-medium text-bui-muted">{t("readyBots.title")}</h3>
      <p className="text-[12px] text-bui-muted">{t("readyBots.subtitle")}</p>
    </div>
    <div className="mb-3 mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("readyBots.categories")}>
      {[null, ...READY_BOT_CATEGORIES].map((value) => <BuiAction kind="chip" key={value ?? "all"} aria-pressed={category === value}
        onClick={() => setCategory(value)}>
        {value ? t(CATEGORY_KEYS[value]) : t("readyBots.all")}
      </BuiAction>)}
    </div>
    <div className="grid grid-cols-1 gap-3 @min-[575px]/ready:grid-cols-2 @min-[860px]/ready:grid-cols-3">
      {visible.map((bot) => { const copy = readyBotCopy(bot); return <article key={bot.id} data-ready-bot={bot.id} className="flex min-w-0 flex-col rounded-bui-card bg-bui-surface p-4 shadow-bui-card">
        <div className="flex items-center gap-3">
          <BotAvatar bot={bot.look} size={40} animated={false} label={bot.name} />
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-[14px] font-medium text-bui-ink">{bot.name}</h4>
            <p className="truncate text-[12px] text-bui-muted">{copy.title} · {t(CATEGORY_KEYS[bot.category])}</p>
          </div>
          <BuiButton size="sm" onClick={() => open(bot.id)} aria-label={t("readyBots.addAria", { name: bot.name, title: copy.title })}>
            <Plus size={14} aria-hidden="true" />{t("readyBots.add")}
          </BuiButton>
        </div>
        <p className="mt-3 text-[13px] leading-[1.45] text-bui-muted">{copy.description}</p>
        <p className="mt-3 rounded-bui-control bg-bui-inset px-2.5 py-2 text-[12px] text-bui-muted">{t("readyBots.try", { prompt: copy.tryAsking })}</p>
        {(bot.apps.length > 0 || bot.routines?.length) && <p className="mt-auto pt-3 text-[12px] text-bui-muted">
          {[bot.apps.length > 0 && t("readyBots.worksWith", { apps: bot.apps.map((app) => APP_LABELS[app] ?? app).join(", ") }),
            bot.routines?.length && t("readyBots.pausedRoutine")].filter(Boolean).join(" · ")}
        </p>}
      </article>; })}
    </div>
    <OverlayPresence>{adding && createPortal(<NewBotDialog readyBotId={adding} onClose={() => open(null)} onCreated={(bot) => { onDialog(false); onAdded(bot); }} />, document.body)}</OverlayPresence>
  </section>;
}
