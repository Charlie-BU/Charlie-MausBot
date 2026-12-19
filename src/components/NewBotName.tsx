import { BuiButton, BuiModal, BuiTextField } from "@/beautiful";
import { useEffect, useId, useState } from "react";
import { t } from "@/lib/i18n";
import { chooseGlyph, glyph } from "../../shared/glyph";
import { GlyphAvatar } from "./GlyphAvatar";
import { GlyphPicker } from "./GlyphPicker";
import { setNewBotNameAsker, type NewIdentity } from "@/lib/new-bot";
import { imeComposing } from "@/lib/send-key";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";

export function NewBotNameHost() {
  const [answer, setAnswer] = useState<((name: NewIdentity | null) => void) | null>(null);
  const [name, setName] = useState("");
  const [look, setLook] = useState<NewIdentity>({ name: "", color: "purple" });
  const formId = useId();
  useEffect(() => {
    let pending: ((value: NewIdentity | null) => void) | undefined;
    setNewBotNameAsker(bots => new Promise((resolve) => {
      const { shape, ink } = chooseGlyph({ color: "purple", mascotBody: "hexagon" }, bots);
      setLook({ name: "", color: "purple", mascotBody: glyph(shape, ink) });
      setName("");
      pending = resolve;
      setAnswer(() => resolve);
    }));
    return () => { pending?.(null); setNewBotNameAsker(null); };
  }, []);
  const open = answer !== null;
  const done = (value: NewIdentity | null) => { setAnswer(null); answer?.(value); };
  const create = () => { if (name.trim()) done({ ...look, name: name.trim() }); };
  return (
    <BuiModal open={open} layout="confirm" title={t("sidebar.newBotSimple")} closeLabel={t("common.close")}
      onClose={() => done(null)} dataAttributes={{ "data-new-bot-name": "" }}
      footer={<>
        <BuiButton variant="ghost" onClick={() => done(null)}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" form={formId} htmlType="submit" disabled={!name.trim()}>{t("newBot.create")}</BuiButton>
      </>}>
      <form id={formId} className="space-y-4"
        onSubmit={(event) => { event.preventDefault(); create(); }}
        onKeyDown={(event) => { if (imeComposing(event.nativeEvent)) event.stopPropagation(); }}>
        <div className="flex justify-center"><GlyphAvatar bot={look} size={72} /></div>
        <label className="block text-[13px] font-medium">{t("botSettings.simple.name")}
          <BuiTextField data-autofocus="" dir="auto" value={name} maxLength={BOT_PROFILE_LIMITS.name}
            onChange={(event) => setName(event.target.value)} className="mt-1.5" />
        </label>
        <GlyphPicker bot={look} onPatch={patch => setLook(prev => ({ ...prev, ...patch }))} />
      </form>
    </BuiModal>
  );
}
