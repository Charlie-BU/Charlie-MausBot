import { useMenuMotion } from "./MenuMotion";
import { useEffect, useRef, useState } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { t } from "@/lib/i18n";
import { X } from "lucide-react";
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
  const input = useRef<HTMLInputElement>(null);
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
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, [open]);
  const motion = useMenuMotion(open);
  if (!motion.shown) return null;
  const done = (value: NewIdentity | null) => { setAnswer(null); answer?.(value); };
  const create = () => { if (name.trim()) done({ ...look, name: name.trim() }); };
  return createPortal(
    <div {...motion.exitProps} data-overlay-fade={motion.closing ? "out" : "in"} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) done(null); }}>
      <form data-new-bot-name role="dialog" aria-modal="true" aria-labelledby="new-bot-name-title"
        className="relative max-h-[92dvh] w-full max-w-[440px] overflow-y-auto rounded-2xl border border-hairline/50 bg-panel p-5 text-ink shadow-2xl"
        onSubmit={(event) => { event.preventDefault(); create(); }}
        onKeyDown={(event) => {
          if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
          if (event.key === "Escape") { event.stopPropagation(); done(null); }
          if (event.key !== "Tab") return;
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("input, button:enabled")];
          const first = controls[0], last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }}>
        <h2 id="new-bot-name-title" className="mb-3 text-center text-[17px] font-semibold">{t("sidebar.newBotSimple")}</h2>
        <button className="absolute end-4 top-4 rounded-full p-1 text-ink-secondary interaction:bg-raised" aria-label={t("common.close")} type="button" onClick={() => done(null)}><X size={18} /></button>
        <div className="mb-4 flex justify-center"><GlyphAvatar bot={look} size={90} /></div>
        <label className="block text-[13px] text-ink-secondary">{t("botSettings.simple.name")}
          <input ref={input} dir="auto" value={name} maxLength={BOT_PROFILE_LIMITS.name} onChange={(event) => setName(event.target.value)}
            className="mt-1 w-full rounded-lg border border-hairline/50 bg-inset px-3 py-2 text-[14px] text-ink" />
        </label>
        <div className="mt-3"><GlyphPicker bot={look} onPatch={patch => setLook(prev => ({ ...prev, ...patch }))} /></div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => done(null)} className="rounded-full bg-control px-3 py-2 text-[13px] text-ink-secondary interaction:bg-raised/50">{t("common.cancel")}</button>
          <button type="submit" disabled={!name.trim()} className="rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-white disabled:opacity-40">{t("newBot.create")}</button>
        </div>
      </form>
    </div>, document.body,
  );
}
