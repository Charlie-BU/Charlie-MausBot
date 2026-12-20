import { BuiButton, BuiInput } from "@/beautiful";
// The tab strip and address bar above a bot's browser. The address bar follows pingdotgg/t3code@00cdceb1
// apps/web/src/components/preview/PreviewChromeRow.tsx, MIT License, Copyright (c) 2026 T3 Tools Inc. (full text in
// third_party/t3-code/LICENSE); modified: OpenMausBot's tabs, control pill and profile button.
import { AppWindow, ArrowLeft, ArrowRight, Globe, Hand, Maximize, Minimize, Plus, RotateCw, Shrink, UserRound, X } from "lucide-react";
import { forwardRef, useState, type ReactNode } from "react";

import type { PreviewStreamControl } from "@/lib/browser-stream-client";
import type { BrowserTakeStatus } from "@/lib/browser-control";
import { t } from "@/lib/i18n";

export interface BrowserTab {
  tabId: string;
  title: string;
  url: string;
  active: boolean;
}

export interface BrowserNav {
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}


export type PillState = "connecting" | "watching" | "bot" | "yours" | "held" | "elsewhere" | "taking" | "waiting";

/** What the pill says: who has the browser now, from this viewer's side. */
export function controlPill(connected: boolean, control: PreviewStreamControl | null, takeStatus: BrowserTakeStatus): PillState {
  if (!connected || !control) return "connecting";
  if (takeStatus === "pending") return "taking";
  if (takeStatus === "slow") return "waiting";
  if (control.controller === "you") return "yours";
  // The person's hold, used from another view of theirs or not granted yet: they can hand it back from here.
  if (control.owned) return "held";
  if (control.controller === "another-viewer") return "elsewhere";
  return control.controller === "agent" ? "bot" : "watching";
}

const PILL_TEXT: Record<PillState, (bot: string) => string> = {
  connecting: () => t("browser.panel.connecting"),
  watching: () => t("browser.control.watching"),
  bot: (bot) => t("browser.control.botHas", { name: bot }),
  yours: () => t("vm.workspace.youHaveControl"),
  held: (bot) => t("browser.control.held", { name: bot }),
  elsewhere: () => t("browser.control.elsewhere"),
  taking: () => t("browser.control.taking"),
  waiting: (bot) => t("browser.control.waiting", { name: bot }),
};

