import { engineDisplayName } from "@/lib/engine-rail";
import { modelLabel, modelProvider } from "@/lib/model-label";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, KeyRound, RefreshCw } from "lucide-react";
import { useStore, currentTaskBot, type Bot, type InstanceInfo, type ModelSelection } from "@/state/store"; import { sameFields, useStoreActions, useStoreSelector } from "@/state/store-select";
import type { EffortLevel } from "../../shared/wire";
import { filterCustomModels, partitionCustomModels, suggestedModels } from "@/lib/custom-models";
import { configuredModelInstances, isClaudeAccount, isCustomOnly, modelsAwaitEngine, SIGN_IN_FAMILY_LABEL, signInFamily } from "@/lib/engine-rail";
import { choiceIsSelected, modelChoices, modelSelectionForPick, takesTypedModels, withTypedModels, type ModelChoice } from "@/lib/model-choices";
export { modelSelectionForPick } from "@/lib/model-choices";
import { pickerPlacement, type PickerPlacement } from "@/lib/picker-placement";
import type { Typeahead } from "@/lib/menu-keys";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { InstanceProviderMark } from "./ProviderIcons";
import { BuiBadge, BuiButton, BuiCard, BuiChip, BuiIconButton, BuiPortalContext, GlideMenu, IconLoader, useBuiScope } from "@/beautiful";
import { ApiKeyHint, EngineSetup, EngineUpdateNotice, InstanceAccountNotes, needsCli, needsSignIn, openKeysFor } from "./EngineSetup";
import { offersLocalModels, probeLocalModels } from "./local-model-probe";
import { ConfirmDialog } from "./ConfirmDialog";
import { ChatGptPlanStatus } from "./ChatGptPlanStatus";
import { approvalModeFor, modelSwitchNeedsAsk } from "../../shared/approval-mode";
import { cn } from "@/lib/cn";
import { useMenuMotion } from "./MenuMotion";
import { apiKeysLabel, ClaudeAccountSelect, engineStatus, ModelEngineRail, ModelRow, ModelSearch } from "./ModelPickerFull";
import { modelMenuKey, modelMenuPointerMove } from "./model-menu-keys";
import { lockedWhileBusy, offersReasoning, useRefocusAfterPick, variantChoices, variantLabel } from "./model-picker-reasoning";
import { BusyModelMenu } from "./ModelPickerBusyMenu";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { t } from "@/lib/i18n";
import { COMPACT_SQUARE } from "@/lib/compact-chip";
import { useAiSwitch } from "@/lib/ai-switch";
import { usePickerPane } from "@/lib/model-picker-pane";
import { USAGE_WARN_WIDENS, UsageBars, UsageMenuRows } from "./EngineUsage";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { PhoneModelSheet } from "./PhoneModelSheet";
import { Select } from "./Select";

const MENU_LABEL = "shrink-0 px-2.5 py-1.5 text-[12px] font-medium leading-4 text-bui-muted";
const MENU_LINE = "flex min-h-9 shrink-0 items-center gap-2 px-3 text-[13px]";
const MENU_TRAILING = "shrink-0 text-bui-muted rtl:-scale-x-100";
const COMPACT_MODEL_COUNT = 5;


export function effortLabel(level: EffortLevel): string {
  return t(`model.effort.${level}` as const);
}

/**
 * Default (undefined) sends nothing and lets the engine decide; `none` is a level the engine is told to use. Only pi
 * offers both.
 */
export function EffortRow({
  bot,
  threadId,
  className,
  label,
  compact = false,
}: {
  bot: Bot;
  threadId?: string;
  className?: string;
  label?: ReactNode;
  compact?: boolean;
}) {
  const { state, dispatch } = useStore();
  const selection = bot.modelSelection;
  const instance = state.instances.find((candidate) => candidate.instanceId === selection.instanceId);
  if (instance?.capabilities?.modelVariants) {
    return <ModelVariantRow bot={bot} threadId={threadId} className={className} label={label} compact={compact} quiet={compact} />;
  }
  const levels = instance?.capabilities?.effortLevels;
  if (!levels?.length) return null;

  if (compact) return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      {label}
      <Select size="sm" variant="quiet" className="max-w-[65%]" aria-label={t("model.effort.label")} value={selection.effort ?? ""}
        onChange={(event) => dispatch({ type: "setModel", botId: bot.id, threadId,
          selection: { ...selection, effort: levels.find((level) => level === event.target.value) } })}>
        <option value="">{t("model.effort.default")}</option>
        {levels.map((level) => <option key={level} value={level}>{effortLabel(level)}</option>)}
      </Select>
    </div>
  );

  return (
    <BuiCard className={className}>
      {label}
      <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={t("model.effort.label")}>
        {[undefined, ...levels].map((level) => (
          <BuiChip key={level ?? "default"}
            pressed={selection.effort === level}
            data-bui-hint={
              level === undefined
                ? t("model.effort.noLevel")
                : t("model.effort.ask", { level: effortLabel(level) })
            }
            onClick={() => dispatch({ type: "setModel", botId: bot.id, threadId, selection: { ...selection, effort: level } })}
          >
            {level === undefined ? t("model.effort.default") : effortLabel(level)}
          </BuiChip>
        ))}
      </div>
    </BuiCard>
  );
}

