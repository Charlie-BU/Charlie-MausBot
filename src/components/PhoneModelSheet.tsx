import { useState, type ReactNode } from "react";
import { BuiButton, BuiDrawer, BuiIconButton, BuiSearch, GlideMenu, SegmentedControl } from "@/beautiful";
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
  const [filter, setFilter] = useState("");
  const allChoices = instance ? modelChoices(instance, instance.models.options) : [];
  const currentChoice = selection.instanceId === instance?.instanceId
    ? allChoices.find(choice => choice.variant === undefined ? selection.model === choice.id : choiceIsSelected(choice, selection))
    : undefined;
  const q = filter.trim().toLowerCase();
  const choices = q ? allChoices.filter((c) => modelOptionLabel(c).toLowerCase().includes(q) || c.id.toLowerCase().includes(q)) : allChoices;
  const message = !instance ? t("model.noProviders")
    : instance.policy ? t("policy.modelBlocked", { organization: instance.policy.organizationName })
    : needsCli(instance) ? t("model.simple.needsSetup", { name: engineDisplayName(instance) })
    : loading && !allChoices.length ? t("model.simple.lookingModels")
    : !allChoices.length ? t("model.simple.noModels") : null;
  return (
    <BuiDrawer topLayer open={!closing} side="bottom" id={id} ariaLabel={t("model.choose")} onClose={onClose}
      dataAttributes={{ "data-phone-model-sheet": closing ? "closing" : "open" }}
      closable={false} composed animateResize>
      <div className="flex max-h-[min(68dvh,34rem)] flex-col pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <header className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-5">
          <BotAvatar bot={bot} size={40} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[18px] font-semibold leading-6">{bot.name}</h2>
            <p className="flex min-w-0 items-center gap-1.5 text-[13px] leading-5 text-bui-muted">
              {instances.length === 1 && instance && <InstanceProviderMark instance={instance} size={14} />}
              <span className="truncate">{currentChoice ? modelOptionLabel(currentChoice) : t("model.section.default")}</span>
            </p>
          </div>
          <BuiIconButton label={t("common.close")} onClick={onClose} icon={<X size={18} />} />
        </header>
        {children ?? <>
          {instances.length > 1 && (
            <SegmentedControl label={t("model.account")} className="bui-model-accounts" roleMode="buttons"
              value={instance?.instanceId}
              onChange={id => {
                const next = instances.find(item => item.instanceId === id);
                if (next) { setFilter(""); onInstance(next); }
              }}
              options={instances.map(item => ({
                value: item.instanceId,
                label: <><InstanceProviderMark instance={item} size={15} />{engineDisplayName(item)}</>,
              }))}
            />
          )}
          {allChoices.length > 6 && !message && (
            <div className="shrink-0 px-4 pb-2 pt-1">
              <BuiSearch label={t("model.search")} value={filter} onChange={setFilter} />
            </div>
          )}
          <GlideMenu key={instance?.instanceId} data-phone-model-list className="bui-scroll min-h-0 overflow-y-auto overscroll-contain px-3 pt-1">
            {!message && q && !choices.length && <p role="status" className="px-2 py-4 text-sm text-bui-muted">{t("model.noMatch", { query: filter.trim() })}</p>}
            {message ? <p role="status" className="px-2 py-4 text-sm text-bui-muted">{message}</p> : instance && choices.map(choice => {
              const selected = currentChoice === choice;
              const unavailable = choice.orgBlocked || choice.needsCliUpdate !== undefined || (!choice.custom && needsSignIn(instance));
              return <BuiButton data-glide-row="" variant="ghost" key={choice.id} disabled={unavailable} aria-pressed={selected} onClick={() => onPick(instance, choice)}
                className="bui-menu-item min-h-12 px-3 text-[14px]">
                <span className="min-w-0 flex-1">
                  <span className="block break-words">{modelOptionLabel(choice)}</span>
                  {choice.variant && <span className="block truncate text-[12px] text-bui-muted">{choice.variant}</span>}
                </span>
                {unavailable && <span className="text-xs">{t("model.simple.unavailable")}</span>}
                {selected && <Check size={16} strokeWidth={1.75} className="shrink-0 text-bui-muted" aria-hidden="true" />}
              </BuiButton>;
            })}
          </GlideMenu>
        </>}
      </div>
    </BuiDrawer>
  );
}
