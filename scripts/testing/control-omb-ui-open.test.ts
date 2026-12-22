import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { ControlOmbError } from "../control-omb.ts";
import { agentBrowser, openUiPreview } from "./control-omb-ui.ts";

const url = "http://127.0.0.1:5174/__threads.html";

it.each([
  { success: false, error: "Failed to read", code: "outcome_unknown" },
  { success: false, error: "Timed out after 25000ms waiting for load state 'load'" },
])("observes a slow preview without issuing open twice ($error)", async (reply) => {
  const run = vi.fn(async (args: string[], timeout: number) => {
    if (args[0] === "open") {
      return agentBrowser(process.execPath, process.env, ["-e", `console.log(JSON.stringify(${JSON.stringify(reply)}))`, "--"], timeout);
    }
    return { result: true };
  });
  await openUiPreview(url, run);
  expect(run.mock.calls.map(([args]) => args[0])).toEqual(["open", "wait"]);
  const [command, remaining] = run.mock.calls[1]!;
  expect(command[1]).toBe("--fn");
  expect(command[2]).toContain(`location.href === ${JSON.stringify(url)}`);
  expect(command[2]).toContain('document.readyState === "complete"');
  expect(command[2]).toContain("#root");
  expect(remaining).toBeLessThanOrEqual(120_000);
  expect(Number(command.at(-1))).toBeLessThan(remaining);
});

it("accepts a consumed settings link only on the document opened with that exact query", async () => {
  const link = url + "?connect=bots&keep=1";
  const timeout = new ControlOmbError("page loading");
  timeout.cause = "load_timeout";
  const run = vi.fn().mockRejectedValueOnce(timeout).mockResolvedValueOnce({ result: true });
  await openUiPreview(link, run);
  const ready = (href: string, navigation: string) => runInNewContext(run.mock.calls[1]![0][2], {
    location: { href }, performance: { getEntriesByType: () => [{ name: navigation }] },
    document: { readyState: "complete", querySelector: () => ({}) },
  });
  expect(ready(url + "?keep=1", link)).toBe(true);
  expect(ready(url + "?keep=1", url)).toBe(false);
  expect(ready(url + "?keep=0", link)).toBe(false);
});

it("rejects a failed open without waiting for a page that will never arrive", async () => {
  const failure = new ControlOmbError("navigation refused");
  const run = vi.fn().mockRejectedValue(failure);
  await expect(openUiPreview(url, run)).rejects.toBe(failure);
  expect(run).toHaveBeenCalledOnce();
});

it("does not accept an inconclusive wait as a ready preview", async () => {
  const failure = new ControlOmbError("failed to read");
  failure.cause = "outcome_unknown";
  const run = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce({ result: false });
  await expect(openUiPreview(url, run)).rejects.toBe(failure);
  expect(run).toHaveBeenCalledTimes(2);
});
