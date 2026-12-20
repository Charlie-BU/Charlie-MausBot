import { BuiButton, BuiSearch, GlideMenu } from "@/beautiful";
import { Check, KeyRound, Plus } from "lucide-react";
import type { InstanceInfo } from "@/state/store";
import { engineDisplayName, isClaudeAccount, SIGN_IN_FAMILY_LABEL, signInFamily, splitEngineRail, type SignInFamily } from "@/lib/engine-rail";
import { modelOptionLabel } from "@/lib/model-label";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { InstanceProviderMark } from "./ProviderIcons";
import { hasSavedApiKey, needsCli, needsSignIn } from "./EngineSetup";
import { Select } from "./Select";

type ModelOption = InstanceInfo["models"]["options"][number];

export function engineStatus(instance: InstanceInfo): string {
  if (needsCli(instance)) return t("model.setupRequired");
  if (needsSignIn(instance)) return t("model.signInRequired");
  return instance.snapshot.version ?? t("model.ready");
}

export function apiKeysLabel(instances: InstanceInfo[]): string {
  return t(instances.some(hasSavedApiKey) ? "model.addOrChangeApiKeys" : "model.addApiKeys");
}

export function ModelRow({ option, current, defaultId, onPick }: {
  option: ModelOption;
  current: boolean;
  defaultId: string;
  onPick: () => void;
}) {
  const needsUpdate = option.needsCliUpdate !== undefined;
  const blocked = option.orgBlocked === true || needsUpdate;
  const reason = needsUpdate ? t("chat.claudeUpdate.offer") : t("model.orgBlocked");
  const meta = needsUpdate ? t("engines.updateClaude") : blocked ? reason : [option.provider, option.id === defaultId ? t("model.effort.default") : undefined].filter(Boolean).join(" · ");
  return (
    <BuiButton data-glide-row="" variant="ghost"
      data-menu-row
      data-current-model={current || undefined}
      data-org-blocked={blocked || undefined}
      disabled={blocked}
      aria-pressed={current}
      aria-label={blocked ? `${option.label} · ${reason}` : undefined}
      data-bui-hint={[modelOptionLabel(option), blocked ? reason : option.provider && t("model.provider", { name: option.provider })].filter(Boolean).join(" · ")}
      onClick={onPick}
      className="bui-menu-item group gap-1.5"
    >
      <span className="min-w-0 flex-1 truncate">{modelOptionLabel(option)}</span>
      {meta && <span className="max-w-[38%] truncate text-[12px] font-normal text-bui-muted" data-hint-truncated="" data-bui-hint={meta}>{meta}</span>}
      {option.loaded && (
        <span className="flex shrink-0 items-center gap-1 text-[12px] leading-4 text-bui-muted">
          <span className="size-1.5 rounded-full bg-bui-green" aria-hidden="true" />
          {t("model.loadedNow")}
        </span>
      )}
      {current && <Check size={14} className="shrink-0 text-bui-ink" aria-hidden="true" />}
    </BuiButton>
  );
}

export function ModelSearch({ value, onChange, local }: { value: string; onChange: (value: string) => void; local: boolean }) {
  return (
    <div className="shrink-0 px-3.5 pb-1.5 pt-0.5">
      <BuiSearch label={local ? t("model.searchLocal") : t("model.search")} placeholder={t("model.search")}
        dataAttributes={{ "data-menu-search": "" }} value={value} onChange={onChange} />
    </div>
  );
}

export type RailProvider = {
  instance: InstanceInfo;
  target: InstanceInfo;
  label: string;
  selected: boolean;
};

export function railProviders(instances: InstanceInfo[], selectedInstance: InstanceInfo | undefined,
  claudeInstance: InstanceInfo | undefined, openaiInstance: InstanceInfo | undefined) {
  const firstOf: Record<SignInFamily, InstanceInfo | undefined> = {
    claude: instances.find((instance) => isClaudeAccount(instance) && instance.claudeAccount?.isDefault)
      ?? instances.find(isClaudeAccount),
    openai: instances.find((instance) => signInFamily(instance) === "openai"),
  };
  const opensOn: Record<SignInFamily, InstanceInfo | undefined> = { claude: claudeInstance, openai: openaiInstance };
  const providers = instances.filter((instance) => {
    const family = signInFamily(instance);
    return !family || instance === firstOf[family];
  });
  const entry = (instance: InstanceInfo): RailProvider => {
    const family = signInFamily(instance);
    return {
      instance,
      target: family ? opensOn[family] ?? instance : instance,
      label: family ? SIGN_IN_FAMILY_LABEL[family] : engineDisplayName(instance),
      selected: family ? signInFamily(selectedInstance) === family : instance.instanceId === selectedInstance?.instanceId,
    };
  };
  const { subscription, api, custom } = splitEngineRail(providers);
  return { subscription: subscription.map(entry), api: api.map(entry), custom: custom.map(entry) };
}

