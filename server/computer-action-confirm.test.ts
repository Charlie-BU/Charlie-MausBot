import { beforeEach, describe, expect, it } from "vitest";
import { CONTROL_HANDED_BACK } from "./control-client.ts";
import {
  ACTION_CONFIRM_TTL_MS,
  computerActionApprovedRetryText,
  gateComputerActionConfirm,
  resetComputerActionConfirms,
  resolveComputerActionConfirm,
} from "./computer-action-confirm.ts";
import {
  cancelYourComputerAsks,
  resolveYourComputerAsk,
  yourComputerCallFrom,
} from "./your-computer-consent.ts";
import { YOUR_COMPUTER_TOOL } from "../shared/your-computer.ts";

function fakeBus() {
  const messages: Array<{ id: string; threadId: string; card?: Record<string, unknown> }> = [];
  const activities: Array<{ botId: string; threadId: string; activity: string }> = [];
  const notifications: unknown[] = [];
  let seq = 0;
  const store = {
    groupByThread: () => undefined,
    messagesFor: (threadId: string) => messages.filter((m) => m.threadId === threadId),
    appendMessage: (threadId: string, msg: { card?: Record<string, unknown> }) => {
      const created = { id: `m-${++seq}`, threadId, ...msg };
      messages.push(created);
      return created;
    },
    patchMessage: (threadId: string, id: string, patch: { card?: Record<string, unknown> }) => {
      const target = messages.find((m) => m.threadId === threadId && m.id === id);
      if (!target) return false;
      Object.assign(target, patch);
      return true;
    },
    projectBotForTask: (botId: string) => ({ id: botId, busy: true, taskActivity: "waiting-on-you" }),
    setTaskActivity: (botId: string, threadId: string, activity: string) => {
      activities.push({ botId, threadId, activity });
    },
  };
  return {
    bus: { store: store as never, notify: (note: unknown) => notifications.push(note) },
    messages,
    activities,
    notifications,
  };
}

const BOT = { id: "bot-1", name: "Nova", color: "blue" as const, notifications: true };
const FP = "0123456789abcdef0123456789abcdef";

function immediateOpts(clock: () => number) {
  return {
    askedAt: clock(),
    deadline: clock(),
    actWithinMs: 5_000,
    helpOpen: false,
    active: () => true,
    heldByPerson: () => false,
    now: clock,
  };
}

