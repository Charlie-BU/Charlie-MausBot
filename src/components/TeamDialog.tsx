import { BuiAction, BuiButton, BuiModal, BuiTextField } from "@/beautiful";
import { useRef, useState } from "react";
import { useOverlayPhase } from "@/components/ModalPresence";
import { Plus } from "lucide-react";
import { api, useStore, type Bot } from "@/state/store";
import { BotPickerList } from "./BotPickerList";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";

export function TeamDialog({ section, rename = false, onClose, onRenamed }: {
  section?: string;
  rename?: boolean;
  onRenamed?: (oldName: string, newName: string) => void;
  onClose: () => void;
}) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState(section ?? "");
  const managing = Boolean(section) && !rename;
  const initialMembers = useRef(new Set(managing ? state.bots.filter(bot => !bot.hidden && (bot.section?.trim() ?? "") === section).map(bot => bot.id) : []));
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initialMembers.current));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const open = useOverlayPhase() !== "out";
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const moving = section !== undefined && !rename;
  const title = rename ? t("team.rename") : managing ? t(initialMembers.current.size ? "team.manageBots" : "team.addBots") : moving ? t("team.moveTo", { name: section || t("teamSettings.general") }) : t("team.create");
  const candidates = state.bots.filter((bot) => !bot.hidden && (managing || !moving || (bot.section?.trim() ?? "") !== section));
  const addBotIds = [...picked].filter(id => !initialMembers.current.has(id));
  const removeBotIds = [...initialMembers.current].filter(id => !picked.has(id));
  const unchanged = managing ? !addBotIds.length && !removeBotIds.length : moving && !picked.size;
  const save = async () => {
    if (saving || (!moving && !name.trim()) || unchanged) return;
    if (section === undefined && [...(state.sections ?? []), ...state.bots.map((bot) => bot.section), ...state.groups.map((group) => group.section)].includes(name.trim())) {
      setError(t("team.duplicate"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result: { sections: string[]; bots?: Bot[] } = await api(
        rename || managing ? `/api/sidebar-sections?section=${encodeURIComponent(section!)}` : "/api/sidebar-sections",
        { method: rename ? "PATCH" : managing ? "PUT" : "POST", body: JSON.stringify(rename ? { name: name.trim() } : managing ? { addBotIds, removeBotIds } : { name: name.trim(), botIds: [...picked] }) },
      );
      dispatch({ type: "sections", sections: result.sections });
      for (const bot of result.bots ?? []) dispatch({ type: "botPatched", bot });
      if (rename && section !== undefined) onRenamed?.(section, name.trim());
      onCloseRef.current();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };
  const createBot = () => {
    setError("");
    dispatch({ type: "newBot", section, preserveSelection: true, onError: setError, onCreated: (bot) => {
      initialMembers.current.add(bot.id);
      setPicked(previous => new Set([...previous, bot.id]));
    } });
  };
  return (
    <BuiModal open={open} title={title} width="min(470px, 100%)" blur={false} busy={saving}
      onClose={onClose} closeLabel={t("team.closeDialog")} footer={<>
        <BuiButton variant="ghost" disabled={saving} onClick={onClose}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" loading={saving} disabled={saving || (!moving && !name.trim()) || unchanged} onClick={() => void save()}>
          {saving ? t("team.saving") : rename ? t("folder.saveName") : managing ? t("common.save") : moving ? picked.size ? t(picked.size === 1 ? "team.moveOne" : "team.moveMany", { count: picked.size }) : t("team.moveSelected") : t("team.create")}
        </BuiButton>
      </>}>
      {(!moving || rename) && <label className="mb-3 block text-[13px] text-bui-muted">{t("team.name")}
        <BuiTextField value={name} maxLength={60} disabled={saving} onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !imeComposing(event.nativeEvent)) void save(); }}
          className="mt-1 w-full" />
      </label>}
      {!rename && <>
        <p className="mb-3 text-[13px] leading-relaxed text-bui-muted">
          {managing ? t("team.manageIntro") : moving ? t("team.moveIntro") : t("team.createIntro")} {t("team.moveWarning")}
        </p>
        {managing && <BuiAction kind="link" disabled={saving || state.botCreationPending} onClick={createBot}
          className="mb-3">
          <Plus size={14} />{t("sidebar.newBot")}
        </BuiAction>}
        <fieldset disabled={saving}>
          <legend className="mb-1 text-[12px] font-medium text-bui-muted">{t("team.existingBots")}</legend>
          <BotPickerList bots={candidates} picked={picked} emptyHint={t("team.noBots")} onToggle={(id) => setPicked((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
          })} />
        </fieldset>
      </>}
      {error && <p role="alert" className="mt-3 text-[13px] text-bui-danger">{error}</p>}
    </BuiModal>
  );
}
