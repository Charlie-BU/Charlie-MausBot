import { BuiButton, BuiDropdown } from "@/beautiful";
import { Fragment, useRef, useState } from "react";
import { Check, ChevronDown, ListChecks } from "lucide-react";

import { approvalModeFor, type ApprovalMode } from "../../shared/approval-mode";
import { APPROVAL_LEVELS_URL, openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import {
  approvalModeOptions,
  approvalModeOptionsFor,
  approvalModeSelectionRequiresLocalDesktop,
  shownApprovalMode,
} from "@/lib/approval-mode-options";

export {
  approvalModeOptions,
  approvalModeOptionsFor,
  approvalModeSelectionRequiresLocalDesktop,
  type ApprovalModeOption,
} from "@/lib/approval-mode-options";

export function ApprovalModeSelector({
  approvalMode,
  autoApprove,
  providerName,
  driverKind,
  onSelect,
  align = "left",
  menuDirection = "up",
  wide = false,
  busy = false,
  trustedModesAvailable = true,
  trustedModesNotice,
  onManageCommandAllowlist,
}: {
  approvalMode?: ApprovalMode;
  autoApprove?: boolean;
  providerName: string;
  driverKind: string;
  onSelect: (mode: ApprovalMode) => void;
  align?: "left" | "right";
  menuDirection?: "up" | "down";
  wide?: boolean;
  busy?: boolean;
  trustedModesAvailable?: boolean;
  trustedModesNotice?: string;
  onManageCommandAllowlist?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const mode = shownApprovalMode(driverKind, approvalModeFor({ approvalMode, autoApprove }));
  const allOptions = approvalModeOptions();
  const current = approvalModeOptionsFor(driverKind).find((option) => option.mode === mode)
    ?? allOptions.find((option) => option.mode === mode)
    ?? allOptions[0];
  const visibleOptions = approvalModeOptionsFor(driverKind, trustedModesAvailable);
  const requiresLocalDesktop = approvalModeSelectionRequiresLocalDesktop(
    mode,
    trustedModesAvailable,
  );

  const CurrentIcon = current.Icon;
  const modesDisabled = requiresLocalDesktop;
  const allowlistAction = onManageCommandAllowlist && (
    <BuiButton data-glide-row="" className="bui-menu-item" variant="ghost" role="menuitem"
      onClick={() => {
        setOpen(false);
        triggerRef.current?.focus();
        onManageCommandAllowlist();
      }}
    >
      <ListChecks size={16} className="shrink-0 text-bui-muted" />
      {t("commandAllowlist.title")}
    </BuiButton>
  );
  return (
    <BuiDropdown open={open} onOpenChange={setOpen} align={align} placement={menuDirection === "up" ? "top" : "bottom"}
      block={wide} menuWidth={340} estimatedHeight={380} menuLabel={t("approvalMode.menuAria", { provider: providerName })}
      menu={<>
          <div className="px-2 pb-1 pt-1.5">
            <div className="text-[13px] font-medium text-bui-ink">
              {t("approvalMode.question", { provider: providerName })}
            </div>
            {busy && <p role="status" className="mt-1 text-[12px] leading-snug text-bui-muted">{t("approvalMode.whileWorking")}</p>}
            <BuiButton variant="link" role="menuitem"
              onClick={() => void openExternalLink(APPROVAL_LEVELS_URL)}
              className="mt-1"
            >
              {t("approvalMode.learnMore")}
            </BuiButton>
          </div>
          <div role="separator" className="my-1 h-px bg-bui-soft" />
          <div className="flex flex-col gap-1">
            {visibleOptions.map((option) => {
              const selected = option.mode === mode;
              const Icon = option.Icon;
              return (
                <Fragment key={option.mode}>
                  <BuiButton data-glide-row="" variant="ghost"
                    role="menuitemradio"
                    aria-checked={selected}
                    disabled={modesDisabled}
                    data-bui-hint={requiresLocalDesktop ? t("approvalMode.customLocalOnly") : undefined}
                    onClick={() => {
                      if (modesDisabled) return;
                      triggerRef.current?.focus({ preventScroll: true });
                      onSelect(option.mode);
                      setOpen(false);
                    }}
                    className="bui-menu-item items-start text-start"
                  >
                    <Icon size={16} className="mt-px shrink-0 text-bui-muted" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center justify-between gap-3 text-[13px] text-bui-ink">
                        {option.label}
                        {selected && <Check size={14} className="shrink-0" />}
                      </span>
                      <span className="text-[12px] font-normal leading-snug text-bui-muted">
                        {option.description}
                      </span>
                    </span>
                  </BuiButton>
                  {option.mode === "full" && allowlistAction}
                </Fragment>
              );
            })}
            {!visibleOptions.some((option) => option.mode === "full") && allowlistAction}
            {!trustedModesAvailable && (trustedModesNotice || driverKind === "codex" || requiresLocalDesktop) && (
              <div className="px-2 py-1.5 text-[12px] leading-snug text-bui-muted">
                {trustedModesNotice ?? t("approvalMode.customLocalOnlyDot")}
              </div>
            )}
          </div>
      </>}>
      <BuiButton variant={wide ? "default" : "ghost"}
        ref={triggerRef}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("approvalMode.triggerAria", { mode: current.label, provider: providerName })}
        data-bui-hint={wide ? undefined : current.chip}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={event => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={wide ? "w-full justify-between rounded-bui-control" : "size-8 p-0"}
      >
        {wide ? (
          <span className="flex min-w-0 items-center gap-2">
            <CurrentIcon size={14} className="shrink-0 opacity-70" />
            <span className="truncate">{current.label}</span>
          </span>
        ) : (
          <CurrentIcon size={16} className="shrink-0 opacity-80" />
        )}
        {wide && <ChevronDown size={14} aria-hidden className="shrink-0 text-bui-muted" />}
      </BuiButton>
    </BuiDropdown>
  );
}
