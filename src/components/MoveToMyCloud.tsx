import { BuiButton, BuiInput, BuiModal, GlideMenu, IconLoader } from "@/beautiful";
// Moving some of this computer's bots to My Cloud, in the desktop app only: the dialog that asks which ones before the first
// move ("Move everything" as the quick way), a bot's own "Move to My Cloud" in its menu, the line that says how it goes,
// and the one row the bots that moved leave in the sidebar. Main runs the move (electron/bot-move-main.mjs).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRightLeft, Check, Cloud } from "lucide-react";
import type { BotMoveState, BotMoveView } from "../../electron/cloud-send.mjs";
import { botMoveLine, filterBots, ipcErrorText, CHOOSER_PAGE, MY_CLOUD_TEAM } from "@/lib/cloud-send";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { ConfirmDialog } from "./ConfirmDialog";
import { NotNowButton } from "./NoticeCard";

type MenuItem = (icon: ReactNode, label: string, onClick?: () => void, opts?: { disabled?: boolean; hint?: string }) => ReactNode;

const bridge = () => (!window.ogb?.remoteClient?.active ? window.ogb?.cloudSendPage : undefined);

/** Which bots go to My Cloud: any of them, found by name, or everything with one press. */
export function MoveChooser({ onClose }: { onClose: () => void }) {
  const [bots, setBots] = useState<ReadonlyArray<{ id: string; name: string }> | null>(null);
  useEffect(() => {
    let alive = true;
    void bridge()?.botChoices?.().then((answer) => { if (alive) setBots(answer.bots); }, () => { if (alive) setBots([]); });
    return () => { alive = false; };
  }, []);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(CHOOSER_PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const found = useMemo(() => filterBots(bots ?? [], query), [bots, query]);
  const allFound = found.length > 0 && found.every((bot) => chosen.has(bot.id));
  const toggle = (id: string) => setChosen((before) => {
    const next = new Set(before);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const toggleFound = () => setChosen((before) => {
    const next = new Set(before);
    for (const bot of found) if (allFound) next.delete(bot.id); else next.add(bot.id);
    return next;
  });
  const go = (work: (() => Promise<unknown>) | undefined) => {
    if (!work) return;
    setBusy(true);
    setError(null);
    void work().then(onClose, (cause: unknown) => setError(ipcErrorText(cause) ?? t("cloudSend.choose.failed"))).finally(() => setBusy(false));
  };
  const page = bridge();
  return (
    <BuiModal open layout="confirm" backdropLayer="z-[80]" maskClosable={false}
      title={t("cloudSend.choose.title")} closeLabel={t("common.close")} onClose={onClose}
      dataAttributes={{ "data-move-chooser": "" }}>
      <p className="text-[13px] leading-5 text-bui-muted">{t("cloudSend.choose.line")}</p>
      <BuiButton variant="primary" block disabled={busy} data-move-everything="" className="mt-4"
        onClick={() => go(page?.moveEverything)}>{t("cloudSend.choose.everything")}</BuiButton>
      <div className="mt-4 flex items-center gap-2">
        <BuiInput type="search" value={query} placeholder={t("cloudSend.choose.search")} aria-label={t("cloudSend.choose.search")} data-move-search=""
          onChange={(value) => { setQuery(value); setShown(CHOOSER_PAGE); }} className="min-w-0 flex-1" />
        <BuiButton size="sm" data-move-select-all="" disabled={!found.length} onClick={toggleFound}>
          {t(allFound ? "cloudSend.choose.clear" : "cloudSend.choose.selectAll")}
        </BuiButton>
      </div>
      <GlideMenu className="bui-scroll mt-2 min-h-24 max-h-[32dvh] overflow-y-auto rounded-bui-control bg-bui-inset p-1"><ul data-move-bots="">
        {found.slice(0, shown).map((bot) => {
          const on = chosen.has(bot.id);
          return <li key={bot.id}>
            <BuiButton data-glide-row="" variant="ghost" role="checkbox" aria-checked={on} data-move-bot={bot.id} onClick={() => toggle(bot.id)} className="bui-menu-item flex w-full items-center gap-2.5 px-3 py-2 text-start text-[14px]">
              <span className="min-w-0 flex-1 truncate" dir="auto">{bot.name}</span>
              {on && <Check size={15} aria-hidden="true" />}
            </BuiButton>
          </li>;
        })}
        {bots !== null && !found.length && <li className="px-3 py-3 text-[13px] text-bui-muted">{t("cloudSend.choose.none")}</li>}
        {found.length > shown && <li><BuiButton data-glide-row="" variant="ghost" data-move-more="" className="bui-menu-item w-full px-3 py-2 text-[13px] text-bui-muted" onClick={() => setShown((count) => count + CHOOSER_PAGE)}>
          {t("cloudSend.choose.more", { count: found.length - shown })}
        </BuiButton></li>}
      </ul></GlideMenu>
      <p className="mt-2 text-[12px] text-bui-muted">{t("cloudSend.choose.rooms")}</p>
      {error && <p role="alert" className="mt-2 text-[13px] text-bui-danger">{error}</p>}
      <BuiButton loading={Boolean(busy)} size="sm" block disabled={busy || !chosen.size} data-move-chosen="" className="mt-3" onClick={() => go(page?.moveBots && (() => page.moveBots!([...chosen])))}>
        {chosen.size === 1 ? t("cloudSend.choose.moveOne") : t("cloudSend.choose.moveSome", { count: chosen.size })}
      </BuiButton>
      <div className="mt-1 flex justify-center"><NotNowButton onClick={onClose} /></div>
    </BuiModal>
  );
}

/** Whether this computer's bots can move to My Cloud now, read again each time the window is back in front. */
function useBotMoveState(): BotMoveState | null {
  const [known, setKnown] = useState<BotMoveState | null>(null);
  useEffect(() => {
    const page = bridge();
    if (!page?.botMoveState) return;
    let alive = true;
    const read = () => void page.botMoveState!().then((next) => { if (alive) setKnown(next); }, () => { if (alive) setKnown(null); });
    read();
    window.addEventListener("focus", read);
    return () => { alive = false; window.removeEventListener("focus", read); };
  }, []);
  return known;
}

/** A bot's own "Move to My Cloud", and the one confirm it opens. */
export function useMoveToMyCloud() {
  const known = useBotMoveState();
  const [asked, setAsked] = useState<Bot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = () => {
    const page = bridge();
    if (!asked || !page?.moveBots) return;
    setBusy(true);
    setError(null);
    void page.moveBots([asked.id]).then(() => setAsked(null), (cause: unknown) => setError(ipcErrorText(cause) ?? t("cloudSend.choose.failed"))).finally(() => setBusy(false));
  };
  const names = { bot: asked?.name ?? "" };
  return {
    items(bot: Bot, item: MenuItem): ReactNode[] {
      if (!known?.available || bot.defaultBot || bot.movedTo || known.moving.includes(bot.id)) return [];
      return [item(<Cloud size={16} className="text-bui-muted" />, t("cloudSend.botMove.menu"), () => { setError(null); setAsked(bot); })];
    },
    dialog: <ConfirmDialog open={asked !== null} tone="neutral" icon={<Cloud size={18} />} title={t("cloudSend.botMove.confirmTitle", names)}
      body={<span className="flex flex-col gap-2" data-bot-move-confirm="">
        <span>{t("cloudSend.botMove.confirmBody", names)}</span>
        {error && <span role="alert" className="text-bui-danger">{error}</span>}
      </span>}
      confirmLabel={t("cloudSend.botMove.confirm")} pending={busy} onCancel={() => setAsked(null)} onConfirm={confirm} />,
  };
}

/** The one row the bots that moved to My Cloud leave in the sidebar: however many there are, it opens My Cloud. */
export function MovedToMyCloudRow({ bots }: { bots: readonly Bot[] }) {
  const moved = bots.filter((bot) => bot.movedTo?.state === "moved" && bot.movedTo.team.id === MY_CLOUD_TEAM);
  if (!moved.length) return null;
  const page = bridge();
  return <GlideMenu className="flex flex-col px-2 pb-1">
    <BuiButton data-glide-row="" variant="ghost" data-moved-to-my-cloud={moved.length} disabled={!page?.openMyCloud} onClick={() => { void page?.openMyCloud?.().catch(() => {}); }}
      className="bui-menu-item flex w-full items-center gap-2 rounded-bui-control px-2.5 py-1.5 text-left text-[13px] text-bui-muted enabled:interaction:bg-bui-hover enabled:hover:text-bui-ink">
      <ArrowRightLeft size={14} aria-hidden="true" className="shrink-0" />
      <span className="truncate" dir="auto">{moved.length === 1 ? t("cloudSend.botMove.movedOne", { bot: moved[0]!.name }) : t("cloudSend.botMove.movedMany", { count: moved.length })}</span>
    </BuiButton>
  </GlideMenu>;
}

/** How the chosen bots' move goes: on its way, failed (it tries again by itself), or done. */
export function BotMoveLine({ move, onChange }: { move: BotMoveView; onChange(next: BotMoveView | null): void }) {
  const page = bridge();
  const line = botMoveLine(move);
  return <div role="status" data-cloud-send-strip={line.kind} data-bot-move-line={move.phase} className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-bui-line bg-bui-surface px-3 py-1.5 text-[13px] text-bui-muted">
    <span className="flex min-w-0 max-w-full items-start gap-2">
      {line.kind === "sending" ? <IconLoader size={14} aria-hidden="true" className="mt-0.5 shrink-0" /> : <ArrowRightLeft size={14} aria-hidden="true" className="mt-0.5 shrink-0" />}
      <span className="min-w-0 [overflow-wrap:anywhere]" dir="auto" data-cloud-send-strip-line>{line.text}</span>
    </span>
    {line.kind === "done" && page?.openMyCloud && <BuiButton variant="link" onClick={() => { void page.openMyCloud!().catch(() => {}); }}>{t("cloudSend.botMove.open")}</BuiButton>}
    {line.kind === "failed" && page?.botMoveRetry && <BuiButton variant="link" onClick={() => { void page.botMoveRetry!().then(onChange).catch(() => {}); }}>{t("cloudSend.strip.retry")}</BuiButton>}
    {line.kind !== "sending" && <BuiButton variant="link" onClick={() => { void page?.dismiss("bot-move").then(() => onChange(null)).catch(() => {}); }}>{t("cloudSend.strip.close")}</BuiButton>}
  </div>;
}
