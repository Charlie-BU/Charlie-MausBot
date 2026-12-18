import { textPrefix } from "../../shared/text-prefix.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import type { PhoneToolName } from "../../shared/phone-apps.ts";
import { noticeSummary, type ChatNoticeKey } from "../chat-notices.ts";
import { describeAction } from "./access.ts";

const WRITES = new Set<PhoneToolName>([
  "PHONE_CREATE_EVENT", "PHONE_UPDATE_EVENT", "PHONE_DELETE_EVENT",
  "PHONE_CREATE_ALARM", "PHONE_UPDATE_ALARM", "PHONE_DELETE_ALARM",
  "PHONE_SEND_MESSAGE",
  "PHONE_SAVE_PHOTO", "PHONE_UPDATE_PHOTO", "PHONE_DELETE_PHOTOS",
  "PHONE_RUN_SHORTCUT",
]);

export function phoneWriteSummary(name: PhoneToolName, phone: string): { summary: string; summaryCode?: ChatNoticeKey; summaryParams?: Record<string, string> } {
  const action = describeAction(name);
  if (!WRITES.has(name)) return { summary: textPrefix(`${action} on ${phone}`, 240) };
  return noticeSummary(`chat.notice.phone.write.${name}` as ChatNoticeKey, { phone: textPrefix(redactSecretsInText(phone), Math.max(0, 240 - action.length - " on ".length)) });
}
