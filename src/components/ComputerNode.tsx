import { BuiButton, IconLoader } from "@/beautiful";
import { memo } from "react";
import { Moon, MonitorOff, TriangleAlert } from "lucide-react";
import type { Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { MONITOR_HEIGHT, MONITOR_WIDTH } from "@/lib/team-canvas-computers";
import type { MapComputer, MapComputerState } from "../../shared/map-computer";
import { BotAvatar } from "./Avatar";

const STATE_LABEL: Record<MapComputerState, LocaleKey> = {
  starting: "mapComputer.state.starting",
  working: "mapComputer.state.working",
  idle: "mapComputer.state.idle",
  asleep: "mapComputer.state.asleep",
  off: "mapComputer.state.off",
  problem: "mapComputer.state.problem",
};
const STATE_DOT: Record<MapComputerState, string> = {
  starting: "bg-bui-orange",
  working: "bg-bui-green",
  idle: "bg-bui-brand",
  asleep: "bg-bui-muted",
  off: "bg-bui-faint",
  problem: "bg-bui-red",
};

/** A bot's computer on the Team map: a small monitor with its live screen, state and the bots that use it. */
export const ComputerNode = memo(function ComputerNode({ computer, bots, frameUrl, state, activity, x, y, onOpen }: {
  computer: MapComputer;
  bots: Bot[];
  frameUrl?: string;
  state: MapComputerState;
  activity?: string;
  x: number;
  y: number;
  onOpen?: () => void;
}) {
  const live = state === "working";
  const name = computer.kind === "team" ? computer.name : t("mapComputer.botComputer", { name: computer.name });
  return <div data-computer-node={computer.id} className="absolute" style={{ left: x, top: y, width: MONITOR_WIDTH, height: MONITOR_HEIGHT }}>
    {live && <span aria-hidden className="pointer-events-none absolute -inset-[5px] animate-computer-glow rounded-bui-window border-2 border-bui-green/70 shadow-bui-card" />}
    <BuiButton variant="ghost" onClick={onOpen} disabled={!onOpen} data-bui-hint={activity ? `${name} · ${activity}` : name}
      aria-label={t("mapComputer.open", { name, state: t(STATE_LABEL[state]) })}
      className="relative flex size-full flex-col items-stretch justify-start gap-0 rounded-bui-window border border-bui-line bg-bui-elevated p-2 text-start shadow-bui-card outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-bui-brand disabled:cursor-default disabled:opacity-100">
      <span className="relative block h-[160px] w-full overflow-hidden rounded-bui-control bg-bui-canvas [contain:paint]">
        {frameUrl
          ? <img src={frameUrl} alt="" draggable={false} decoding="async" className={cn("size-full object-cover", state === "asleep" || state === "off" ? "opacity-40 grayscale" : "")} />
          : <span className="flex size-full flex-col items-center justify-center gap-2 bg-bui-inset text-[12px] text-bui-muted">
            {state === "starting" ? <IconLoader size={20} /> : state === "asleep" ? <Moon size={20} /> : state === "problem" ? <TriangleAlert size={20} /> : <MonitorOff size={20} />}
            {t(state === "starting" ? "mapComputer.empty.starting" : state === "asleep" ? "mapComputer.empty.asleep" : state === "problem" ? "mapComputer.empty.problem" : state === "off" ? "mapComputer.empty.off" : "mapComputer.empty.waiting")}
          </span>}
        <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-bui-elevated/95 px-2 py-0.5 text-[11px] font-medium text-bui-ink shadow-bui-card">
          <span className={cn("size-1.5 rounded-full", STATE_DOT[state], live && "animate-pulse")} />{t(STATE_LABEL[state])}
        </span>
        {activity && live && <span className="absolute inset-x-0 bottom-0 truncate bg-bui-elevated/95 px-2.5 py-1 text-[11px] leading-tight text-bui-ink">{activity}</span>}
      </span>
      <span className="flex h-[32px] min-w-0 items-center gap-2 px-1 pt-1.5">
        <span className="flex shrink-0 -space-x-1.5">
          {bots.slice(0, 3).map((bot) => <span key={bot.id} className="rounded-full ring-2 ring-bui-elevated"><BotAvatar bot={bot} size={20} animated={false} motion="none" motionKey={0} /></span>)}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-bui-ink">{name}</span>
        {bots.length > 3 && <span className="shrink-0 text-[11px] text-bui-muted">+{bots.length - 3}</span>}
      </span>
    </BuiButton>
  </div>;
});
