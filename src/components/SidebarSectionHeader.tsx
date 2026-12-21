import { BuiButton, BuiInput } from "@/beautiful";
import { ChevronDown, ChevronRight, GripVertical, MoreHorizontal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  sidebarAttentionLabel,
  type SidebarSectionAttention,
} from "@/lib/sidebar-attention";
import type { SectionNaming } from "./SidebarDepartmentNaming";

export function SidebarSectionHeader({
  name,
  collapsed,
  attention,
  alert,
  onToggle,
  reorderable: canReorder,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
  onDelete,
  onContextMenu,
  line = false,
  onMenu,
  reserveMenu = false,
  alignEnd = false,
  menuOpen = false,
  naming,
}: {
  name: string;
  collapsed: boolean;
  attention?: SidebarSectionAttention;
  alert?: boolean;
  onToggle?: () => void;
  reorderable: boolean;
  dragging: boolean;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onMove?: (direction: -1 | 1) => void;
  onDelete?: () => void;
  onContextMenu?: (event: MouseEvent<HTMLDivElement>) => void;
  line?: boolean;
  onMenu?: (button: HTMLButtonElement) => void;
  /** Keep the ⋯ button's space when this line has none, so chevrons line up with lines that do (Simple). */
  reserveMenu?: boolean;
  alignEnd?: boolean;
  menuOpen?: boolean;
  /** A name field in place of the name, for a department being made or renamed. */
  naming?: SectionNaming;
}) {
  const reorderable = canReorder && !naming;
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  const attentionLabel = attention ? sidebarAttentionLabel(attention) : "";
  const onHeaderKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!reorderable || !event.altKey) return;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      onMove?.(-1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      onMove?.(1);
    }
  };
  const toggleTitle = reorderable
    ? collapsed
      ? t("sidebar.section.expandReorder", { name })
      : t("sidebar.section.collapseReorder", { name })
    : collapsed
      ? t("sidebar.section.expand", { name })
      : t("sidebar.section.collapse", { name });

  if (line) {
    const tail = onToggle && (
      <Chevron size={14} aria-hidden="true" className={cn("shrink-0 text-bui-muted opacity-0 transition-opacity group-hover/section:opacity-100 group-focus-within/section:opacity-100 touch:opacity-100", alignEnd && "mx-[5px] opacity-100")} />
    );
    return (
      <div
        data-section={name}
        data-sidebar-section-line=""
        tabIndex={onContextMenu ? -1 : undefined}
        onContextMenu={naming ? undefined : onContextMenu}
        draggable={reorderable || undefined}
        onDragStart={reorderable ? onDragStart : undefined}
        onDragEnd={reorderable ? onDragEnd : undefined}
        className={cn("group/section flex h-[30px] items-center gap-1.5 rounded-[6px] ps-2 pb-1.5 pt-2 hover:bg-bui-hover", alignEnd ? "pe-[3px]" : "pe-2", reorderable && "cursor-grab", dragging && "opacity-40", naming && "py-0.5")}
      >
        {naming ? <SectionNameField {...naming} /> : onToggle ? (
          <BuiButton
            variant="text"
            size="xs"
            onClick={onToggle}
            onKeyDown={onHeaderKeyDown}
            aria-expanded={!collapsed}
            aria-keyshortcuts={reorderable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
            title={toggleTitle}
            className="flex h-auto min-h-0 min-w-0 flex-1 items-center justify-start gap-1.5 rounded p-0 text-start font-normal hover:bg-transparent"
          >
            <span className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-bui-muted">{name}</span>
            {collapsed && <SectionAttention attention={attention} label={attentionLabel} alert={alert} />}
            {tail}
          </BuiButton>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-bui-muted">{name}</span>
            {attentionLabel && <span className="sr-only">{attentionLabel}</span>}
            {tail}
          </div>
        )}
        {onMenu && !naming && (
          <BuiButton
            variant="ghost"
            size="xs"
            aria-label={t("team.actions", { name })}
            title={t("team.actions", { name })}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={(event) => onMenu(event.currentTarget)}
            className="flex size-6 min-h-0 min-w-0 shrink-0 items-center justify-center rounded-[6px] p-0 text-bui-faint opacity-0 transition-opacity hover:bg-bui-hover hover:text-bui-ink focus-visible:opacity-100 group-hover/section:opacity-100 group-focus-within/section:opacity-100 aria-expanded:bg-bui-selected aria-expanded:text-bui-ink aria-expanded:opacity-100 touch:opacity-100"
          >
            <MoreHorizontal size={15} aria-hidden="true" />
          </BuiButton>
        )}
        {!onMenu && reserveMenu && !naming && <span aria-hidden="true" className="w-6 shrink-0" />}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 rounded-md px-2 pb-1" data-section={name} tabIndex={onContextMenu ? -1 : undefined} onContextMenu={naming ? undefined : onContextMenu}>
      {naming ? <SectionNameField {...naming} /> : onToggle ? (
        <BuiButton
          variant="ghost"
          size="xs"
          onClick={onToggle}
          onKeyDown={onHeaderKeyDown}
          aria-expanded={!collapsed}
          aria-keyshortcuts={reorderable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
          title={toggleTitle}
          className="flex h-auto min-h-0 min-w-0 flex-1 items-center justify-start gap-1.5 rounded-md px-1 py-0.5 text-start hover:bg-bui-hover"
        >
          <span className="truncate text-[12px] font-semibold text-bui-muted">
            {name}
          </span>
          <Chevron size={13} className="shrink-0 text-bui-muted" aria-hidden="true" />
          <SectionAttention attention={attention} label={attentionLabel} alert={alert} />
        </BuiButton>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-0.5">
          <span className="truncate text-[12px] font-semibold text-bui-muted">
            {name}
          </span>
          {attentionLabel && <span className="sr-only">{attentionLabel}</span>}
        </div>
      )}
      {onDelete && !naming && (
        <BuiButton
          variant="ghost"
          size="xs"
          danger
          onClick={onDelete}
          aria-label={t("sidebar.section.deleteAria", { name })}
          title={t("sidebar.section.deleteAria", { name })}
          className="flex size-6 min-h-0 min-w-0 shrink-0 items-center justify-center rounded p-0 text-bui-muted hover:text-bui-danger"
        >
          <Trash2 size={13} aria-hidden="true" />
        </BuiButton>
      )}
      {reorderable && (
        <span
          aria-hidden="true"
          draggable
          title={t("sidebar.section.dragToReorder")}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          className={cn(
            "flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-bui-muted hover:bg-bui-hover hover:text-bui-ink",
            dragging && "opacity-40",
          )}
        >
          <GripVertical size={13} />
        </span>
      )}
    </div>
  );
}

function SectionNameField({ value, label, onCommit, onCancel }: SectionNaming) {
  const [draft, setDraft] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const settle = (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    if (save) onCommit(draft);
    else onCancel();
  };
  return (
    <BuiInput
      ref={field}
      dataAttributes={{ "data-section-name-field": "" }}
      value={draft}
      maxLength={60}
      aria-label={label}
      onChange={setDraft}
      onBlur={() => settle(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          settle(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          settle(false);
        }
      }}
      className="h-6 min-h-6 min-w-0 flex-1 rounded-md px-1.5 text-[13px] leading-[18px]"
    />
  );
}

type SectionMark = "waiting" | "unread" | "working";

const SECTION_MARK: Record<SectionMark, string> = {
  waiting: "size-2 bg-bui-warning",
  unread: "size-2 bg-bui-brand",
  working: "size-1.5 animate-pulse bg-bui-green motion-reduce:animate-none",
};

function sectionMark(attention: SidebarSectionAttention | undefined): SectionMark | null {
  if (!attention) return null;
  if (attention.waiting > 0) return "waiting";
  if (attention.unread > 0) return "unread";
  if (attention.working > 0) return "working";
  return null;
}

function SectionAttention({ attention, label, alert }: { attention?: SidebarSectionAttention; label: string; alert?: boolean }) {
  const mark = alert ? null : sectionMark(attention);
  return (
    <>
      {mark && (
        <span aria-hidden="true" title={label} data-section-mark={mark} className="flex size-4 shrink-0 items-center justify-center">
          <span className={cn("rounded-full", SECTION_MARK[mark])} />
        </span>
      )}
      {label && <span className="sr-only">{label}</span>}
      {alert && (
        <>
          <span data-testid="section-alert" aria-hidden="true" className="size-2 shrink-0 rounded-full bg-bui-danger" />
          <span className="sr-only">{t("computer.routines.needsYou")}</span>
        </>
      )}
    </>
  );
}