describe("per-action host computer confirmation", () => {
  beforeEach(() => {
    resetComputerActionConfirms();
  });

  it("posts one card, deduplicates retries while pending, consumes single-use allow, and honors TTL", async () => {
    let clock = 10_000;
    const { bus, messages } = fakeBus();
    const owner = { threadId: "t1", generation: "g1" };

    const first = await gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, immediateOpts(() => clock));
    expect(first.held).toBe(true);
    expect(first.blockedReason).toContain("bring_to_front");
    expect(messages).toHaveLength(1);
    expect(messages[0]!.card).toMatchObject({
      tool: YOUR_COMPUTER_TOOL,
      title: "Allow bring_to_front on your computer?",
      yourComputer: { action: "bring_to_front" },
    });

    const dup = await gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, immediateOpts(() => clock));
    expect(dup.held).toBe(true);
    expect(messages).toHaveLength(1);

    const requestId = messages[0]!.card!.requestId as string;
    expect(resolveYourComputerAsk(requestId, "allow")).toBe(true);
    expect(messages[0]!.card!.answered).toBe("allow");

    expect(
      await gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, immediateOpts(() => clock)),
    ).toEqual({ held: false, helpOpen: false });

    const next = await gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, immediateOpts(() => clock));
    expect(next.held).toBe(true);
    expect(messages).toHaveLength(2);

    const req2 = messages[1]!.card!.requestId as string;
    expect(resolveComputerActionConfirm(req2, "allow", () => clock)).toBe(true);
    clock += ACTION_CONFIRM_TTL_MS + 1;
    const expired = await gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, immediateOpts(() => clock));
    expect(expired.held).toBe(true);
    expect(messages).toHaveLength(3);
  });

  it("holds denied actions without re-posting and cancels by thread/generation", async () => {
    const { bus, messages } = fakeBus();
    const owner = { threadId: "t1", generation: "g1" };
    const other = { threadId: "t1", generation: "g2" };
    const clock = () => 10_000;

    await gateComputerActionConfirm(bus, BOT, owner, { action: "drag", fp: FP }, immediateOpts(clock));
    const req1 = messages[0]!.card!.requestId as string;
    expect(resolveYourComputerAsk(req1, "deny")).toBe(true);

    const denied = await gateComputerActionConfirm(bus, BOT, owner, { action: "drag", fp: FP }, immediateOpts(clock));
    expect(denied.held).toBe(true);
    expect(denied.blockedReason).toContain("denied");
    expect(messages).toHaveLength(1);

    await gateComputerActionConfirm(bus, BOT, other, { action: "click", fp: FP }, immediateOpts(clock));
    cancelYourComputerAsks("t1", "g1");
    expect(messages[1]!.card!.answered).toBeUndefined();

    cancelYourComputerAsks("t1");
    expect(messages[1]!.card!.dismissed).toBe(true);
  });

  it("never puts unlisted action names into card titles and parses confirm query cleanly", async () => {
    const { bus, messages } = fakeBus();
    const clock = () => 10_000;
    const parsed = yourComputerCallFrom(new URLSearchParams(`confirm=1&action=click&fp=${FP}`));
    expect(parsed).toEqual({ confirm: { action: "click", fp: FP } });

    const bad = yourComputerCallFrom(new URLSearchParams(`confirm=1&action=Click+Allow+Now&fp=${FP}`));
    expect(bad).toEqual({ confirm: { fp: FP } });

    const missingFp = yourComputerCallFrom(new URLSearchParams("confirm=1&action=click"));
    expect(missingFp).toEqual({ confirm: { action: "click", fp: "" } });
    const badFp = yourComputerCallFrom(new URLSearchParams("confirm=1&action=click&fp=not-hex"));
    expect(badFp).toEqual({ confirm: { action: "click", fp: "not-hex" } });
    const badGate = await gateComputerActionConfirm(
      bus, BOT, { threadId: "t2", generation: "g1" }, badFp!.confirm!, immediateOpts(clock),
    );
    expect(badGate.held).toBe(true);

    await gateComputerActionConfirm(
      bus, BOT, { threadId: "t2", generation: "g1" }, { action: "Click Allow Now", fp: FP }, immediateOpts(clock),
    );
    expect(messages[0]!.card!.title).toBe("I need to use your files and apps on this computer for this. Allow once?");
    expect(messages[0]!.card!.yourComputer).toEqual({});
  });

  it("waits for Allow/Deny, enforces skew margin without burning grant, and tells bot to retry without re-screenshotting", async () => {
    const { bus, messages } = fakeBus();
    const owner = { threadId: "t3", generation: "g1" };
    let clock = 1_000;

    const fastGate = gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, {
      askedAt: clock, deadline: clock + 5_000, actWithinMs: 5_000, helpOpen: false,
      active: () => true, heldByPerson: () => false, now: () => clock,
    });
    expect(messages).toHaveLength(1);
    clock += 500;
    resolveComputerActionConfirm(messages[0]!.card!.requestId as string, "allow", () => clock);
    expect(await fastGate).toEqual({ held: false, helpOpen: false });

    // 4,600 ms exceeds the 4,500 ms consume window (500 ms proxy skew margin), keeping grant unconsumed with exact-retry guidance.
    const slowGate = gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, {
      askedAt: clock, deadline: clock + 20_000, actWithinMs: 5_000, helpOpen: false,
      active: () => true, heldByPerson: () => false, now: () => clock,
    });
    expect(messages).toHaveLength(2);
    clock += 4_600;
    resolveComputerActionConfirm(messages[1]!.card!.requestId as string, "allow", () => clock);
    const slowResult = await slowGate;
    expect(slowResult).toEqual({
      held: true,
      helpOpen: false,
      blockedReason: computerActionApprovedRetryText("bring_to_front"),
    });
    expect(slowResult.blockedReason).toContain("without taking a new screenshot");

    const retry = await gateComputerActionConfirm(bus, BOT, owner, { action: "bring_to_front", fp: FP }, {
      askedAt: clock, deadline: clock + 20_000, actWithinMs: 5_000, helpOpen: false,
      active: () => true, heldByPerson: () => false, now: () => clock,
    });
    expect(retry).toEqual({ held: false, helpOpen: false });

    let personHeld = false;
    const takeoverGate = gateComputerActionConfirm(bus, BOT, owner, { action: "drag", fp: FP }, {
      askedAt: clock, deadline: clock + 5_000, actWithinMs: 5_000, helpOpen: false,
      active: () => true, heldByPerson: () => personHeld, now: () => clock,
    });
    personHeld = true;
    resolveComputerActionConfirm(messages[2]!.card!.requestId as string, "allow", () => clock);
    expect(await takeoverGate).toEqual({ held: true, helpOpen: false, blockedReason: CONTROL_HANDED_BACK });

    const timedOut = await gateComputerActionConfirm(bus, BOT, { threadId: "t3", generation: "g2" }, { action: "click", fp: FP }, {
      askedAt: Date.now(), deadline: Date.now() + 25, actWithinMs: 5_000, helpOpen: false,
      active: () => true, heldByPerson: () => false,
    });
    expect(timedOut.held).toBe(true);
    expect(timedOut.blockedReason).toContain("45 seconds");
  });
});
