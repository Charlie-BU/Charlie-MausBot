// Works because styles.css keys skins on [data-skin], not :root[data-skin], so any element opens a skin context for its
// subtree.
import { Check } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { SKINS, applySkin, resolveSkin, type SkinId } from "@/lib/skins";
import { takeOffTheme } from "@/lib/theme/runtime";
import { t, tFromServer } from "@/lib/i18n";
import { useContext } from "react";
import { SettingsLook } from "./SettingsPrimitives";
import { useSkinChoice } from "./ThemeRow";

function Miniature({ skin }: { skin: SkinId }) {
  return (
    <div
      data-skin={skin}
      data-skin-preview=""
      aria-hidden="true"
      className="bui-skin-mini"
    >
      <div className="bui-skin-mini-rail">
        <span className="bui-skin-mini-dot-accent size-[5px] rounded-full" />
        <span className="bui-skin-mini-dot-muted size-[5px] rounded-full" />
        <span className="bui-skin-mini-dot-muted size-[5px] rounded-full" />
      </div>
      <div className="bui-skin-mini-sidebar">
        <span className="bui-skin-mini-pill">
          <span className="bui-skin-mini-dot-accent size-[4px] shrink-0 rounded-full" />
          <span className="bui-skin-mini-ink h-[2px] flex-1 rounded-full" />
        </span>
        <span className="bui-skin-mini-line h-[3px] w-[80%] rounded-full" />
        <span className="bui-skin-mini-line h-[3px] w-[62%] rounded-full" />
        <span className="bui-skin-mini-line h-[3px] w-[74%] rounded-full" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-[4px] p-[6px]">
        <span className="bui-skin-mini-user h-[13px] w-[62%] self-end rounded-md" />
        <div className="bui-skin-mini-card flex w-[88%] flex-col gap-[3px] rounded-md p-[4px]">
          <span className="bui-skin-mini-ink h-[2px] w-full rounded-full" />
          <span className="bui-skin-mini-ink h-[2px] w-[85%] rounded-full" />
          <span className="bui-skin-mini-dot-muted h-[2px] w-[60%] rounded-full" />
        </div>
        <div className="mt-auto flex items-center gap-[4px]">
          <span className="bui-skin-mini-input h-[11px] flex-1 rounded-full" />
          <span className="bui-skin-mini-dot-accent flex size-[11px] items-center justify-center rounded-full">
            <span className="bui-skin-mini-send-glyph h-[1.5px] w-[5px] rounded-full" />
          </span>
        </div>
      </div>
    </div>
  );
}

export function SkinPicker() {
  const active = resolveSkin(useSkinChoice());
  const settings = useContext(SettingsLook);
  if (settings) {
    return (
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4" role="radiogroup" aria-label={t("settings.theme.title")}>
        {SKINS.map((skin) => {
          const selected = skin.id === active;
          return (
            <BuiButton
              key={skin.id}
              variant="ghost"
              role="radio"
              aria-checked={selected}
              onClick={() => { applySkin(skin.id); takeOffTheme(); }}
              title={tFromServer(`skins.tagline.${skin.id}`, skin.tagline)}
              className="bui-skin-tile"
            >
              <span className="bui-skin-tile-frame" data-selected={selected ? "true" : undefined}>
                <Miniature skin={skin.id} />
                {selected && (
                  <span aria-hidden="true" data-skin-check="" className="bui-skin-check">
                    <Check size={12} strokeWidth={2.5} />
                  </span>
                )}
              </span>
              <span className="truncate text-[13px] leading-[18px] text-bui-ink">{skin.name}</span>
            </BuiButton>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {SKINS.map((skin) => {
        const selected = skin.id === active;
        return (
          <BuiButton
            key={skin.id}
            variant="ghost"
            onClick={() => {
              applySkin(skin.id);
              takeOffTheme();
            }}
            aria-pressed={selected}
            className="bui-skin-card"
          >
            <Miniature skin={skin.id} />
            <div className="flex items-start gap-1.5 px-0.5 pb-0.5">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-bui-ink">{skin.name}</div>
                <div className="mt-0.5 text-[11px] leading-4 text-bui-muted">
                  {tFromServer(`skins.tagline.${skin.id}`, skin.tagline)}
                </div>
              </div>
              {selected && <Check size={13} className="mt-0.5 shrink-0 text-bui-ink" />}
            </div>
          </BuiButton>
        );
      })}
    </div>
  );
}
