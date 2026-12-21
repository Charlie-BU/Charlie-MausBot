// Real renderer and routes in a disposable fake-engine workspace only.
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import type { Routine } from "../../src/lib/routines.ts";
import { runControlOmb } from "../control-omb.ts";
import { OPEN_SIDEBAR_TOOLS, UI_TOOLS_DIR } from "./control-omb-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const enabled = process.env.OMB_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
let child: ChildProcess | undefined;
afterAll(() => waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }));

(enabled ? it : it.skip)("creates monthly routines, validates cron, preserves arbitrary expressions and excludes calls", async () => {
  let output = "";
  let stderr = "";
  child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-omb.ts"), "ui", "launch"], { cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout!.on("data", chunk => { output += String(chunk); });
  child.stderr!.on("data", chunk => { stderr += String(chunk); });
  let fixture: { ui: string; url: string; botId: string; logPath: string };
  await expect.poll(() => {
    if (child!.exitCode !== null) throw new Error(stderr);
    try { fixture = JSON.parse(output); return Boolean(fixture.ui); } catch { return false; }
  }, { timeout: 600_000 }).toBe(true);
  const ui = (verb: string, ...args: string[]) => runControlOmb(["ui", verb, "--ui", fixture.ui, ...args]) as Promise<Record<string, any>>;
  const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
  // The title button extends its hit area with ::after. Check the real hit target, then activate it with the keyboard.
  const openAutomation = async (name: string) => {
    await expect.poll(() => evaluate(`(() => {
      const button = [...document.querySelectorAll('[data-automation-open]')].find(el => el.textContent === ${JSON.stringify(name)});
      if (!button) return false;
      button.scrollIntoView({ block: 'center' });
      const box = button.getBoundingClientRect();
      if (document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) !== button) return false;
      button.focus();
      return document.activeElement === button;
    })()`)).toBe(true);
    await ui("press", "--keys", "Enter");
  };
  const click = async (name: string) => {
    await evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent === ${JSON.stringify(name)})?.scrollIntoView({ block: 'center' })`);
    await evaluate(`Promise.all(document.getAnimations().filter(animation => animation.effect?.target?.closest?.("[data-routine-editor]") && animation.effect?.getTiming().iterations === 1).map(animation => animation.finished.catch(() => {}))).then(() => true)`);
    return ui("click", "--name", name).catch(error => { throw new Error(`Click ${name}: ${error.message}`); });
  };
  // The shared harness lacks select/fill verbs. Drive native controls through
  // DOM input/change events; all saves and reads still use the real renderer.
  const fill = (selector: string, value: string) => evaluate(`(() => { const field = document.querySelector(${JSON.stringify(selector)}); const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, ${JSON.stringify(value)}); field.dispatchEvent(new Event('input', { bubbles: true })); return field.value; })()`);
  const field = (label: string) => `[...document.querySelectorAll('[data-routine-editor] button[role=combobox]')].find(button =>
    button.getAttribute('aria-label') === ${JSON.stringify(label)} || button.labels?.[0]?.textContent === ${JSON.stringify(label)})`;
  const select = async (label: string, choice: string) => {
    await evaluate(`(() => {
      const trigger = ${field(label)};
      if (!trigger?.checkVisibility({visibilityProperty: true})) throw new Error(${JSON.stringify(label)});
      trigger.scrollIntoView({ block: 'center' });
      trigger.click();
      return true;
    })()`);
    if (label === "Time zone") await fill('input[placeholder="America/New_York"]', choice);
    await expect.poll(() => evaluate(`(() => {
      const trigger = ${field(label)};
      const list = document.getElementById(trigger.getAttribute("aria-controls"));
      const option = [...(list?.querySelectorAll('[role=option]') || [])].find(item => item.textContent === ${JSON.stringify(choice)});
      if (!option || option.disabled) return false;
      option.scrollIntoView({ block: 'nearest' });
      option.click();
      return true;
    })()`)).toBe(true);
    await expect.poll(() => evaluate(`${field(label)}?.textContent`)).toBe(choice);
  };
  const routines = async (): Promise<Routine[]> => (await fetch(`${fixture.url}/api/routines`).then(response => response.json())).routines;
  const repeat = `document.querySelector('[data-routine-editor] select[aria-label=Repeat]')`;
  const repeatOptions = () => evaluate(`[...${repeat}.options].map(option => option.value)`);
  const repeatValue = () => evaluate(`${repeat}?.value`);
  const overlapLabel = "If the previous run is still working";
  const openOverlap = async () => {
    await evaluate(`(() => {
      const trigger = ${field(overlapLabel)};
      const section = trigger.closest("[data-disclosure]");
      if (section.dataset.disclosure === "closed") section.querySelector(":scope > button").click();
      return true;
    })()`);
    await expect.poll(() => evaluate(`(() => {
      const trigger = ${field(overlapLabel)};
      trigger.scrollIntoView({ block: 'center' });
      return trigger.checkVisibility({visibilityProperty: true}) && trigger.getBoundingClientRect().height > 0;
    })()`)).toBe(true);
  };

  const startupBox = `document.querySelector('[data-routine-editor] [role=switch][aria-label^="Also run when "]')`;
  const startupChecked = () => evaluate(`${startupBox}?.getAttribute("aria-checked")`);

  const title = 'input[placeholder="What should happen?"]';
  const newButton = "[...document.querySelectorAll('main header button')].find(button => button.textContent === 'New')";
  await evaluate(OPEN_SIDEBAR_TOOLS);
  await click("Automations");
  await expect.poll(() => evaluate(`Boolean(${newButton})`)).toBe(true);
  await evaluate(`${newButton}.click()`);
  await click("Set it up yourself"); await click("On a schedule"); await click("Continue");
  await fill(title, "Monthly close");
  await fill('textarea[placeholder="Tell the bot what to do each time"]', "Summarize this fixture only.");
  await click("More options");
  expect(await evaluate(`document.querySelector('${title}').value`)).toBe("Monthly close");
  await click("Call");
  const callOptions = await repeatOptions();
  for (const choice of ["monthly", "yearly", "cron"]) expect(callOptions).not.toContain(choice);
  expect(await evaluate(`${startupBox} === null`)).toBe(true);
  await click("Routine");
  await openOverlap();
  expect(await evaluate("document.body.innerText")).toContain("Bot’s current setup");
  expect(await evaluate(`document.querySelector('[data-routine-editor] [data-bui-hint^="Runs the whole job"]')?.dataset.buiHint`)).toContain("Runs the whole job on the bot's cloud desktop");
  expect(await evaluate("document.body.innerText")).toContain("which can be your own server");
  expect(await repeatOptions()).toEqual(expect.arrayContaining(["monthly", "yearly", "cron"]));
  // A new routine always repeats. Only calls can be one-time.
  expect(await repeatOptions()).not.toContain("none");
  await expect.poll(repeatValue).toBe("daily");
  await select("Repeat", "Monthly");
  await openOverlap();
  expect(await startupChecked()).toBe("false");
  await evaluate(`${startupBox}.click(); true`);
  await expect.poll(startupChecked).toBe("true");
  expect(await evaluate(`${field(overlapLabel)}.textContent`)).toBe("Skip this occurrence");
  await select("If the previous run is still working", "Queue one run");
  await select("Day of month", "Last day");
  await fill('input[type="time"]', "09:00");
  await select("Time zone", "UTC");
  await expect.poll(() => evaluate('document.querySelectorAll(\'[aria-label="Next scheduled runs"] time\').length')).toBe(3);
  await evaluate('document.querySelector(\'[aria-label="Next scheduled runs"]\').scrollIntoView({ block: "center" })');
  await ui("screenshot", "--out", `${fixture!.logPath}.cron-monthly.png`);
  await openOverlap();
  await ui("screenshot", "--out", `${fixture!.logPath}.routine-overlap.png`);
  await select("Repeat", "Custom cron (advanced)");
  expect(await evaluate('document.querySelector(\'input[placeholder="0 9 1 * *"]\').value')).toBe("0 9 L * *");
  await fill('input[placeholder="0 9 1 * *"]', "0 9 31 2 *");
  await expect.poll(() => evaluate('document.querySelector("[role=alert]")?.textContent')).toContain("no future runs");
  expect(await evaluate("[...document.querySelectorAll('[data-routine-editor] button')].find(button => button.textContent === 'Save').disabled")).toBe(true);
  await select("Repeat", "Monthly");
  await click("Save");
  await expect.poll(routines).toHaveLength(1);
  const monthly = (await routines())[0];
  expect(monthly).toMatchObject({ name: "Monthly close", overlap: "queue", runOnStartup: true, prompt: "Summarize this fixture only.", schedule: { type: "cron", expression: "0 9 L * *", timeZone: "UTC" } });
  await openAutomation("Monthly close");
  await click("Edit");
  await expect.poll(repeatValue).toBe("monthly");
  expect((await routines()).find(routine => routine.id === monthly.id)?.enabled).toBe(true);
  expect(await evaluate(`${field(overlapLabel)}.textContent`)).toBe("Queue one run");
  await openOverlap();
  expect(await startupChecked()).toBe("true");
  await select("If the previous run is still working", "Skip this occurrence");
  await select("Repeat", "Yearly");
  await select("Month", "February"); await select("Day of month", "29");
  await click("Save");
  await expect.poll(async () => (await routines()).find(routine => routine.id === monthly.id)?.schedule).toEqual({ type: "cron", expression: "0 9 29 2 *", timeZone: "UTC" });
  expect((await routines()).find(routine => routine.id === monthly.id)?.overlap).toBeUndefined();
  expect((await routines()).find(routine => routine.id === monthly.id)?.runOnStartup).toBe(true);

  // The API models a bot-created arbitrary schedule. Editing only its title
  // must not collapse its ranges, weekdays, or non-local timezone to a preset.
  const customSchedule = { type: "cron", expression: "15 9-17/2 * * 1-5", timeZone: "America/New_York" };
  const response = await fetch(`${fixture.url}/api/routines`, { method: "POST", headers: { "content-type": "application/json", origin: fixture.url }, body: JSON.stringify({ name: "Business-hours report", prompt: "Use only the fixture.", botId: monthly.botId, enabled: false, runOn: "maus", schedule: customSchedule }) });
  expect(response.status).toBe(201);
  const custom = (await response.json()).routine;
  await expect.poll(() => evaluate(`document.querySelector('li[data-automation="${custom.id}"]')?.dataset.automationStatus`)).toBe("paused");
  await openAutomation("Business-hours report");
  await click("Edit");
  await expect.poll(repeatValue).toBe("cron");
  expect((await routines()).find(routine => routine.id === custom.id)?.enabled).toBe(false);
  expect(await evaluate(`${field("Time zone")}.textContent`)).toBe("America/New_York");
  await fill(title, "Renamed report");
  await click("Save");
  await expect.poll(async () => (await routines()).find(routine => routine.id === custom.id)?.name).toBe("Renamed report");
  expect((await routines()).find(routine => routine.id === custom.id)).toMatchObject({ schedule: customSchedule, enabled: false });
  expect((await routines()).find(routine => routine.id === monthly.id)).toMatchObject({ name: "Monthly close", enabled: true });
  const browserConsole = await ui("console");
  expect((browserConsole.messages as Array<{ type: string }>).filter(message => message.type === "error")).toEqual([]);
  console.log(`Cron UI evidence: ${fixture!.logPath}.cron-monthly.png`);
}, 720_000);