const RAIL_LABEL = "max-w-full text-balance break-words pb-0.5 text-center text-[11px] font-medium leading-[14px] text-bui-muted";

export function ModelEngineRail({ instances, selectedInstance, claudeInstance, openaiInstance, onSelect, onAddApiKeys }: {
  instances: InstanceInfo[];
  selectedInstance?: InstanceInfo;
  claudeInstance?: InstanceInfo;
  openaiInstance?: InstanceInfo;
  onSelect: (instance: InstanceInfo) => void;
  onAddApiKeys?: () => void;
}) {
  const { subscription, api, custom: local } = railProviders(instances, selectedInstance, claudeInstance, openaiInstance);
  const railButton = ({ instance, target, selected, label }: RailProvider) => {
    const attention = needsCli(target) || needsSignIn(target) || Boolean(target.snapshot.update);
    const managedBy = target.policy ? t("policy.managedBy", { organization: target.policy.organizationName }) : undefined;
    return (
      <BuiButton data-glide-row="" variant="ghost"
        key={instance.instanceId}
        onClick={() => onSelect(target)}
        aria-label={managedBy ? `${label} · ${managedBy}` : label}
        aria-pressed={selected}
        data-bui-hint={`${label} · ${managedBy ?? engineStatus(target)}`}
        className={cn("rounded-bui-control aria-pressed:bg-bui-surface aria-pressed:shadow-bui-card",
          "group relative size-9 p-0 touch:size-10",
          managedBy && "opacity-40",
        )}
      >
        <InstanceProviderMark instance={target} size={18} subtle={!selected} />
        {target.access === "api" && (
          <span data-rail-key-badge className="absolute bottom-0 left-0 flex size-3.5 items-center justify-center rounded-full bg-bui-surface text-bui-muted">
            <KeyRound size={9} aria-hidden="true" />
          </span>
        )}
        {attention && <span className="absolute bottom-0.5 right-0.5 size-1.5 rounded-full bg-bui-orange ring-2 ring-bui-inset" />}
      </BuiButton>
    );
  };
  return (
    <GlideMenu rowSelector="button" role="group" aria-label={t("settings.engines.title")} className="bui-scroll flex w-[70px] shrink-0 flex-col items-center gap-1.5 overflow-y-auto overscroll-contain border-e border-dashed border-bui-line bg-bui-inset px-1.5 py-3">
      {subscription.length > 0 && <div className={cn(RAIL_LABEL, "pt-0.5")}>{t("model.rail.cloud")}</div>}
      {subscription.map(railButton)}
      {(api.length > 0 || onAddApiKeys) && <div className={cn(RAIL_LABEL, subscription.length > 0 ? "pt-2" : "pt-0.5")}>{t("model.rail.apiKeys")}</div>}
      {api.map(railButton)}
      {onAddApiKeys && (
        <BuiButton variant="ghost" size="sm"
          data-rail-add-api-key
          onClick={onAddApiKeys}
          aria-label={apiKeysLabel(instances)}
          data-bui-hint={apiKeysLabel(instances)}
          className="size-9 border border-dashed border-bui-strong" icon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />} />
      )}
      {local.length > 0 && <div className={cn(RAIL_LABEL, "pt-2")}>{t("model.rail.local")}</div>}
      {local.map(railButton)}
    </GlideMenu>
  );
}

export function ClaudeAccountSelect({ accounts, selectedId, onSelect }: {
  accounts: InstanceInfo[];
  selectedId: string;
  onSelect: (instance: InstanceInfo) => void;
}) {
  return (
    <label className="mt-2 flex min-w-0 items-center gap-2 text-[12px] leading-4 text-bui-muted">
      <span>{t("model.account")}</span>
      <Select size="sm" variant="quiet" className="flex-1"
        aria-label={t("model.account")}
        value={selectedId}
        onChange={(event) => {
          const account = accounts.find((instance) => instance.instanceId === event.target.value);
          if (account) onSelect(account);
        }}
      >
        {accounts.map((account) => <option key={account.instanceId} value={account.instanceId}>{engineDisplayName(account)}</option>)}
      </Select>
    </label>
  );
}