export function ModelVariantRow({ bot, threadId, className, label, compact = false, wide = false, quiet = false }: {
  bot: Bot;
  threadId?: string;
  className?: string;
  label?: ReactNode;
  compact?: boolean;
  wide?: boolean;
  quiet?: boolean;
}) {
  const { state, dispatch } = useStore();
  const selection = bot.modelSelection;
  const choices = variantChoices(state, selection, threadId ?? bot.threadId);
  if (!choices) return null;
  const { instance, reported, options } = choices;
  const missing = selection.variant !== undefined && !options.some((option) => option.id === selection.variant);
  const unavailable = missing && reported !== undefined;
  const current = reported?.currentValue;
  const choose = (variant?: string) => {
    const { effort: _effort, variant: _variant, ...model } = selection;
    dispatch({ type: "setModel", botId: bot.id, threadId,
      selection: { ...model, ...(variant !== undefined ? { variant } : {}) } });
  };
  if (compact) return (
    <div className={className}>
      <label className="flex items-center justify-between gap-3">
        {label}
        <Select size="sm" variant={quiet ? "quiet" : "field"} aria-label={t("model.variant.label")} className={wide ? "flex-1" : "max-w-[65%]"}
          value={selection.variant === undefined ? "unset" : missing ? "missing" : String(options.findIndex((option) => option.id === selection.variant))}
          onChange={(event) => choose(options[Number(event.target.value)]?.id)}>
          <option value="unset">{t("model.variant.session")}</option>
          {missing && <option value="missing" disabled>{selection.variant} ({unavailable ? t("model.variant.unavailable") : t("model.variant.unverified")})</option>}
          {options.map((option, index) => <option key={option.id} value={String(index)}>{variantLabel(option, instance.driverKind)}</option>)}
        </Select>
      </label>
      {missing && <p className={cn("mt-1 text-bui-muted", quiet ? "text-[12px] leading-4 text-bui-muted" : "text-[11px]")}>{unavailable ? t("model.variant.unavailableHelp") : t("model.variant.unverifiedHelp")}</p>}
    </div>
  );
  return (
    <BuiCard className={className}>
      {label}
      {(selection.variant === undefined || missing) && (
        <p className="mt-2 text-[12px] text-bui-muted">
          {unavailable ? t("model.variant.unavailableChoice", { variant: selection.variant ?? "" })
            : missing ? t("model.variant.unverifiedChoice", { variant: selection.variant ?? "" }) : t("model.variant.none")}
          {current !== undefined && ` ${t("model.variant.sessionValue", { variant: variantLabel(options.find((option) => option.id === current) ?? { id: current, label: current }, instance.driverKind) })}`}
        </p>
      )}
      {selection.variant !== undefined && (
        <BuiButton variant="text" onClick={() => choose()}
          data-bui-hint={t("model.variant.clearHint")}
          className="mt-2 block text-[12px] text-bui-muted underline underline-offset-2 hover:text-bui-ink">
          {t("model.variant.clear")}
        </BuiButton>
      )}
      {options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={t("model.variant.label")}>
          {options.map((option) => (
            <BuiChip key={option.id}
              pressed={selection.variant === option.id}
              data-bui-hint={t("model.variant.use", { variant: variantLabel(option, instance.driverKind) })}
              onClick={() => choose(option.id)}
            >
              {variantLabel(option, instance.driverKind)}
            </BuiChip>
          ))}
        </div>
      )}
    </BuiCard>
  );
}

const POPOVER_WIDTH = 420;
const POPOVER_HEIGHT = 648;
export const SIMPLE_POPOVER_WIDTH = 324;
const MENU_ITSELF = ":scope";

