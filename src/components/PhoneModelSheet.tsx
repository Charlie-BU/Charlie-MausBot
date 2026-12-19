import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BuiAction, BuiIconButton, BuiSearch, useBuiScope } from "@/beautiful";
import { Check, X } from "lucide-react";
import { engineDisplayName } from "@/lib/engine-rail";
import { t } from "@/lib/i18n";
import { choiceIsSelected, modelChoices, type ModelChoice } from "@/lib/model-choices";
import { modelOptionLabel } from "@/lib/model-label";
import type { Bot, InstanceInfo, ModelSelection } from "@/state/store";
import { needsCli, needsSignIn } from "./EngineSetup";
import { BotAvatar } from "./Avatar";
import { InstanceProviderMark } from "./ProviderIcons";

export function PhoneModelSheet({ id, bot, closing, instances, instance, selection, loading, onInstance, onPick, onClose, children }: {
  id: string;
  bot: Bot;
  closing: boolean;
  instances: InstanceInfo[];
  instance?: InstanceInfo;
  selection: ModelSelection;
  loading: boolean;
  onInstance(instance: InstanceInfo): void;
  onPick(instance: InstanceInfo, choice: ModelChoice): void;
  onClose(): void;
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");
  useLayoutEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    const body = content.current!;
    const measure = () => sheet.style.setProperty("--sheet-height", `${body.getBoundingClientRect().height}px`);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(body);
    return () => { observer?.disconnect(); sheet.close(); };
  }, []);
  const scope = useBuiScope("fixed left-[var(--rail-beside,0px)] right-0 bottom-0 top-auto m-0 w-auto max-w-none overflow-hidden rounded-t-bui-window bg-bui-surface p-0 shadow-bui-overlay backdrop:bg-bui-scrim");
  const allChoices = instance ? modelChoices(instance, instance.models.options) : [];
  const q = filter.trim().toLowerCase();
  const choices = q ? allChoices.filter((c) => modelOptionLabel(c).toLowerCase().includes(q) || c.id.toLowerCase().includes(q)) : allChoices;
  const message = !instance ? t("model.noProviders")
    : instance.policy ? t("policy.modelBlocked", { organization: instance.policy.organizationName })
    : needsCli(instance) ? t("model.simple.needsSetup", { name: engineDisplayName(instance) })
    : loading && !allChoices.length ? t("model.simple.lookingModels")
    : !allChoices.length ? t("model.simple.noModels") : null;
  return (
    <dialog ref={dialog} id={id} data-phone-model-sheet={closing ? "closing" : "open"} aria-label={t("model.choose")}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === dialog.current) onClose(); }}
      {...scope}>
      <div ref={content} inert={closing || undefined} className="flex max-h-[min(68dvh,34rem)] flex-col pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <header className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-5">
          <BotAvatar bot={bot} size={40} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[18px] font-semibold leading-6">{bot.name}</h2>
            <p className="text-[13px] leading-5 text-bui-muted">{t("model.section.default")}</p>
          </div>
          <BuiIconButton label={t("common.close")} onClick={onClose} icon={<X size={18} />} />
        </header>
        {children ?? <>
          {instances.length > 0 && <div role="group" aria-label={t("model.account")} className="flex shrink-0 flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {instances.map(item => <BuiAction kind="chip" key={item.instanceId} aria-pressed={item.instanceId === instance?.instanceId}
              onClick={() => onInstance(item)} className="min-h-11 whitespace-nowrap px-3 text-[13px]">
              <InstanceProviderMark instance={item} size={15} />
              {engineDisplayName(item)}
            </BuiAction>)}
          </div>}
          <div key={instance?.instanceId} data-phone-model-list className="min-h-0 overflow-y-auto overscroll-contain border-t border-dashed border-bui-line px-3 pt-2">
            {allChoices.length > 6 && !message && (
              <div className="sticky top-0 z-10 bg-bui-surface px-1 py-2">
                <BuiSearch label={t("model.search")} value={filter} onChange={setFilter} onKeyDown={event => {
                  if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onClose();
                }} />
              </div>
            )}
            {!message && q && !choices.length && <p role="status" className="px-2 py-4 text-sm text-bui-muted">{t("model.noMatch", { query: filter.trim() })}</p>}
            {message ? <p role="status" className="px-2 py-4 text-sm text-bui-muted">{message}</p> : instance && choices.map(choice => {
              const selected = selection.instanceId === instance.instanceId && (choice.variant === undefined ? selection.model === choice.id : choiceIsSelected(choice, selection));
              const unavailable = choice.orgBlocked || choice.needsCliUpdate !== undefined || (!choice.custom && needsSignIn(instance));
              return <BuiAction kind="option" key={choice.id} disabled={unavailable} aria-pressed={selected} onClick={() => onPick(instance, choice)}
                className="min-h-12 px-3 text-[14px]">
                <span className="min-w-0 flex-1">
                  <span className="block break-words">{modelOptionLabel(choice)}</span>
                  {choice.variant && <span className="block truncate text-[12px] text-bui-muted">{choice.variant}</span>}
                </span>
                {unavailable && <span className="text-xs">{t("model.simple.unavailable")}</span>}
                {selected && <Check size={16} strokeWidth={1.75} className="shrink-0 text-bui-muted" aria-hidden="true" />}
              </BuiAction>;
            })}
          </div>
        </>}
      </div>
    </dialog>
  );
}
