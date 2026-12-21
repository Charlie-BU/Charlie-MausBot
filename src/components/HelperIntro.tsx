import { X } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStore, type Message } from "@/state/store";
import { HelperSetup } from "./HelperSetup";

export const HELPER_ASK_KEYS: readonly LocaleKey[] = [
  "helperIntro.ask.overview", "helperIntro.ask.inbox", "helperIntro.ask.routine", "helperIntro.ask.howto",
];

interface IntroProps {
  botId: string;
  threadId: string;
  message: Message;
  /** The person wrote after it, or dismissed it: its asks and setup go. */
  answered: boolean;
}

export function HelperIntro({ botId, threadId, message, answered }: IntroProps) {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const name = bot?.name ?? "MausBot";
  const team = bot?.defaultBot?.person ? state.config?.team?.name : undefined;
  const ask = (key: LocaleKey) => dispatch({ type: "answerCard", botId, threadId, messageId: message.id, answer: t(key) });
  return (
    <div data-helper-intro={message.id} className="flex w-full flex-col items-start gap-2">
      <div className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct))] rounded-2xl bg-bui-surface px-4 py-2.5 text-[15px] leading-relaxed text-bui-ink ring-[0.5px] ring-bui-line">
        <p className="font-medium">{t("helperIntro.title", { name })}</p>
        <p className="mt-1">{t("helperIntro.body")}</p>
        {bot?.chiefOfStaff ? <p className="mt-1">{t("helperIntro.chief")}</p> : bot?.defaultBot && !bot.defaultBot.person && <p className="mt-1">{t("helperIntro.watch")}</p>}
        {team && <p className="mt-1">{t("helperIntro.team", { team })}</p>}
        {!answered && <p className="mt-1 text-bui-muted">{t("helperIntro.try")}</p>}
      </div>
      {!answered && <HelperSetup />}
      {!answered && (
        <div role="group" aria-label={t("helperIntro.asks")} className="flex max-w-full flex-wrap items-center gap-1.5">
          {HELPER_ASK_KEYS.map((key) => (
            <BuiButton
              key={key}
              size="sm"
              data-helper-ask={key}
              onClick={() => ask(key)}
              className="rounded-full"
            >
              {t(key)}
            </BuiButton>
          ))}
          <BuiButton
            variant="ghost"
            size="xs"
            data-helper-dismiss=""
            onClick={() => dispatch({ type: "dismissCard", botId, threadId, messageId: message.id })}
            aria-label={t("helperIntro.dismiss")}
            title={t("helperIntro.dismiss")}
            className="flex size-7 items-center justify-center rounded-full p-0 text-bui-faint interaction:bg-bui-hover hover:text-bui-ink"
          >
            <X size={14} />
          </BuiButton>
        </div>
      )}
    </div>
  );
}
