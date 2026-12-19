import { BuiButton, BuiEditor, BuiTextField } from "@/beautiful";
import { SquareSlash } from "lucide-react";
import { useState } from "react";

import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import {
  WRITTEN_SKILL_SOURCE, writtenSkillMd, writtenSkillProblem, type WrittenSkillProblem,
} from "../../../shared/written-skill";
import { useBotEditor } from "./BotEditorContext";

const PROBLEM_KEY = {
  name: "skills.write.problem.name",
  reserved: "skills.write.problem.reserved",
  taken: "skills.write.problem.taken",
  description: "skills.write.problem.description",
  instructions: "skills.write.problem.instructions",
} as const satisfies Record<WrittenSkillProblem, string>;

export function WriteCommandCard({ bot, taken, onSaved }: { bot: Bot; taken: readonly string[]; onSaved: () => void }) {
  const { request: api } = useBotEditor();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const draft = { name: name.trim(), description, instructions };
  const problem = writtenSkillProblem(draft, taken);
  const touched = Boolean(name.trim() || description.trim() || instructions.trim());

  const save = async () => {
    if (problem || saving) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api(`/api/bots/${bot.id}/skill-template`, {
        method: "POST",
        body: JSON.stringify({
          name: draft.name,
          description: "",
          warnings: [],
          source: WRITTEN_SKILL_SOURCE,
          text: writtenSkillMd(draft),
          enabled: true,
        }),
      });
      setMessage(t("skills.write.saved", { name: draft.name }));
      setName("");
      setDescription("");
      setInstructions("");
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.write.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bui-card min-w-0 p-4">
      <div className="flex items-center gap-2">
        <SquareSlash size={16} className="text-bui-muted" />
        <div className="text-[14px] font-semibold text-bui-ink">{t("skills.write.title")}</div>
      </div>
      <div className="mt-1 text-[12px] leading-relaxed text-bui-muted">{t("skills.write.hint")}</div>
      <form
        className="@container mt-3 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-2 @[372px]:grid-cols-[8rem_minmax(0,1fr)]">
          <div className="relative min-w-0">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[15px] text-bui-muted">/</span>
            <BuiTextField
              className="pl-6 font-mono"
              placeholder={t("skills.write.namePlaceholder")}
              aria-label={t("skills.write.name")}
              value={name}
              maxLength={64}
              onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, "-"))}
            />
          </div>
          <BuiTextField
            placeholder={t("skills.write.descriptionPlaceholder")}
            aria-label={t("skills.write.description")}
            value={description}
            maxLength={1024}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <BuiEditor
          className="min-h-24 resize-y leading-relaxed"
          placeholder={t("skills.write.instructionsPlaceholder")}
          aria-label={t("skills.write.instructions")}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-[12px] text-bui-muted">
            {touched && problem ? t(PROBLEM_KEY[problem]) : message}
          </div>
          <BuiButton
            htmlType="submit"
            disabled={saving || Boolean(problem)}
            className="shrink-0"
          >
            {saving ? t("skills.write.saving") : t("skills.write.save")}
          </BuiButton>
        </div>
        {error && <div role="alert" className="text-[12px] text-bui-danger">{error}</div>}
      </form>
    </div>
  );
}
