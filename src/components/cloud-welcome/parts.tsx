import { useEffect, useState, type ReactNode, type Ref } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";

export const PRIMARY = "bui-btn bui-btn-primary min-h-9 px-4 text-[14px]";
export const SECONDARY = "bui-btn min-h-9 px-4 text-[14px]";
export const QUIET = "bui-btn bui-btn-ghost px-2.5 text-[13px] font-medium text-bui-muted hover:text-bui-ink";
export const CARD = "flex min-w-0 flex-col gap-2 rounded-2xl border p-4 text-start";
export const CARD_IDLE = "border-bui-line bg-bui-elevated";
export const CARD_PICKED = "border-bui-ink bg-bui-inset shadow-bui-ring";

export function StepHeading({ title, sub, aside, headingRef }: { title: ReactNode; sub: ReactNode; aside?: ReactNode; headingRef?: Ref<HTMLHeadingElement> }) {
  return <header className="flex flex-col gap-1.5">
    <h2 ref={headingRef} id="cloud-welcome-step" tabIndex={-1} className="text-[21px] font-semibold tracking-[-0.02em] text-bui-ink outline-none [text-wrap:balance]">
      {title}{aside && <span className="ms-2 align-[2px] text-[13px] font-medium tracking-normal text-bui-faint">{aside}</span>}
    </h2>
    <p className="text-[14px] leading-5 text-bui-muted [text-wrap:pretty]">{sub}</p>
  </header>;
}

export function CardIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <span aria-hidden="true" className="flex size-[34px] shrink-0 items-center justify-center rounded-[8px] bg-bui-tint text-bui-brand">
    <Icon size={18} />
  </span>;
}

export function Chip({ children }: { children: ReactNode }) {
  return <span className="bui-badge tabular-nums">{children}</span>;
}

export function Footer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}

/** The name this app keeps for the server open in the window; My Cloud wherever the app has none. */
export function useCloudName(): string {
  const team = useStore().state.config?.team?.name?.trim();
  const bridge = window.ogb?.workspaces;
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void bridge?.state().then((current) => {
      if (alive && current && current.local === false && current.name.trim()) setName(current.name.trim());
    }).catch(() => {});
    return () => { alive = false; };
  }, [bridge]);
  return team || (name ?? t("cloudSetup.myCloud"));
}
