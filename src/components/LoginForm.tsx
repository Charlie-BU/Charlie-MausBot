import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BuiAlert, BuiButton, BuiCheckbox, BuiField, BuiInput, BuiRadio, useBuiScope } from "@/beautiful";
import { LockKeyhole } from "lucide-react";

import type { LoginBots } from "../../shared/logins";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LoginFieldsInput } from "@/lib/logins";

// Security: the browser is asked not to fill or remember these fields, what was typed is dropped once saved, and a
// saved password is never shown.

export function LoginForm({
  site,
  username = true,
  replacing = false,
  submitLabel,
  onSubmit,
  onCancel,
  children,
  autoFocus = false,
  inbox = false,
}: {
  site?: { value: string; onChange: (value: string) => void };
  username?: boolean;
  replacing?: boolean;
  submitLabel: string;
  onSubmit: (fields: LoginFieldsInput) => Promise<void>;
  onCancel?: () => void;
  children?: ReactNode;
  autoFocus?: boolean;
  inbox?: boolean;
}) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const scope = useBuiScope(inbox ? "bui-login" : "flex flex-col gap-3");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    if (!replacing && !password) { setError(t("logins.passwordNeeded")); return; }
    saving.current = true;
    setPending(true);
    setError(null);
    try {
      await onSubmit({ username: user.trim(), password, totp: totp.trim() });
      setPassword("");
      setTotp("");
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("logins.saveError"));
    } finally {
      saving.current = false;
      setPending(false);
    }
  };

  return (
    <form {...scope} onSubmit={(event) => void submit(event)} aria-busy={pending} data-login-form>
      {site && (
        <BuiField label={t("logins.site")} hint={t("logins.siteHint")}>
          {(attrs) => <BuiInput {...attrs} name="site" inputMode="url" autoComplete="off" spellCheck={false} required maxLength={2048}
            placeholder={t("logins.sitePlaceholder")} value={site.value} onChange={site.onChange} disabled={pending} autoFocus={autoFocus} />}
        </BuiField>
      )}
      {username && (
        <BuiField label={t("logins.username")}>
          {(attrs) => <BuiInput {...attrs} name="username" autoComplete="off" spellCheck={false} maxLength={512} value={user}
            onChange={setUser} disabled={pending} autoFocus={autoFocus && !site} />}
        </BuiField>
      )}
      <BuiField label={t(replacing ? "logins.passwordKeep" : "logins.password")}>
        {(attrs) => <BuiInput {...attrs} name="password" type="password" autoComplete="new-password" spellCheck={false} maxLength={512}
          value={password} required={!replacing} placeholder="••••••••" onChange={setPassword} disabled={pending} autoFocus={autoFocus && !site && !username} />}
      </BuiField>
      <BuiField label={t(replacing ? "logins.totpKeep" : "logins.totp")} hint={t("logins.totpHint")}>
        {(attrs) => <BuiInput {...attrs} name="totp" type="password" autoComplete="off" spellCheck={false} maxLength={2048}
          value={totp} onChange={setTotp} disabled={pending} />}
      </BuiField>
      {children}
      <p className={inbox ? "bui-meta" : "flex items-start gap-1.5 text-[12px] leading-4 text-bui-faint"}>
        <LockKeyhole size={11} aria-hidden className={inbox ? undefined : "mt-0.5 shrink-0"} /> {t("logins.private")}
      </p>
      {error && <BuiAlert type="error" content={error} />}
      <div className={inbox ? "bui-request-actions" : "flex flex-wrap justify-end gap-2"}>
        {onCancel && <BuiButton onClick={onCancel} disabled={pending}>{t("logins.cancel")}</BuiButton>}
        <BuiButton htmlType="submit" variant="primary" loading={pending}>{submitLabel}</BuiButton>
      </div>
    </form>
  );
}

export function LoginBotPicker({ value, onChange, bots, disabled = false }: {
  value: LoginBots;
  onChange: (value: LoginBots) => void;
  bots: ReadonlyArray<{ id: string; name: string }>;
  disabled?: boolean;
}) {
  const name = useId();
  const chosen = value === "all" ? [] : value;
  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1 text-[12px] font-medium text-bui-muted">{t("settings.logins.whoCanUse")}</legend>
      <label className="flex items-center gap-2 text-[13px] text-bui-ink">
        <BuiRadio name={name} checked={value === "all"} onChange={() => onChange("all")} />
        {t("settings.logins.allBots")}
      </label>
      <label className="flex items-center gap-2 text-[13px] text-bui-ink">
        <BuiRadio name={name} checked={value !== "all"} onChange={() => onChange(chosen)} />
        {t("settings.logins.onlyThese")}
      </label>
      {value !== "all" && (
        <div className={cn("bui-scroll ms-6 flex flex-col gap-1", bots.length > 6 && "max-h-40 overflow-y-auto")}>
          {bots.map((bot) => (
            <label key={bot.id} className="flex items-center gap-2 text-[13px] text-bui-ink">
              <BuiCheckbox checked={chosen.includes(bot.id)}
                onChange={(event) => onChange(event.target.checked ? [...chosen, bot.id] : chosen.filter((id) => id !== bot.id))} />
              <span className="truncate">{bot.name}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