export function ModelPicker({
  bot: shown, threadId, className, contained = false, label, iconOnly = false,
}: {
  bot: Bot;
  threadId?: string;
  className?: string;
  contained?: boolean;
  label?: ReactNode;
  iconOnly?: boolean;
  size?: "sm" | "md";
}) {
  const { dispatch: storeDispatch, refreshInstances, refreshModels: refreshInstanceModels } = useStoreActions(), state = useStoreSelector((s) => ({ instances: s.instances, modelVariantSessions: s.modelVariantSessions, profile: s.bots.find((candidate) => candidate.id === shown.id) }), sameFields);
  const phoneWidth = useMediaQuery(PHONE_LAYOUT);
  const phoneSheet = phoneWidth && !contained && Boolean(threadId);
  const [open, setOpen] = useState(false);
  const { bot, dispatch } = useAiSwitch({ bot: shown, threadId, contained, dispatch: storeDispatch, setOpen: (next) => (next ? openMenu() : setOpen(false)) });
  const canSwitchModel = useOwnerOrAdmin() === true;
  const locked = !canSwitchModel || lockedWhileBusy(state, bot, contained, threadId);
  const motion = useMenuMotion(open && !locked);
  const [railId, setRailId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [loadingInstances, setLoadingInstances] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [probing, setProbing] = useState<ReadonlySet<string>>(() => new Set());
  const [, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [, setFullView] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<{ botId: string; threadId: string;
    selection: ModelSelection; name: string } | null>(null);
  const [placement, setPlacement] = useState<PickerPlacement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuHost, setMenuHost] = useState<HTMLDivElement | null>(null);
  const refreshingRef = useRef(false);
  const lastClaudeIdRef = useRef<string | null>(null);
  const lastOpenaiIdRef = useRef<string | null>(null);
  const focusOnPlace = useRef<string | null>(null);
  const typed = useRef<Typeahead | null>(null);
  const menuId = useId();
  const inside = useRef({ contains: (target: unknown) => [rootRef.current, menuRef.current?.parentElement].some((node) => node?.contains(target as Node)) });

  const floating = typeof document !== "undefined";

  const popoverWidth = POPOVER_WIDTH;
  useLayoutEffect(() => {
    if (!open || phoneSheet) return;
    const place = (event?: Event) => {
      if (event?.type === "scroll" && event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const anchor = triggerRef.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      setPlacement((locked) => pickerPlacement(anchor, { width: popoverWidth, height: menu.offsetHeight }, viewport, locked ?? undefined,
        POPOVER_HEIGHT));
    };
    const settled = (event: Event) => {
      if (event.target instanceof Node && triggerRef.current && event.target.contains(triggerRef.current)) place();
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("animationend", settled, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("animationend", settled, true);
    };
  }, [open, popoverWidth, phoneSheet]);

  useEffect(() => {
    if (!open || !placement || focusOnPlace.current === null) return;
    const menu = menuRef.current;
    const wanted = focusOnPlace.current;
    focusOnPlace.current = null;
    const find = (selector: string) => (selector ? menu?.querySelector<HTMLElement>(selector) : null);
    const target = wanted === MENU_ITSELF ? menu
      : find(wanted) ?? find("[data-menu-search]") ?? find("[data-current-model]:not(:disabled)") ?? find("[data-menu-row]:not(:disabled)") ?? menu;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  }, [open, placement]);

  const profile = (state.profile?.id === bot.id ? state.profile : undefined) ?? bot;
  const selection = profile.modelSelection;
  const refocusAfterPick = useRefocusAfterPick(menuRef, open, selection, query);
  const instances = withTypedModels(state.instances, selection, query);
  const active = instances.find((instance) => instance.instanceId === selection.instanceId);
  const pickerInstances = configuredModelInstances(instances, selection.instanceId);
  const selectedVariantLabel = selection.variant === undefined ? undefined : variantLabel(
    active?.models.options.find((option) => option.id === selection.model)?.variants?.find((option) => option.id === selection.variant)
      ?? { id: selection.variant, label: selection.variant },
    active?.driverKind,
  );
  const claudeAccounts = pickerInstances.filter(isClaudeAccount);
  const openaiAccounts = pickerInstances.filter((instance) => signInFamily(instance) === "openai");
  const openaiRailInstance = openaiAccounts.find((instance) => instance.instanceId === lastOpenaiIdRef.current)
    ?? openaiAccounts.find((instance) => instance.instanceId === selection.instanceId) ?? openaiAccounts[0];
  const multipleClaudeAccounts = state.instances.filter(isClaudeAccount).length > 1;
  const showActiveAccount = (multipleClaudeAccounts && isClaudeAccount(active)) || Boolean(active?.snapshot.chatgptPlan);
  const claudeRailInstance = claudeAccounts.find((instance) => instance.instanceId === lastClaudeIdRef.current)
    ?? claudeAccounts.find((instance) => instance.instanceId === selection.instanceId) ?? claudeAccounts[0];
  const railInstance =
    pickerInstances.find((instance) => instance.instanceId === (railId ?? selection.instanceId)) ?? pickerInstances[0];
  const displayedInstanceId = railInstance?.instanceId;
  // A plan account discovers its allowed models only after sign-in: an empty catalog must still lead to cloud sign-in,
  // never local models.
  const hasOfficialModels = Boolean(railInstance?.snapshot.chatgptPlan || railInstance?.models.options.some((option) => !option.custom));
  const customOnly = isCustomOnly(railInstance);
  const { pane, setPane, loading: loadingList } = usePickerPane({ instanceId: displayedInstanceId, railId, hasOfficialModels, customOnly,
    reading: open && (loadingInstances || refreshingId !== null),
    selectedIsCustom: Boolean(railInstance?.models.options.some((option) => option.id === selection.model && option.custom)) }, () => resetList());

  const refreshOnOpen = useEffectEvent(() => {
    if ((!hasOfficialModels && !customOnly) || modelsAwaitEngine(railInstance)) {
      refreshModels(displayedInstanceId);
      return;
    }
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setLoadingInstances(true);
    void refreshInstances({ cached: true })
      .catch(() => {})
      .finally(() => {
        refreshingRef.current = false;
        setLoadingInstances(false);
      });
  });

  const refreshModels = (instanceId: string | undefined) => {
    if (refreshingRef.current || !instanceId) return;
    refreshingRef.current = true;
    setRefreshingId(instanceId);
    void refreshInstances()
      .then(() => refreshInstanceModels(instanceId))
      .catch(() => {})
      .finally(() => {
        refreshingRef.current = false;
        setRefreshingId(null);
      });
  };

  // An engine with no models listed yet, or only a list it never confirmed, is asked for them, then they are shown.
  useEffect(() => {
    if (open) refreshOnOpen();
  }, [open]);

  useEffect(() => {
    if (bot.busy) setOpen(false);
  }, [bot.busy]);

  usePopoverDismiss(open && !phoneSheet, inside, () => setOpen(false));

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  };

  const resetList = () => {
    setQuery("");
    setShowAll(false);
  };

  const openFor = (instance: InstanceInfo | undefined) => {
    const official = instance?.models.options.filter((option) => !option.custom) ?? [];
    const selectedIsCustom = instance?.models.options.some(
      (option) => option.id === selection.model && option.custom,
    );
    setPane(selectedIsCustom || isCustomOnly(instance) || (official.length === 0 && !instance?.snapshot.chatgptPlan) ? "custom" : "main");
    resetList();
  };

  const lookForLocal = (instance: InstanceInfo) => {
    if (needsCli(instance) || instance.policy || probing.has(instance.instanceId)) return;
    setProbing((current) => new Set(current).add(instance.instanceId));
    void probeLocalModels(instance.instanceId, refreshInstanceModels).then(() => setProbing((current) => {
      const next = new Set(current);
      next.delete(instance.instanceId);
      return next;
    }));
  };

  const openLocalModels = (instance: InstanceInfo) => {
    setPane("custom");
    resetList();
    lookForLocal(instance);
  };

  const openApiKeys = () => {
    close(false);
    dispatch(openKeysFor(railInstance));
  };
  const openEngines = () => {
    close(false);
    dispatch({ type: "toggleAppSettings", open: true, section: "engines" });
  };

  const selectRail = (instance: InstanceInfo) => {
    if (isClaudeAccount(instance)) lastClaudeIdRef.current = instance.instanceId;
    if (signInFamily(instance) === "openai") lastOpenaiIdRef.current = instance.instanceId;
    setRailId(instance.instanceId);
    const official = instance.models.options.filter((option) => !option.custom);
    setPane(isCustomOnly(instance) || (official.length === 0 && !instance.snapshot.chatgptPlan) ? "custom" : "main");
    resetList();
  };

  const openMenu = () => {
    if (locked) return;
    if (active && isClaudeAccount(active)) lastClaudeIdRef.current = active.instanceId;
    if (active && signInFamily(active) === "openai") lastOpenaiIdRef.current = active.instanceId;
    const initial = pickerInstances.find((instance) => instance.instanceId === selection.instanceId) ?? pickerInstances[0];
    setRailId(initial?.instanceId ?? null);
    setFullView(false);
    setExpanded(new Set());
    setPlacement(null);
    openFor(initial);
    focusOnPlace.current = "";
    setOpen(true);
  };


  const pick = (instance: InstanceInfo, model: string, variant?: string) => {
    if (bot.busy || instance.policy) return;
    const nextSelection = modelSelectionForPick(selection, instance, model);
    if (variant !== undefined) nextSelection.variant = variant;
    const targets = [profile, ...(profile.tasks ?? []).map(task => currentTaskBot(profile, task.threadId))];
    if (targets.some((target) => modelSwitchNeedsAsk(approvalModeFor(target),
      state.instances.find((candidate) => candidate.instanceId === target.modelSelection.instanceId)?.driverKind,
      instance.driverKind))) {
      setPendingSwitch({ botId: bot.id, threadId: threadId ?? bot.threadId,
        selection: nextSelection, name: modelLabel(instance, model) });
      close(false);
      return;
    }
    dispatch({
      type: "setModel",
      botId: bot.id,
      threadId: threadId ?? bot.threadId,
      selection: nextSelection,
    });
    // A model with reasoning levels keeps the menu open, so its level can be set next without opening it again;
    // picking a variant row already sets that level.
    if (phoneSheet || variant !== undefined || contained || !offersReasoning(state, instance, nextSelection, threadId ?? bot.threadId)) close(true);
    else refocusAfterPick();
  };


  const official = railInstance ? modelChoices(railInstance, railInstance.models.options.filter((option) => !option.custom)) : [];
  const custom = railInstance?.models.options.filter((option) => option.custom) ?? [];
  const currentModel = selection.instanceId === railInstance?.instanceId
    ? official.find((option) => choiceIsSelected(option, selection))?.id : undefined;
  const filteredOfficial = filterCustomModels(official, query);
  const compactOfficial = railInstance
    ? suggestedModels(official, railInstance.models.default, currentModel, COMPACT_MODEL_COUNT)
    : [];
  const shownOfficial = query ? filteredOfficial : showAll ? official : compactOfficial;
  const filteredCustom = filterCustomModels(custom, query);
  const { pinned, rest } = partitionCustomModels(filteredCustom);
  const blocked = railInstance
    ? pane === "custom"
      ? needsCli(railInstance)
      : needsCli(railInstance) || needsSignIn(railInstance)
    : false;
  const canOpenCustom = Boolean(railInstance && !needsCli(railInstance));
  const canReturnToOfficial = official.length > 0 && !isCustomOnly(railInstance);
  const lookingForLocal = Boolean(railInstance && probing.has(railInstance.instanceId));
  const lookingForLocalStatus = (
    <div role="status" className={cn(MENU_LINE, "justify-center text-bui-muted")}>
      <IconLoader size={14} className="shrink-0" aria-hidden="true" />
      {t("model.lookingLocal")}
    </div>
  );
  const remote = window.ogb?.remoteClient?.active === true;


  const renderRow = (option: ModelChoice) => (
    <ModelRow
      key={option.id}
      option={option}
      current={selection.instanceId === railInstance?.instanceId && choiceIsSelected(option, selection)}
      defaultId={railInstance?.models.default ?? ""}
      onPick={() => railInstance && pick(railInstance, option.nativeModel ?? option.id, option.variant)}
    />
  );

  const onMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    if (event.key !== "Escape") return modelMenuKey(event, { query, typed, close: () => close(true) });
    event.preventDefault();
    event.stopPropagation();
    if (query) {
      setQuery("");
      refocusAfterPick();
    } else if (pane === "custom" && canReturnToOfficial) setPane("main");
    else close(true);
  };

  const summary = active
    ? `${engineDisplayName(active)} · ${modelLabel(active, selection.model)}${
        modelProvider(active, selection.model) ? ` · ${modelProvider(active, selection.model)}` : ""
      }${selectedVariantLabel ? ` · ${selectedVariantLabel}` : selection.effort
        ? ` · ${t("model.effort.summary", { level: effortLabel(selection.effort) })}` : ""}`
    : selection.model;
  const busyLine = bot.busy ? `\n${t(threadId ? "model.threadBusy" : "model.busy")}` : "";

  const triggerProps = {
    ref: triggerRef,
    "data-tour": "model",
    type: "button" as const,
    disabled: locked,
    onClick: () => (open ? close(false) : openMenu()),
    onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "Escape" && open) {
        event.preventDefault();
        event.stopPropagation();
        close(false);
      } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !open) {
        event.preventDefault();
        openMenu();
      }
    },
    "aria-label": iconOnly ? summary : undefined,
    "aria-expanded": open && !locked,
    "aria-haspopup": "dialog" as const,
    "aria-controls": open ? menuId : undefined,
    "data-bui-hint": `${summary}${busyLine}`,
  };

  const menuScope = useBuiScope(cn("bui-flyout bui-model-picker z-[80] flex flex-col overflow-hidden", motion.className));
  const trigger = (
    <BuiButton variant="ghost"
      {...triggerProps}
      className={cn(
        "group flex items-center gap-1.5 rounded-full py-1 pl-2 pr-2.5 text-[13px] text-bui-ink disabled:cursor-not-allowed",
        contained
          ? "interaction:bg-bui-hover aria-expanded:bg-bui-canvas disabled:opacity-50 disabled:hover:bg-transparent"
          : iconOnly
            ? "size-9 max-md:size-11 justify-center border border-bui-line bg-bui-surface p-0 interaction:bg-bui-hover"
            : "min-h-8 bg-bui-surface shadow-bui-card interaction:bg-bui-hover aria-expanded:bg-bui-hover disabled:text-bui-muted",
        !iconOnly && !contained && active && !showActiveAccount && cn(COMPACT_SQUARE, USAGE_WARN_WIDENS),
      )}
    >
      {active && (contained
        ? <InstanceProviderMark instance={active} size={14} subtle />
        : <span className="flex shrink-0 group-disabled:opacity-50"><InstanceProviderMark instance={active} size={iconOnly ? 20 : 14} subtle /></span>)}
      {iconOnly && !active && <ChevronDown size={20} />}
      {!iconOnly && <>
        {!contained && active && showActiveAccount && (
          <span data-model-account-compact className="hidden max-w-20 truncate @max-4xl/chathead:inline">{engineDisplayName(active)}</span>
        )}
        <span className={cn("flex min-w-0 items-center gap-1", !contained && active && "@max-4xl/chathead:hidden")}>
          <span className="max-w-[160px] truncate">
            {active && showActiveAccount && (
              <span data-model-account className="text-bui-muted">{engineDisplayName(active)} · </span>
            )}
            {modelLabel(active, selection.model)}
            {active && modelProvider(active, selection.model) && (
              <span className="text-bui-muted"> · {modelProvider(active, selection.model)}</span>
            )}
          </span>
          {selectedVariantLabel !== undefined ? (
            <span data-model-variant className="max-w-[120px] truncate text-bui-muted">· {selectedVariantLabel}</span>
          ) : selection.effort && (
            <span data-model-effort className="shrink-0 text-bui-muted">
              · {effortLabel(selection.effort)}
            </span>
          )}
        </span>
        <UsageBars engine={selection.instanceId} model={selection.model} compact={!contained} />
        <ChevronDown
          size={12}
          className={cn(
            "text-bui-muted transition-transform",
            open && "rotate-180",
            !contained && active && "@max-4xl/chathead:hidden",
          )}
        />
      </>}
    </BuiButton>
  );

  const fullPane = (
    <>
      <div className="flex min-h-0 min-w-0 flex-1">
        {pickerInstances.length > 0 && <ModelEngineRail instances={pickerInstances} selectedInstance={railInstance} claudeInstance={claudeRailInstance} openaiInstance={openaiRailInstance} onSelect={selectRail}
          onAddApiKeys={remote ? undefined : openApiKeys} />}

        <div className="bui-scroll flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          {railInstance ? (
            <>
              <div className="shrink-0 px-3.5 pb-2.5 pt-3 [@media(max-height:520px)]:py-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="truncate text-[14px] font-semibold leading-5 text-bui-ink">{signInFamily(railInstance) ? SIGN_IN_FAMILY_LABEL[signInFamily(railInstance)!] : engineDisplayName(railInstance)}</div>
                  <div className="flex min-w-0 max-w-[62%] items-center gap-1">
                    <BuiIconButton size="sm" data-model-refresh
                      label={loadingInstances || refreshingId !== null
                        ? t("model.refreshing", { name: engineDisplayName(railInstance) })
                        : t("model.refresh", { name: engineDisplayName(railInstance) })}
                      title={t("model.refreshTitle")}
                      icon={<RefreshCw size={14} strokeWidth={1.5} aria-hidden />}
                      loading={loadingInstances || refreshingId !== null}
                      onClick={() => refreshModels(railInstance.instanceId)} />
                    <BuiBadge tone={blocked ? "orange" : "green"} className="max-w-36 truncate">
                      {pane === "custom" && !blocked && railInstance.access !== "api" ? t("model.localModels") : engineStatus(railInstance)}
                    </BuiBadge>
                  </div>
                </div>
                {threadId && !contained && <p className="mt-1 text-[12px] text-bui-muted">{t("model.simple.botsModelScope", { name: profile.name })}</p>}
                {isClaudeAccount(railInstance) && claudeAccounts.length > 1 && (
                  <ClaudeAccountSelect accounts={claudeAccounts} selectedId={railInstance.instanceId} onSelect={selectRail} />
                )}
                {signInFamily(railInstance) === "openai" && openaiAccounts.length > 1 && (
                  <ClaudeAccountSelect accounts={openaiAccounts} selectedId={railInstance.instanceId} onSelect={selectRail} />
                )}
                <InstanceAccountNotes instance={railInstance} listsModels={pane === "main"} />
                {railInstance.snapshot.chatgptPlan && railInstance.snapshot.authenticated && (
                  <ChatGptPlanStatus key={railInstance.instanceId} instanceId={railInstance.instanceId} />
                )}
                {railInstance.access === "api"
                  ? <ApiKeyHint instance={railInstance} />
                  : pane === "custom" && <div className="mt-0.5 text-[12px] leading-4 text-bui-muted">{t("model.localHint")}</div>}
              </div>

              {pane === "custom" && canReturnToOfficial && (
                <div className="shrink-0 px-1.5 pb-1">
                  <BuiButton data-glide-row="" variant="ghost"
                    data-menu-row
                    onClick={() => {
                      setPane("main");
                      resetList();
                    }}
                    className="bui-menu-item text-bui-muted hover:text-bui-ink"
                  >
                    <ChevronLeft size={16} strokeWidth={1.5} className="shrink-0 rtl:-scale-x-100" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{t("model.backTo", { name: engineDisplayName(railInstance) })}</span>
                  </BuiButton>
                </div>
              )}

              {railInstance.policy ? (
                <div data-policy-blocked className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-3 pt-1 text-[13px] leading-[18px] text-bui-muted">
                  <p className="font-medium text-bui-ink">{t("policy.managedBy", { organization: railInstance.policy.organizationName })}</p>
                  <p className="mt-1">{t(railInstance.policy.team ? "policy.teamModelBlocked" : "policy.modelBlocked", { organization: railInstance.policy.organizationName })}</p>
                </div>
              ) : blocked ? (
                <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-1">
                  <EngineSetup instance={railInstance} intent={pane === "custom" ? "inject" : "cloud"} quiet={false} onHost={remote} />
                  {!remote && railInstance.claudeAccount && needsSignIn(railInstance) && pane !== "custom" && (
                    <p className="mt-2 px-1.5 text-[12px] leading-4 text-bui-muted">
                      {railInstance.claudeAccount.signInShell === "powershell" && `${t("engines.account.powershell")} `}
                      {t("engines.account.signInHint")}
                    </p>
                  )}
                  <p className="mt-2 text-center text-[12px] leading-4 text-bui-muted">
                    {railInstance.snapshot.chatgptPlan ? t("engineSetup.chatgpt.modelsAfterSignIn") : pane === "main" && official.length > 0
                      ? official.length === 1
                        ? t("model.afterSetupOne")
                        : t("model.afterSetupMany", { count: official.length })
                      : t("model.localSoon")}
                  </p>
                </div>
              ) : (
                <>
                  {((pane === "main" && (official.length > COMPACT_MODEL_COUNT || takesTypedModels(railInstance))) ||
                    (pane === "custom" && custom.length > COMPACT_MODEL_COUNT)) && (
                    <ModelSearch
                      value={query}
                      local={pane === "custom"}
                      onChange={(value) => {
                        setQuery(value);
                        if (value) setShowAll(true);
                      }}
                    />
                  )}

                  <GlideMenu rowSelector="[data-menu-row]" data-model-list className="bui-scroll flex min-h-[min(180px,30dvh)] flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1.5 pb-2">
                    {pane === "main" && loadingList ? (
                      <div role="status" className={cn(MENU_LINE, "justify-center text-bui-muted")}>
                        <IconLoader size={14} className="shrink-0" aria-hidden="true" />
                        {t("model.loadingModels", { name: engineDisplayName(railInstance) })}
                      </div>
                    ) : pane === "main" ? (
                      <>
                        {railInstance.snapshot.update && (
                          <EngineUpdateNotice compact update={railInstance.snapshot.update} instance={railInstance} className="mx-0.5 mb-1.5" />
                        )}
                        <div className={MENU_LABEL}>
                          {query
                            ? t("model.results", { count: filteredOfficial.length })
                            : showAll
                              ? t("model.allModels", { count: official.length })
                              : t("model.suggested")}
                        </div>
                        {shownOfficial.map(renderRow)}
                        {shownOfficial.length === 0 && (
                          <div className="px-2 py-5 text-center text-[13px] leading-[18px] text-bui-muted">
                            {t("model.noMatch", { query: query.trim() })}
                          </div>
                        )}
                        {!query && !showAll && official.length > compactOfficial.length && (
                          <BuiButton data-glide-row="" variant="ghost" data-menu-row onClick={() => setShowAll(true)} className="bui-menu-item text-bui-muted hover:text-bui-ink">
                            <span className="min-w-0 flex-1 truncate">{t("model.showAll", { count: official.length })}</span>
                            <ChevronDown size={16} strokeWidth={1.5} className={MENU_TRAILING} aria-hidden="true" />
                          </BuiButton>
                        )}
                        {!query && showAll && official.length > COMPACT_MODEL_COUNT && (
                          <BuiButton data-glide-row="" variant="ghost" data-menu-row onClick={() => setShowAll(false)} className="bui-menu-item text-bui-muted hover:text-bui-ink">
                            <span className="min-w-0 flex-1 truncate">{t("model.showSuggested")}</span>
                            <ChevronUp size={16} strokeWidth={1.5} className={MENU_TRAILING} aria-hidden="true" />
                          </BuiButton>
                        )}
                      </>
                    ) : (
                      <>
                        {lookingForLocal && custom.length > 0 && lookingForLocalStatus}
                        {pinned.length > 0 && <div className={MENU_LABEL}>{t("model.loadedNow")}</div>}
                        {pinned.map(renderRow)}
                        {pinned.length > 0 && rest.length > 0 && <div role="separator" className="mx-2 my-1 h-px shrink-0 bg-bui-soft" />}
                        {rest.map(renderRow)}
                        {custom.length === 0 && (lookingForLocal ? lookingForLocalStatus : (
                          <div className="px-3 py-6 text-center">
                            <div className="text-[13px] leading-[18px] text-bui-ink">{t("model.noLocal")}</div>
                            <div className="mt-1 text-[12px] leading-4 text-bui-muted">{t("model.noLocalHint")}</div>
                          </div>
                        ))}
                        {custom.length > 0 && filteredCustom.length === 0 && (
                          <div className="px-2 py-5 text-center text-[13px] leading-[18px] text-bui-muted">
                            {t("model.noMatch", { query: query.trim() })}
                          </div>
                        )}
                      </>
                    )}
                  </GlideMenu>
                </>
              )}

              {!contained && (
                <EffortRow
                  compact
                  bot={shown}
                  threadId={threadId}
                  className="shrink-0 border-t border-dashed border-bui-line px-3.5 py-2 [@media(max-height:520px)]:py-0.5"
                  label={<span className="text-[13px] leading-[18px] text-bui-ink">{active?.capabilities?.modelVariants ? t("model.simple.reasoning") : t("model.section.effort")}</span>}
                />
              )}

              {pane === "main" && offersLocalModels(railInstance, custom.length) && (
                <BuiButton data-glide-row="" variant="ghost"
                  data-model-local-entry
                  data-menu-row
                  aria-label={
                    custom.length > 0
                      ? t("model.useLocalCount", { count: custom.length })
                      : t("model.useLocal")
                  }
                  disabled={!canOpenCustom}
                  onClick={() => openLocalModels(railInstance)}
                  className="bui-menu-item min-h-10 justify-between rounded-none border-t border-bui-soft px-3.5"
                >
                  <span>{t("model.useLocal")}</span>
                  <span className="flex items-center gap-2">
                    {custom.length > 0 && (
                      <span className="text-[12px] leading-4 text-bui-muted">{t("model.available", { count: custom.length })}</span>
                    )}
                    <ChevronRight size={16} strokeWidth={1.5} className={MENU_TRAILING} aria-hidden="true" />
                  </span>
                </BuiButton>
              )}
            </>
          ) : (
            <div className="px-3.5 py-5 text-[13px] leading-[18px] text-bui-muted">{t("model.noProviders")}</div>
          )}
          {!remote && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-bui-soft bg-bui-inset p-1.5 [@media(max-height:520px)]:py-0.5">
              <BuiButton variant="text" onClick={openEngines}
                className="min-h-7 min-w-0 px-2 text-start hover:text-bui-ink">
                {t("settings.engines.title")}
              </BuiButton>
              <BuiButton variant="text" data-model-add-api-keys onClick={openApiKeys}
                className="flex min-h-7 min-w-0 items-center gap-1.5 px-2 text-start hover:text-bui-ink">
                <KeyRound size={14} strokeWidth={1.5} aria-hidden="true" />
                {apiKeysLabel(pickerInstances)}
              </BuiButton>
            </div>
          )}
        </div>
      </div>
    </>
  );

  const menu = phoneSheet ? motion.shown && (
    <PhoneModelSheet closing={motion.closing} bot={profile} id={menuId} instances={pickerInstances} instance={railInstance} selection={selection} loading={loadingList}
      onInstance={selectRail} onClose={() => close(true)} onPick={(instance, choice) => pick(instance, choice.nativeModel ?? choice.id, choice.variant)}>
      {bot.busy ? (
        <p className="px-5 pb-3 text-sm text-bui-muted">{t("model.threadBusy")}</p>
      ) : undefined}
    </PhoneModelSheet>
  ) : motion.shown && (
    <div ref={setMenuHost} className="contents">
      <BuiPortalContext.Provider value={menuHost}>
        <div
          ref={menuRef}
          id={menuId}
          data-model-picker-content
          role="dialog"
          aria-label={t("model.choose")}
          aria-modal="false"
          tabIndex={-1}
          {...motion.exitProps}
          onKeyDown={onMenuKey}
          onPointerMove={modelMenuPointerMove}
          style={floating ? {
            position: "fixed",
            left: placement?.left ?? 0,
            top: placement?.top,
            bottom: placement?.bottom,
            width: placement?.width ?? popoverWidth,
            maxHeight: placement?.maxHeight,
            transformOrigin: placement?.origin,
            visibility: placement ? undefined : "hidden",
          } : { width: popoverWidth }}
          {...menuScope}
        >
          <UsageMenuRows engine={selection.instanceId} />
          {bot.busy ? <BusyModelMenu bot={shown} threadId={threadId} variants={Boolean(active?.capabilities?.modelVariants)} /> : fullPane}
        </div>
      </BuiPortalContext.Provider>
    </div>
  );

  return (
    <div ref={rootRef} className={cn(contained ? "w-full" : "relative", className)}>
      {contained ? (
        <div className="flex items-center justify-between gap-4">
          {label}
          {trigger}
        </div>
      ) : (
        trigger
      )}
      {menu && floating ? createPortal(menu, triggerRef.current?.closest("dialog[open]") ?? document.body) : menu}
      <ConfirmDialog
        open={pendingSwitch !== null}
        title={t("model.providerSwitch.title")}
        body={t("model.providerSwitch.botBody", {
          model: pendingSwitch?.name ?? "",
        })}
        tone="neutral"
        confirmLabel={t("model.providerSwitch.confirm")}
        onCancel={() => setPendingSwitch(null)}
        onConfirm={() => {
          if (!pendingSwitch || bot.busy || pendingSwitch.botId !== bot.id || pendingSwitch.threadId !== (threadId ?? bot.threadId)) {
            setPendingSwitch(null); return;
          }
          dispatch({ type: "setModel", botId: pendingSwitch.botId, threadId: pendingSwitch.threadId,
            selection: pendingSwitch.selection,
            resetApprovalToAsk: true });
          setPendingSwitch(null);
        }}
      />
    </div>
  );
}
