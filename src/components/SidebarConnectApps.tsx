import { BuiButton, useBuiScope } from "@/beautiful";
import { Github, Mail, Notebook, Puzzle, Slack } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";

import { loadAppCards } from "./bot-settings/useBotApps";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { ELEVATED_CONTROL, ELEVATED_OPEN, ELEVATED_TINT } from "./elevated";
import type { ToolkitCard } from "./ServiceIcon";

export type AppFace = Pick<ToolkitCard, "slug" | "label" | "logo" | "domain">;

export const POPULAR_APPS: readonly AppFace[] = [
  { slug: "gmail", label: "Gmail", logo: null, domain: "gmail.com" },
  { slug: "slack", label: "Slack", logo: null, domain: "slack.com" },
  { slug: "notion", label: "Notion", logo: null, domain: "notion.so" },
];

export const APP_FACES = 3;

export function appFaces(connected: readonly string[], cards: ReadonlyMap<string, AppFace>): AppFace[] {
  const own = connected.map((slug) => cards.get(slug)).filter((card): card is AppFace => Boolean(card));
  const popular = POPULAR_APPS
    .filter((app) => !own.some((card) => card.slug === app.slug))
    .map((app) => cards.get(app.slug) ?? app);
  return [...own, ...popular].slice(0, APP_FACES);
}

function useSidebarAppFaces(): AppFace[] {
  const { state } = useStore();
  const [faces, setFaces] = useState(() => appFaces([], new Map()));
  useEffect(() => {
    if (state.pluginsOpen) return;
    let alive = true;
    void preloadConnectedApps()
      .then(async (inventory) => {
        const connected = Object.entries(inventory.services).filter(([, status]) => status.connected).map(([slug]) => slug).sort();
        const cards = connected.length > 0 ? await loadAppCards() : new Map<string, AppFace>();
        if (alive) setFaces(appFaces(connected, cards));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [state.pluginsOpen]);
  return faces;
}

// Local fallbacks for the default startup pill and catalog entries without a logo URL; avoids third-party favicon services.
const icons = new Map([["gmail", Mail], ["slack", Slack], ["notion", Notebook], ["github", Github]]);

function AppFaceIcon({ face, className }: { face: AppFace; className?: string }) {
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const Icon = icons.get(face.slug);
  const logo = face.logo && face.logo !== failedLogo ? face.logo : null;
  return (
    <span data-app-face={face.slug} className={cn("flex size-[18px] shrink-0 items-center justify-center overflow-hidden rounded-bui-chip p-px motion-safe:transition-colors", className)}>
      {logo
        ? <img src={logo} alt="" draggable={false} className="size-4 object-contain opacity-60 grayscale motion-safe:transition-[filter,opacity] group-hover/apps:opacity-100 group-hover/apps:grayscale-0 group-hover/apps:invert-0 group-hover/apps:mix-blend-normal" onError={() => setFailedLogo(logo)} />
        : Icon
          ? <Icon size={16} strokeWidth={1.75} className="opacity-60 motion-safe:transition-opacity group-hover/apps:opacity-100" />
          : <span className="text-[11px] font-semibold leading-none text-bui-muted opacity-60 motion-safe:transition-opacity group-hover/apps:opacity-100">{Array.from(face.label)[0]?.toUpperCase()}</span>}
    </span>
  );
}

/** The outer logos fan out while the pill is hovered. */
const FAN = ["motion-safe:group-hover/apps:-translate-x-[3px] motion-safe:group-hover/apps:-rotate-[8deg]", "", "motion-safe:group-hover/apps:translate-x-[3px] motion-safe:group-hover/apps:rotate-[8deg]"];

/** `circle` is the collapsed rail's icon-only button. */
export function SidebarConnectApps({ circle = false }: { circle?: boolean }) {
  const { state, dispatch } = useStore();
  const faces = useSidebarAppFaces();
  const label = t("sidebar.nav.apps");
  const scope = useBuiScope(circle
    ? cn("size-9 rounded-full p-0", ELEVATED_CONTROL, state.pluginsOpen ? ELEVATED_OPEN : ELEVATED_TINT)
    : cn("group/apps h-9 min-w-0 flex-1 gap-2 rounded-full px-2.5 text-[13px] font-medium text-bui-ink", ELEVATED_CONTROL, state.pluginsOpen ? ELEVATED_OPEN : ELEVATED_TINT));
  return (
    <BuiButton variant="default"
      data-tour="nav-apps"
      data-sidebar-nav="apps"
      aria-pressed={state.pluginsOpen}
      aria-label={circle ? label : undefined}
      data-bui-hint={circle ? label : undefined}
      onClick={() => dispatch({ type: "togglePlugins", open: true })}
      {...scope}
    >
      {circle ? <Puzzle size={18} strokeWidth={1.5} aria-hidden="true" /> : <>
        <span className="whitespace-nowrap">{label}</span>
        <span aria-hidden="true" data-app-faces="" className="flex shrink-0 items-center gap-1">
          {faces.map((face, index) => <AppFaceIcon key={face.slug} face={face}
            className={cn(faces.length > 1 && FAN[index === 0 ? 0 : index === faces.length - 1 ? 2 : 1], "motion-safe:transition-transform motion-safe:duration-150")} />)}
        </span>
      </>}
    </BuiButton>
  );
}
