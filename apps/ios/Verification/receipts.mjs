import { once } from "node:events";
import { createServer, request } from "node:http";

export async function withReceipts(url, run) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw Error("An isolated fixture is required");
  const origin = new URL(url);
  const seen = new Set();
  const counts = [0, 0, 0, 0];
  let attempts = 0;
  let expired = 0;
  let reconnects = 0;
  const gateway = createServer(async (req, res) => {
    if (!req.url?.startsWith("/api/")) return res.destroy();
    const route = new URL(req.url, url);
    if (route.pathname === "/api/events" && route.searchParams.has("since") && ++reconnects % 2 === 0) {
      route.searchParams.set("since", "older-fixture:1");
      expired++;
    }
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    const body = Buffer.concat(parts);
    let fault = -1;
    if (req.method === "POST" && /^\/api\/bots\/[^/]+\/messages$/.test(route.pathname)) {
      const { sendId } = JSON.parse(body);
      if (!sendId) return res.destroy();
      attempts++;
      if (!seen.has(sendId)) {
        fault = seen.size % 4;
        seen.add(sendId);
        counts[fault]++;
      }
    }
    if (fault === 3) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end('{"error":"fixture unavailable"}');
      return;
    }
    const upstream = request({
      host: "127.0.0.1", port: origin.port, path: route.pathname + route.search, method: req.method,
      headers: { ...req.headers, host: origin.host },
    }, response => {
      if (fault === 2) {
        response.resume();
        response.once("end", () => res.destroy());
        return;
      }
      const send = () => {
        if (res.destroyed) return;
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      };
      if (fault === 1) setTimeout(send, 850);
      else send();
    });
    upstream.once("error", () => res.destroy());
    res.once("close", () => upstream.destroy());
    upstream.end(body);
  });
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  try {
    await run("http://127.0.0.1:" + gateway.address().port);
    if (seen.size !== 20 || attempts < 45 || counts.some(n => n !== 5) || expired < 4) {
      throw Error("Missing retries, expired cursors or network faults");
    }
    console.log("✓ Gateway recorded", attempts, "POSTs across 20 logical turns and", expired, "expired resume cursors");
  } finally {
    const closing = once(gateway, "close");
    gateway.close();
    gateway.closeAllConnections();
    await closing;
  }
}
