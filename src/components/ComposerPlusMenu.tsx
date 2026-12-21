import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AudioLines, Camera, Check, Image, GraduationCap, ListChecks, Paperclip, Phone, Plus, Target } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { approvalModeFor } from "../../shared/approval-mode";
import {
  approvalModeOptions, approvalModeOptionsFor, approvalModeSelectionRequiresLocalDesktop, shownApprovalMode,
} from "@/lib/approval-mode-options";
import { CALL_MODES, effectiveCallMode, useCallMode } from "@/lib/call-mode";
import { callCapabilityHelp } from "@/lib/call-capability";
import { listensHere, missingListenKey, speechBridge } from "@/lib/speech";
import { requestCallStart } from "@/lib/call-start-request";
import { useOnCall } from "@/lib/call";
import { isLiveCallRunning, useLiveMedia } from "@/lib/live-call-media";
import { useStore } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { liveLineHeldElsewhere } from "./LiveCallBar";
import { useMenuMotion } from "./MenuMotion";
import { nextMenuIndex, SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import type { ApprovalChoice } from "./thread-approval";

/** Finish together: the room (or, `solo`, the one bot) keeps working until the goal is done. The chip turns accent while it is on. */
export function GoalToggle({ on, onToggle, solo = false }: { on: boolean; onToggle: () => void; solo?: boolean }) {
  return (
    <BuiButton
      variant="ghost"
      aria-pressed={on}
      aria-label={t(solo ? "composer.goal.soloAria" : "composer.goal.aria")}
      title={t(solo ? "composer.goal.soloTitle" : "composer.goal.title")}
      onClick={onToggle}
      className={cn(
        "flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-normal transition-colors",
        on
          ? "border-bui-brand/35 bg-bui-brand-tint text-bui-brand-ink"
          : "border-bui-line bg-transparent text-bui-muted hover:bg-bui-hover hover:text-bui-ink",
      )}
    >
      <Target size={14} aria-hidden="true" />
      {on ? "/goal" : t("composer.goal.chip")}
    </BuiButton>
  );
}

const check = <Check size={15} className="shrink-0 text-bui-brand" aria-hidden="true" />;

/** The current approval level and its choices. */
function approvalMenu(choice: ApprovalChoice) {
  const trusted = choice.trustedModesAvailable ?? true;
  const mode = shownApprovalMode(choice.driverKind, approvalModeFor({ approvalMode: choice.approvalMode, autoApprove: choice.autoApprove }));
  const all = approvalModeOptions();
  const shown = approvalModeOptionsFor(choice.driverKind).find((option) => option.mode === mode)
    ?? all.find((option) => option.mode === mode)
    ?? all[0];
  const name = (option: typeof shown) => option.label;
  const current = shown;
  const localOnly = approvalModeSelectionRequiresLocalDesktop(mode, trusted);
  return {
    current,
    note: localOnly ? t("approvalMode.customLocalOnlyDot") : choice.busy ? t("approvalMode.whileWorking") : undefined,
    items: [
      ...approvalModeOptionsFor(choice.driverKind, trusted).map((option): SidebarMenuItem => {
        const Icon = option.Icon;
        return {
          key: `approval:${option.mode}`,
          label: name(option),
          note: option.description,
          icon: <Icon size={16} />,
          active: option.mode === mode,
          trailing: option.mode === mode ? check : undefined,
          disabled: localOnly,
          onSelect: () => choice.onSelect(option.mode),
        };
      }),
      ...(choice.onManageCommandAllowlist ? [{
        key: "approval:allowlist",
        separatorBefore: true,
        label: t("commandAllowlist.title"),
        icon: <ListChecks size={16} />,
        onSelect: choice.onManageCommandAllowlist,
      } satisfies SidebarMenuItem] : []),
    ],
  };
}

function approvalItem(name: string, choice: ApprovalChoice): SidebarMenuItem {
  const { current, note, items } = approvalMenu(choice);
  const CurrentIcon = current.Icon;
  return {
    key: "approval",
    separatorBefore: true,
    label: t("botSettings.simple.beforeActs", { name }),
    subtitle: current.label,
    note,
    icon: <CurrentIcon size={16} />,
    onSelect: () => {},
    submenu: items,
  };
}

/** The thread's approval level as a small pill that opens its choices: in the Simple composer while it is not the
 * default, and on the bot panel's Details. */
export function TeachTaskButton({ onClick }: { onClick: () => void }) {
  return (
    <BuiButton
      variant="ghost"
      onClick={onClick}
      aria-label={t("composer.teachTask")}
      title={t("composer.teachTask")}
      className="size-8 shrink-0 rounded-full p-0 text-bui-muted hover:bg-bui-hover hover:text-bui-ink"
    >
      <GraduationCap size={16} strokeWidth={1.75} absoluteStrokeWidth />
    </BuiButton>
  );
}

/**
 * The composer's round +: attach files, Work until done (Finish together in a group) and Teach a task. A phone's + also
 * holds what its narrow composer has no room for: the thread's approval level, the call mode and where the bot works,
 * each running the handler its Advanced button runs. With attaching the only choice, the + opens the file picker.
 */
export function ComposerPlusMenu({ onAttach, onChoosePhoto, onTakePhoto, goal, teach, approval, callBotId, extraItems = [], circle = false }: {
  onAttach: () => void;
  onChoosePhoto?: () => void;
  onTakePhoto?: () => void;
  /** Starts a /learn draft in the field, where the composer offers /learn. */
  teach?: () => void;
  /** Entries a phone composer moves here from its hidden buttons, such as where the bot works. */
  extraItems?: SidebarMenuItem[];
  /** The phone dock: a round button of its own beside the field, not a small chip inside it. */
  circle?: boolean;
  goal?: { on: boolean; onToggle: () => void; solo?: boolean };
  approval?: { name: string; choice: ApprovalChoice };
  /** The bot whose call button the call mode starts, as that button's own mode menu did. */
  callBotId?: string;
}) {
  const { capabilities, ready } = useDesktopCapabilities();
  const { state } = useStore();
  const storedMode = useCallMode();
  const onCall = useOnCall();
  const media = useLiveMedia();
  const turnsHere = !ready || listensHere(capabilities, state.config);
  const callMode = effectiveCallMode(storedMode, { turnsHere, canLive: true });
  const turnsHelp = turnsHere ? null : callCapabilityHelp(capabilities, Boolean(speechBridge(state.config)?.speechStart), missingListenKey(capabilities, state.config));
  // As the call button, which hides while Live is the mode and its line is held on another device.
  const lineHeldElsewhere = callMode === "live" && liveLineHeldElsewhere(media, state.liveCall);
  const calling = callBotId !== undefined && (onCall === callBotId || isLiveCallRunning(media.phase) || lineHeldElsewhere);

  const items: SidebarMenuItem[] = [
    ...(onTakePhoto ? [{ key: "take-photo", label: t("composer.takePhoto"), icon: <Camera size={16} />, onSelect: onTakePhoto }] : []),
    ...(onChoosePhoto ? [{ key: "choose-photo", label: t("settings.profile.avatar.choose"), icon: <Image size={16} />, onSelect: onChoosePhoto }] : []),
    { key: "attach", label: t("composer.attachFiles"), icon: <Paperclip size={16} />, onSelect: onAttach },
    ...(goal ? [{
      key: "goal",
      label: t(goal.solo ? "composer.goal.soloAria" : "composer.goal.aria"),
      icon: <Target size={16} />,
      active: goal.on,
      trailing: goal.on ? check : undefined,
      onSelect: goal.onToggle,
    } satisfies SidebarMenuItem] : []),
    ...(teach ? [{ key: "teach", label: t("composer.teachTask"), icon: <GraduationCap size={16} />, onSelect: teach } satisfies SidebarMenuItem] : []),
    ...extraItems,
    ...(approval ? [approvalItem(approval.name, approval.choice)] : []),
    ...(callBotId === undefined ? [] : CALL_MODES.map((entry, index): SidebarMenuItem => {
      const unavailable = entry.id === "turns" ? turnsHelp : null;
      return {
        key: `call:${entry.id}`,
        heading: index === 0 ? t("call.mode.menu") : undefined,
        separatorBefore: index === 0,
        label: t(entry.label),
        // Only a reason it can't be used: the modes' long hints would make the + menu a page.
        note: unavailable ? `${unavailable.label}. ${unavailable.reason}` : undefined,
        icon: entry.id === "live" ? <Phone size={16} /> : <AudioLines size={16} />,
        trailing: callMode === entry.id ? check : undefined,
        disabled: calling || Boolean(unavailable),
        onSelect: () => requestCallStart(callBotId, entry.id),
      };
    })),
  ];
  const trigger = (
    <span data-composer-plus className={cn("flex items-center justify-center text-bui-ink", circle ? "size-9" : "size-7")}>
      <Plus size={18} aria-hidden="true" />
    </span>
  );
  if (!circle && items.length === 1) {
    return (
      <BuiButton variant="ghost" onClick={onAttach} aria-label={t("composer.attachFiles")} title={t("composer.attachFiles")} className="flex h-auto shrink-0 rounded-full bg-transparent p-0">
        {trigger}
      </BuiButton>
    );
  }
  if (!circle) return <ComposerMenu items={items} trigger={trigger} />;
  return (
    <SidebarPopoverMenu
      items={items}
      ariaLabel={t("common.add")}
      triggerTitle={t("common.add")}
      triggerClassName="flex shrink-0 bg-transparent"
      renderTrigger={() => trigger}
    />
  );
}

/** The composer's own + menu: a short list just above the +, in the app's large menu style. Escape or a click
 * elsewhere closes it and hands focus back to the +. */
function ComposerMenu({ items, trigger }: { items: SidebarMenuItem[]; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const motion = useMenuMotion(open);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const rows = () => [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    const list = rows();
    const next = nextMenuIndex(event.key, list.indexOf(document.activeElement as HTMLButtonElement), list.length);
    if (next === null) return;
    event.preventDefault();
    list[next]?.focus();
  };
  return (
    <div ref={rootRef} className="relative flex shrink-0" onKeyDown={open ? onKeyDown : undefined}>
      <BuiButton
        variant="ghost"
        ref={triggerRef}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t("common.add")}
        title={t("common.add")}
        onClick={(event) => {
          const opening = !open;
          setOpen(opening);
          // A keyboard press lands on the first row, as every menu here does.
          if (opening && event.detail === 0) requestAnimationFrame(() => rows()[0]?.focus());
        }}
        className="flex h-auto shrink-0 rounded-full bg-transparent p-0"
      >
        {trigger}
      </BuiButton>
      {motion.shown && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu" data-look="menu"
          aria-label={t("common.add")}
          data-composer-menu
          {...motion.exitProps}
          className={cn(
            "popover-surface absolute bottom-full start-0 z-40 mb-2 w-max min-w-[200px] max-w-[280px] origin-bottom-left rounded-[var(--radius-menu)] bg-bui-surface p-1.5 shadow-bui-overlay",
            motion.className,
          )}
        >
          {items.map((item) => (
            <BuiButton
              key={item.key}
              variant="ghost"
              role="menuitem"
              data-menu-key={item.key}
              disabled={item.disabled}
              onClick={() => {
                close(false);
                item.onSelect();
              }}
              className="flex h-[34px] w-full items-center justify-start gap-2 rounded-[8px] px-3 text-start text-[14px] font-normal text-bui-ink hover:bg-bui-hover focus-visible:bg-bui-hover focus-visible:outline-none disabled:opacity-50"
            >
              <span className={cn("flex size-4 shrink-0 items-center justify-center [&_svg]:size-4 [&_svg]:stroke-[1.5]", item.active ? "text-bui-brand" : "text-bui-muted")} aria-hidden="true">{item.icon}</span>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.trailing}
            </BuiButton>
          ))}
        </div>
      )}
    </div>
  );
}
