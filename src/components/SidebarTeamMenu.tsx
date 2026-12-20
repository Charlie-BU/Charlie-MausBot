import { useLayoutEffect, useRef, useState, type HTMLAttributes } from "react";
import { CheckCheck, Pause, Play, Share2, SlidersHorizontal, SquarePen, Trash2, Users } from "lucide-react";
import { isPausedHere, setPaused } from "@/lib/bot-pause";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { cn } from "@/lib/cn";
import { departmentUnread, markDepartmentRead } from "@/lib/folder-read";
import { t } from "@/lib/i18n";
import { api, useStore } from "@/state/store";
import { BuiButton, GlideMenu, useBuiScope } from "@/beautiful";
import { clampMenuPosition } from "@/lib/clamp-menu-position";

export function DepartmentMenu({ x, y, closing, ...props }: HTMLAttributes<HTMLDivElement> & {
  x: number; y: number; closing: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu || closing) return;
    const place = () => {
      const { left, top } = clampMenuPosition(x, y, menu.offsetWidth, menu.offsetHeight);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [x, y, closing]);
  return <GlideMenu ref={ref} role="menu" {...props} {...useBuiScope("bui-menu-popup bui-department-menu")}
    data-state={closing ? "closed" : "open"} />;
}

/** Reads every conversation of the department's bots and its group chats; shown only while something there is unread. */
function MarkDepartmentRead({ name, className, onDone }: { name: string; className: string; onDone: () => void }) {
  const { state, dispatch } = useStore();
  const [reading, setReading] = useState(false);
  const unread = departmentUnread(name, state.bots, state.groups);
  if (!reading && unread.bots.length === 0 && unread.groups.length === 0) return null;
  const read = async () => {
    setReading(true);
    try {
      await markDepartmentRead(unread, (path, init) => api(path, init), (bot) => dispatch({ type: "botPatched", bot }), (group) => dispatch({ type: "groupPatched", group }));
      onDone();
    } catch (error) {
      dispatch({ type: "error", message: error instanceof Error ? `${t("sidebar.bot.markAllReadFailed")} ${error.message}` : t("sidebar.bot.markAllReadFailed") });
    } finally {
      setReading(false);
    }
  };
  return <BuiButton variant="ghost" role="menuitem" data-glide-row="" data-team-mark-read className={className} loading={reading} icon={<CheckCheck size={16} />} onClick={() => void read()}>
    {reading ? t("team.markingAllRead") : t("team.markAllRead")}
  </BuiButton>;
}

/** Pause or resume every bot in the department: only the owner or an admin. */
function PauseDepartment({ name, className, onDone }: { name: string; className: string; onDone: () => void }) {
  const { state, dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  if (useOwnerOrAdmin() !== true) return null;
  const paused = isPausedHere(state.config, "department", name);
  const toggle = async () => {
    setSaving(true);
    try {
      await setPaused("department", name, !paused);
      onDone();
    } catch (error) {
      dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setSaving(false);
    }
  };
  return <BuiButton variant="ghost" role="menuitem" data-glide-row="" data-team-pause={paused ? "resume" : "pause"} className={className} loading={saving} icon={paused ? <Play size={16} /> : <Pause size={16} />} onClick={() => void toggle()}>
    {t(paused ? "pause.resumeDepartment" : "pause.pauseDepartment")}
  </BuiButton>;
}

export function TeamMenuItems({ onAddBots, onRename, onShare, onDelete, onSetForAll, department, onRead }: {
  /** The department this menu is for: with it, the menu offers Mark all as read. */
  department?: string;
  onRead?: () => void;
  onAddBots: () => void;
  onRename: () => void;
  onShare: () => void;
  onDelete: () => void;
  onSetForAll?: () => void;
}) {
  const item = "bui-menu-item";
  return (
    <>
      <BuiButton variant="ghost" role="menuitem" data-glide-row="" autoFocus className={item} onClick={onAddBots}><Users size={16} />{t("team.addBots")}</BuiButton>
      {department !== undefined && <MarkDepartmentRead name={department} className={cn(item, "disabled:opacity-60")} onDone={onRead ?? (() => {})} />}
      {department !== undefined && <PauseDepartment name={department} className={cn(item, "disabled:opacity-60")} onDone={onRead ?? (() => {})} />}
      {onSetForAll && <BuiButton variant="ghost" role="menuitem" data-glide-row="" className={item} onClick={onSetForAll}><SlidersHorizontal size={16} />{t("teamSettings.menu")}</BuiButton>}
      <BuiButton variant="ghost" role="menuitem" data-glide-row="" className={item} onClick={onRename}><SquarePen size={16} />{t("team.rename")}</BuiButton>
      <BuiButton variant="ghost" role="menuitem" data-glide-row="" className={item} onClick={onShare}><Share2 size={16} />{t("team.shareDepartment")}</BuiButton>
      <BuiButton variant="ghost" role="menuitem" data-glide-row="" className={cn(item, "bui-menu-item-danger")} onClick={onDelete}><Trash2 size={16} />{t("team.delete")}</BuiButton>
    </>
  );
}