export const ChromeRow = forwardRef<HTMLInputElement, {
  botName: string;
  tabs: BrowserTab[];
  nav: BrowserNav;
  connected: boolean;
  control: PreviewStreamControl | null;
  takeStatus: BrowserTakeStatus;
  /** What holding the browser means for the bot, while this view has control. */
  hint?: string;
  /** Toolbar commands are open while connected and the browser is not held on another device. */
  commandsReady: boolean;
  profileName: string;
  fullscreen: boolean;
  /** Maximized: the panel overlays the whole window, instead of its usual share of it. */
  maximized: boolean;
  menu: ReactNode;
  onCommand: (command: { type: "navigate"; url: string } | { type: "history"; delta: -1 | 1 } | { type: "reload" } | { type: "tabSelect"; tabId: string } | { type: "tabClose"; tabId: string } | { type: "tabNew" }) => void;
  onAddress: (text: string) => void;
  onTake: () => void;
  onHandBack: () => void;
  onFullscreen: () => void;
  onMaximize: () => void;
  onProfiles: () => void;
}>(function ChromeRow(props, addressRef) {
  const { botName, tabs, nav, connected, control, takeStatus, commandsReady } = props;
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const pill = controlPill(connected, control, takeStatus);
  const yours = pill === "yours";
  // Whenever the person holds the browser, from this view or another, the pill hands it back.
  const handsBack = yours || pill === "held";
  const shown = nav.url === "about:blank" ? "" : nav.url;
  return (
    <div className="bui-browser-chrome">
      <div className="bui-browser-tools">
        <div className="bui-browser-tabs" role="group" aria-label={t("browser.panel.tabs")}>
          {tabs.length ? tabs.map((tab, index) => (
            <div key={tab.tabId} className="bui-browser-tab" data-active={tab.active}>
              <Globe size={13} className="ml-1.5 shrink-0 opacity-60" aria-hidden="true" />
              <BuiButton variant="ghost" aria-pressed={tab.active} data-browser-tab="" aria-label={tab.title || `${t("browser.panel.newTab")} ${index + 1}`} className="h-auto p-0 whitespace-normal min-w-0 truncate py-1 text-start disabled:cursor-default" disabled={!commandsReady} onClick={() => props.onCommand({ type: "tabSelect", tabId: tab.tabId })} data-bui-hint={tab.title || tab.url}>{tab.title || t("browser.panel.newTab")}</BuiButton>
              <BuiButton variant="ghost" size="xs" className="size-6" aria-label={t("browser.panel.closeTab", { title: tab.title || t("browser.panel.tab") })} disabled={!commandsReady} onClick={() => props.onCommand({ type: "tabClose", tabId: tab.tabId })} icon={<X size={13} />} />
            </div>
          )) : <div className="bui-browser-tab text-bui-muted"><Globe size={13} aria-hidden="true" />{t("browser.panel.newTab")}</div>}
          <BuiButton variant="ghost" size="sm" disabled={!commandsReady} aria-label={t("browser.panel.newTab")} data-bui-hint={t("browser.panel.newTab")} onClick={() => props.onCommand({ type: "tabNew" })} icon={<Plus size={16} />} />
        </div>
        <BuiButton icon={<Hand size={12} className="shrink-0" aria-hidden="true" />} loading={pill === "taking" || pill === "waiting" || pill === "connecting"} variant="ghost"
          aria-pressed={handsBack}
          aria-label={`${PILL_TEXT[pill](botName)}. ${t(handsBack ? "browser.control.handBack" : "browser.control.take")}`}
          aria-description={yours ? props.hint : undefined}
          data-bui-hint={yours && props.hint ? props.hint : t(handsBack ? "browser.control.handBack" : "browser.control.take")}
          disabled={!connected || pill === "elsewhere" || pill === "connecting" || pill === "taking" || pill === "waiting"}
          onClick={handsBack ? props.onHandBack : props.onTake}
          className="h-auto p-0 whitespace-normal bui-browser-control"
          data-pill={pill}
        >
          <span className="truncate">{PILL_TEXT[pill](botName)}</span>
          {pill === "bot" || pill === "watching" ? <span className="shrink-0 text-bui-ink">· {t("browser.control.take")}</span> : handsBack ? <span className="shrink-0">· {t("browser.control.handBack")}</span> : null}
        </BuiButton>
        <BuiButton variant="ghost" size="sm" data-bui-hint={t(props.maximized ? "browser.panel.restore" : "browser.panel.maximizeHint")} aria-label={t(props.maximized ? "browser.panel.restore" : "browser.panel.maximize")} onClick={props.onMaximize} icon={props.maximized ? <Shrink size={15} /> : <AppWindow size={15} />} />
        <BuiButton variant="ghost" size="sm" data-bui-hint={t(props.fullscreen ? "browser.panel.exitFullscreen" : "browser.panel.fullscreenHint")} aria-label={t(props.fullscreen ? "browser.panel.exitFullscreen" : "browser.panel.fullscreen")} onClick={props.onFullscreen} icon={props.fullscreen ? <Minimize size={15} /> : <Maximize size={15} />} />
        <BuiButton variant="ghost" size="sm" data-bui-hint={t("browser.panel.profileTitle", { name: props.profileName })} aria-label={t("browser.panel.profiles")} onClick={props.onProfiles} icon={<UserRound size={15} />} />
      </div>
      <form
        className="relative flex min-h-10 items-center gap-1 px-1.5 pb-1.5 pt-1"
        onSubmit={(event) => {
          event.preventDefault();
          props.onAddress(draft);
          (addressRef && typeof addressRef === "object" ? addressRef.current : null)?.blur();
        }}
      >
        <div className="flex shrink-0 items-center" role="group" aria-label={t("browser.panel.navigation")}>
          <BuiButton variant="ghost" size="sm" disabled={!commandsReady || !nav.canGoBack} aria-label={t("browser.panel.back")} data-bui-hint={t("browser.panel.back")} onClick={() => props.onCommand({ type: "history", delta: -1 })} icon={<ArrowLeft size={16} />} />
          <BuiButton variant="ghost" size="sm" disabled={!commandsReady || !nav.canGoForward} aria-label={t("browser.panel.forward")} data-bui-hint={t("browser.panel.forward")} onClick={() => props.onCommand({ type: "history", delta: 1 })} icon={<ArrowRight size={16} />} />
          <BuiButton loading={Boolean(nav.loading)} variant="ghost" size="sm" disabled={!commandsReady} aria-label={t(nav.loading ? "browser.panel.loadingReload" : "browser.panel.reload")} data-bui-hint={t("browser.panel.reloadShort")} onClick={() => props.onCommand({ type: "reload" })} icon={<RotateCw size={16} />} />
        </div>
        <BuiInput
          ref={addressRef}
          aria-label={t("browser.panel.address")}
          readOnly={!commandsReady}
          value={editing ? draft : shown}
          onChange={setDraft}
          onFocus={(event) => {
            setDraft(shown);
            setEditing(true);
            if (commandsReady) queueMicrotask(() => event.target.select());
          }}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            setDraft(shown);
            event.currentTarget.blur();
          }}
          placeholder={t(connected ? "browser.panel.searchOrAddress" : "browser.panel.connecting")}
          spellCheck={false}
          className="bui-address"
        />
        {props.menu}
        <div aria-hidden="true" data-loading={nav.loading} className={`pointer-events-none absolute bottom-0 left-0 h-0.5 bg-bui-ink transition-[width,opacity] duration-500 ${nav.loading ? "w-2/3 opacity-100" : "w-full opacity-0"}`} />
      </form>
    </div>
  );
});
