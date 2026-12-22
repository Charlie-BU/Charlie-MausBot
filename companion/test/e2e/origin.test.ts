import { expect, it } from "vitest";

import { createE2EOrigin } from "../../src/e2e/origin.ts";

it("releases a stalled upload even when the peer never reads the early reply", async () => {
  let closed = false;
  const origin = createE2EOrigin((req, res) => {
    req.socket.once("close", () => { closed = true; });
    res.write(Buffer.alloc(256 * 1024));
  }, (_req, socket) => socket.destroy(), { headersMs: 1_000, requestMs: 60 });
  const peer = await origin.connect({ peer: { kind: "device", id: "test" }, route: "relay" });
  try {
    peer.write("POST / HTTP/1.1\r\nHost: phone\r\nContent-Length: 10\r\n\r\na");
    await expect.poll(() => closed, { timeout: 2_000 }).toBe(true);
    expect(peer.destroyed).toBe(true);
  } finally {
    peer.destroy();
    origin.close();
  }
});
