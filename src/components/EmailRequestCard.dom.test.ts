// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/state/store", () => ({ api: vi.fn() }));

import type { EmailOutgoingFields } from "../../shared/email";
import { EmailConnectForm, type EmailConnectRefusal } from "./EmailCard";
import { EmailOutgoingRequestForm } from "./EmailRequestCard";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

async function input(label: string, value: string) {
  const field = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  expect(field).toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function choose(label: string, value: string) {
  const field = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const save = () => act(async () => { container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); await Promise.resolve(); });

it.each([false, true])("sends the outgoing fields and removes the error after a retry (inbox %s)", async (inbox) => {
  const answers = ["smtp.easy.example didn't answer on 587.", null];
  const submit = vi.fn(async (_fields: EmailOutgoingFields) => answers.shift() ?? null);
  await act(async () => root.render(createElement(EmailOutgoingRequestForm, { inbox, address: "me@shop.example", initial: { smtpHost: "smtp.shop.example", smtpPort: 465 }, submit })));
  if (inbox) expect(container.querySelector(".bui-input-wrap input[type=password]")).toBeTruthy();
  expect(container.textContent).toContain("me@shop.example");
  await input("Outgoing mail server (SMTP)", "smtp.easy.example");
  await input("Port", "587");
  await choose("Security", "starttls");
  await input("Password for sending, if different", "fake-sending-password");
  await save();
  expect(submit).toHaveBeenLastCalledWith({ smtpHost: "smtp.easy.example", smtpPort: 587, smtpSecurity: "starttls", smtpPassword: "fake-sending-password" });
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("smtp.easy.example didn't answer on 587.");
  await save();
  expect(submit).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("keeps a refused inbox password private and exact through manual server entry and a single retry", async () => {
  const pending = Promise.withResolvers<EmailConnectRefusal | null>();
  const submit = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(null);
  await act(async () => root.render(createElement(EmailConnectForm, { inbox: true, initialAddress: "me@shop.example", submit })));
  await input("Mailbox password", " sample ");
  const button = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  await act(async () => { button.click(); button.click(); });
  expect(submit).toHaveBeenCalledTimes(1);
  expect(button.disabled).toBe(true);
  expect(container.querySelectorAll('[data-email-check="waiting"]')).toHaveLength(2);
  await act(async () => pending.resolve({ error: "Specify a server", needsServer: true }));
  expect(container.querySelector('.bui-alert[role="alert"]')?.textContent).toBe("Specify a server");
  const password = container.querySelector<HTMLInputElement>(".bui-input-wrap input[type=password]")!;
  expect(password.value).toBe(" sample ");
  await input("Incoming mail server (IMAP)", "imap.shop.example");
  await input("Port", "993");
  await save();
  expect(submit).toHaveBeenCalledTimes(2);
  expect(submit).toHaveBeenLastCalledWith({ address: "me@shop.example", password: " sample ", imapHost: "imap.shop.example", imapPort: 993 });
  expect(password.value).toBe("");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});
