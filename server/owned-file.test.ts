import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { OwnedFile, writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import { closeMessageDb } from "./message-db.ts";
import { flushLaterSaves } from "./save-batch.ts";
import { Store } from "./store.ts";

const SELECTION = () => ({ instanceId: "fake", model: "fake-model" });

describe("a registry save that failed just after its rename", () => {
  it("is written over by the next save of memory, so a restart never loads the change memory put back", () => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
    const store = new Store(SELECTION);
    const bot = store.createBot({ name: "Ada" }, { seedMessages: false });
    flushLaterSaves();
    const threadId = store.tasks(bot.id)[0]!.threadId, was = store.tasks(bot.id)[0]!.title;
    const onDisk = () => JSON.parse(readFileSync(join(DATA_DIR, "bots.json"), "utf8"))[0].tasks[0].title;
    const realWrite = OwnedFile.prototype.write;
    const spy = vi.spyOn(OwnedFile.prototype, "write").mockImplementationOnce(function (this: OwnedFile, text: string) {
      writeFileAtomic(this.path, text, { mode: 0o600 });
      (this as unknown as { last: string | undefined }).last = undefined;
      throw new Error("post-rename failure");
    });
    try {
      expect(() => store.renameTask(bot.id, threadId, "Renamed but failed")).toThrow();
    } finally {
      spy.mockImplementation(realWrite);
      spy.mockRestore();
    }
    expect(store.tasks(bot.id)[0]!.title, "memory is put back").toBe(was);
    expect(onDisk(), "the disk kept the change").toBe("Renamed but failed");
    (store as unknown as { saveBots: () => void }).saveBots();
    expect(onDisk(), "the next save of memory is written, not skipped").toBe(was);
    expect(new Store(SELECTION).tasks(bot.id)[0]!.title).toBe(was);
  });

  it("OwnedFile forgets what it wrote when a write throws", () => {
    const file = new OwnedFile(join(DATA_DIR, "owned-file-probe.json"));
    file.loaded("same");
    expect(file.write("same"), "unchanged text is skipped").toBe(false);
    const failing = new OwnedFile(join(DATA_DIR, "no-such-folder", "x.json"));
    failing.loaded("same");
    expect(() => failing.write("other")).toThrow();
    mkdirSync(join(DATA_DIR, "no-such-folder"), { recursive: true });
    expect(failing.write("same"), "after a failed write, even the old text is written").toBe(true);
  });
});
