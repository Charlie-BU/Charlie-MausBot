import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BuiButton, BuiModal, BuiSwitch } from "@/beautiful";

import { appSwitchPatch, botAppScope } from "@/lib/bot-app-access";
import type { ConnectorStatus } from "@/lib/connector-status";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore, type Action, type Bot, type InstanceInfo } from "@/state/store";
import { EMAIL_SLUG } from "../../shared/email";
import { BotAvatar } from "./Avatar";
import { UndoToast } from "./bot-access/ShareBotButton";
import { useOverlayPhase } from "./ModalPresence";

let connectingFromBot: string | null = null;
let notice: { slug: string; text: string } | null = null;
let changeRequested: string | null = null;
const watchers = new Set<() => void>();

function tell() {
  for (const watch of Array.from(watchers)) watch();
}
function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => {
    watchers.delete(watch);
  };
}

/** The Apps pop-up, opened from inside a bot: an app connected there goes to that bot even if its apps were off. */
export function connectAppFromBot(dispatch: (action: Action) => void, botId: string) {
  connectingFromBot = botId;
  dispatch({ type: "toggleSettings", open: false });
  dispatch({ type: "togglePlugins", open: true, surface: "apps" });
}

function takeConnectingBot(): string | null {
  const botId = connectingFromBot;
  connectingFromBot = null;
  return botId;
}

export function showAppGrantNotice(next: { slug: string; text: string } | null) {
  notice = next;
  tell();
}

/** "Your bots can now use Apollo · Change", for a few seconds. It outlives the Apps pop-up, which Change opens again. */
export function AppGrantNotice() {
  const { dispatch } = useStore();
  const shown = useSyncExternalStore(subscribe, () => notice, () => null);
  const done = useCallback(() => showAppGrantNotice(null), []);
  if (!shown) return null;
  return (
    <UndoToast
      key={shown.text}
      text={shown.text}
      actionLabel={t("apps.usedByChange")}
      onUndo={async () => {
        changeRequested = shown.slug;
        dispatch({ type: "togglePlugins", open: true, surface: "apps" });
        tell();
      }}
      onDone={done}
    />
  );
}

/** The bots whose access an app can be given from here: a Team Cloud member's own helper is theirs alone. */
export function botsForApps(bots: Bot[], instances: InstanceInfo[]): Bot[] {
  return bots.filter((bot) =>
    !bot.hidden &&
    !bot.defaultBot?.person &&
    instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId)?.capabilities?.composioMcp === true);
}

function connectedAppSlugs(status: Record<string, ConnectorStatus>, emailConnected: boolean | null): string[] {
  const slugs = Object.entries(status).filter(([, service]) => service.connected).map(([slug]) => slug);
  return emailConnected && !slugs.includes(EMAIL_SLUG) ? [...slugs, EMAIL_SLUG] : slugs;
}

/** Security: only an owner or admin's connection gives an app to bots, and only they can change which bots use it. A bot
 * whose apps are off stays off, unless the connection was started from that bot. */
export function useAppGrants({ status, emailConnected, inventoryReady }: { status: Record<string, ConnectorStatus>; emailConnected: boolean | null; inventoryReady: boolean }) {
  const { state, dispatch } = useStore();
  const admin = useOwnerOrAdmin();
  const [startingBot] = useState(takeConnectingBot);
  const [changing, setChanging] = useState<string | null>(null);
  const requested = useSyncExternalStore(subscribe, () => changeRequested, () => null);
  const bots = botsForApps(state.bots, state.instances);
  const canChange = admin === true && inventoryReady && bots.length > 0;
  const allowed = state.config?.managedPolicy?.apps;

  useEffect(() => {
    if (!requested) return;
    changeRequested = null;
    setChanging(requested);
    tell();
  }, [requested]);

  const write = (bot: Bot, slug: string, on: boolean) => {
    const patch = appSwitchPatch(bot, connectedAppSlugs(status, emailConnected), slug, on);
    if (Object.keys(patch).length > 0) dispatch({ type: "updateBot", botId: bot.id, patch });
  };
  const latest = useRef({ admin, bots, allowed, startingBot, write });
  latest.current = { admin, bots, allowed, startingBot, write };

  const appConnected = useCallback((slug: string, app: string) => {
    const now = latest.current;
    if (now.admin !== true || !now.bots.length) return;
    if (now.allowed && !now.allowed.allowAll && !now.allowed.allowlist.includes(slug)) return;
    let using = 0;
    for (const bot of now.bots) {
      if (botAppScope(bot, slug) !== null) using += 1;
      else if (bot.composio !== false || bot.id === now.startingBot) {
        now.write(bot, slug, true);
        using += 1;
      }
    }
    showAppGrantNotice({ slug, text: t(using ? "apps.botsCanUse" : "apps.noBotsUse", { app }) });
  }, []);
  const dismiss = useCallback(() => setChanging(null), []);

  const done = (on: ReadonlySet<string>) => {
    if (changing) {
      for (const bot of bots) if (on.has(bot.id) !== (botAppScope(bot, changing) !== null)) write(bot, changing, on.has(bot.id));
    }
    setChanging(null);
  };

  return { canChange, appConnected, change: setChanging, dismiss, done, changing: canChange ? changing : null, bots };
}

export function AppGrantPrompt({ app, slug, bots, onDone, onDismiss }: {
  app: string;
  slug: string;
  bots: Bot[];
  onDone: (on: ReadonlySet<string>) => void;
  onDismiss: () => void;
}) {
  const phase = useOverlayPhase();
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(
    bots.filter((bot) => botAppScope(bot, slug) !== null).map((bot) => bot.id),
  ));

  const toggle = (botId: string) => setOn((current) => {
    const next = new Set(current);
    if (!next.delete(botId)) next.add(botId);
    return next;
  });

  return (
    <BuiModal
      open={phase !== "out"} dataAttributes={{ "data-app-grant-prompt": slug }}
      title={t("apps.whichBots", { app })} width="min(400px, 100%)"
      onClose={onDismiss} closeLabel={t("common.close")}
      footer={<BuiButton variant="primary" onClick={() => onDone(on)}>{t("common.done")}</BuiButton>}
    >
      <div className="divide-y divide-bui-soft">
        {bots.map((bot) => (
          <div key={bot.id} className="flex min-h-12 items-center gap-2.5">
            <BotAvatar bot={bot} size={26} animated={false} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-bui-ink" data-hint-truncated="" data-bui-hint={bot.name}>{bot.name}</span>
            <BuiSwitch checked={on.has(bot.id)} aria-label={t("botSettings.simple.appToggle", { name: bot.name, app })} onChange={() => toggle(bot.id)} />
          </div>
        ))}
      </div>
    </BuiModal>
  );
}
