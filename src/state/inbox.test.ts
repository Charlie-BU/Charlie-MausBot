import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InboxView } from "../../shared/inbox";
import { inboxView, messageRow } from "@/testing/inbox-fixture";
import { api } from "./api";
import { beginInboxResponse, currentInbox, doneInboxRow, markAllInboxRead, readInboxRow, refreshInbox, setInboxView } from "./inbox";

vi.mock("./api", () => ({ api: vi.fn() }));

type Request = { path: string; resolve: (view: InboxView) => void; reject: (error: Error) => void; settled?: boolean };
let requests: Request[];
const done = inboxView([{ ...messageRow, unread: false, tab: "done" }]);
const flush = async () => { for (let n = 0; n < 10; n++) await Promise.resolve(); };
const reply = async (index: number, view: InboxView) => {
  requests[index]!.settled = true;
  requests[index]!.resolve(view);
  await flush();
};
const fail = async (index: number) => {
  requests[index]!.settled = true;
  requests[index]!.reject(new Error("offline"));
  await flush();
};

beforeEach(() => {
  requests = [];
  vi.mocked(api).mockImplementation((path) => new Promise<InboxView>((resolve, reject) => {
    requests.push({ path, resolve, reject });
  }));
  setInboxView(inboxView([messageRow]));
});
afterEach(async () => {
  for (let n = 0; n < requests.length; n++) {
    if (!requests[n]!.settled) await reply(n, done);
  }
  setInboxView(null);
  vi.clearAllMocks();
});

it("keeps Done when the read sent before it answers last", async () => {
  readInboxRow(messageRow);
  readInboxRow(messageRow);
  doneInboxRow(messageRow);
  doneInboxRow(messageRow);
  await reply(1, done);
  await reply(0, inboxView([{ ...messageRow, unread: false }]));
  expect(currentInbox()?.rows[0]).toMatchObject({ tab: "done", unread: false });
  expect(requests.map((request) => request.path)).toEqual(["/api/inbox/line-message/read", "/api/inbox/line-message/done"]);
});

it("isolates responses across inbox resets and ignores stale completion callbacks", () => {
  const finish = beginInboxResponse("a")!;
  expect(beginInboxResponse("a")).toBeNull();
  setInboxView(null);
  const next = beginInboxResponse("a")!;
  finish();
  expect(beginInboxResponse("a")).toBeNull();
  next();
  expect(beginInboxResponse("a")).toBeTypeOf("function");
});

it("does not hide a current inbox when an older server lookup comes back missing", async () => {
  const loading = refreshInbox();
  setInboxView(done);
  requests[0]!.settled = true;
  requests[0]!.reject(Object.assign(new Error("missing"), { status: 404 }));
  await loading;
  expect(currentInbox()).toBe(done);
});

it("does not undo a newer Done when an older read and its retry both fail", async () => {
  readInboxRow(messageRow);
  doneInboxRow(messageRow);
  await reply(1, done);
  await fail(0);
  await fail(2);
  expect(currentInbox()?.rows[0]).toMatchObject({ tab: "done", unread: false });
});

it("marks all once and restores only unchanged entries after an offline failure", async () => {
  setInboxView(inboxView([messageRow, { ...messageRow, id: "second" }]));
  markAllInboxRead();
  markAllInboxRead();
  expect(requests.map((call) => call.path)).toEqual(["/api/inbox/read-all"]);
  doneInboxRow(messageRow);
  await fail(0);
  await fail(2);
  expect(currentInbox()?.rows).toMatchObject([{ unread: false, tab: "done" }, { unread: true, tab: "info" }]);
});

it("drops a list read before Done, whichever answers first", async () => {
  const loading = refreshInbox();
  doneInboxRow(messageRow);
  await reply(0, inboxView([messageRow]));
  expect(currentInbox()?.rows[0]?.tab).toBe("done");
  await reply(1, done);
  await loading;
  expect(currentInbox()?.rows[0]?.tab).toBe("done");

  setInboxView(inboxView([messageRow]));
  const again = refreshInbox();
  doneInboxRow(messageRow);
  await reply(3, done);
  await reply(2, inboxView([messageRow]));
  await again;
  expect(currentInbox()?.rows[0]?.tab).toBe("done");
});

it("keeps a newer list when an older read answers after it", async () => {
  readInboxRow(messageRow);
  const loading = refreshInbox();
  await reply(1, inboxView([{ ...messageRow, unread: false, text: "Newer text" }]));
  await loading;
  await reply(0, inboxView([{ ...messageRow, unread: false }]));
  expect(currentInbox()?.rows[0]?.text).toBe("Newer text");
});

it.each(["done", "read"] as const)("puts the row back when %s fails and the read after it fails too", async (what) => {
  if (what === "done") doneInboxRow(messageRow);
  else readInboxRow(messageRow);
  expect(currentInbox()?.rows[0]?.unread).toBe(false);
  await fail(0);
  expect(currentInbox()?.rows[0]).toMatchObject({ tab: "info", unread: true });
  expect(requests[1]?.path).toBe("/api/inbox");
  await fail(1);
  expect(requests).toHaveLength(2);
  expect(currentInbox()?.rows[0]).toMatchObject({ tab: "info", unread: true });

  const loading = refreshInbox();
  await reply(2, inboxView([{ ...messageRow, text: "Reconciled text", unread: false }]));
  await loading;
  expect(currentInbox()?.rows[0]).toMatchObject({ tab: "info", unread: false, text: "Reconciled text" });
});
